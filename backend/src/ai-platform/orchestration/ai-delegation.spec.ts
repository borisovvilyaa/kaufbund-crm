import { describe, expect, it, vi } from 'vitest';
import { AiAgentRuntimeService } from './ai-agent-runtime.service.js';
import { DELEGATION_TOOL } from './ai-delegation.js';
import { AiProviderRequestFailure, type AiAgentProvider, type AiAgentProviderResult } from '../providers/ai-agent-provider.interface.js';

function answer(responseId: string, text: string): AiAgentProviderResult {
  return {
    responseId, outputItems: [], calls: [], outputText: JSON.stringify({ presentation: 'latest_result', status: 'answer', text }),
    usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 }, status: 'completed',
  };
}

function delegate(taskCount: number): AiAgentProviderResult {
  const request = {
    callId: 'delegation-call',
    name: DELEGATION_TOOL,
    arguments: JSON.stringify({
      tasks: Array.from({ length: taskCount }, (_, index) => ({
        task: `Independent task ${index + 1}`, context: `Scoped context ${index + 1}`,
        tools: [], workingObjectKeys: [], maxToolCalls: 0,
      })),
    }),
  };
  return {
    ...answer('parent-start', ''),
    outputItems: [{
      type: 'function_call', id: 'tool-call', call_id: request.callId, name: request.name, arguments: request.arguments,
    }],
    calls: [request],
  };
}

function fixture(respond: AiAgentProvider['respond'], maxToolCalls = 5, overrides: Record<string, unknown> = {}, assertReady?: AiAgentProvider['assertReady']) {
  const finance = {
    isEnabled: vi.fn().mockResolvedValue(true),
    runtimePolicy: vi.fn(),
    parallelReadLimit: vi.fn().mockResolvedValue(1),
    reserve: vi.fn().mockResolvedValue({
      maxToolCalls, selectedModel: 'test-model', maxInputTokens: 12000, maxOutputTokens: 900,
      inputCostPerMillionUsd: 1, outputCostPerMillionUsd: 4, perRunLimitUsd: 0.5,
    }),
    dispatchModel: vi.fn().mockResolvedValue({ selectedModel: 'gpt-6-luna', inputCostPerMillionUsd: 0.125, outputCostPerMillionUsd: 0.5 }),
    markInFlight: vi.fn(),
    reserveDispatch: vi.fn(),
    recordUsage: vi.fn().mockResolvedValue({ amountUsd: 0.00005, overRunLimit: false }),
    completeGroup: vi.fn(),
    markUnknown: vi.fn().mockResolvedValue(undefined),
    settle: vi.fn().mockResolvedValue(undefined),
  };
  const events = { append: vi.fn() };
  const registry = { enabledHandlers: vi.fn().mockResolvedValue([]), getEnabled: vi.fn() };
  const runtime = new AiAgentRuntimeService(
    { name: 'openai-responses', model: 'test-model', respond, assertReady },
    registry as never,
    {} as never,
    { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue(['ai.use']) } as never,
    {} as never,
    { build: vi.fn().mockResolvedValue({ currentText: 'Private parent request', messages: [], memory: [] }) } as never,
    events as never,
    { externalProviderPayloadsAllowed: () => true, assertPrivateBetaUser: vi.fn() } as never,
    {
      aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
      aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue(undefined) },
    } as never,
    { get: (_key: string, fallback: unknown) => fallback } as never,
    finance as never,
    {
      get: vi.fn().mockResolvedValue({
        delegationEnabled: true, maxSubagents: 2, subagentParallelism: 2, subagentToolAllowlist: [],
        runTimeoutMs: 2000, subagentTimeoutMs: 1000, reasoningEffort: 'medium', subagentReasoningEffort: 'low', ...overrides,
      }),
    } as never,
  );
  return {
    finance, events, registry,
    run: () => runtime.run({ taskId: 'task', runId: 'run', conversationId: 'conversation', triggerMessageId: 'message', ownerUserId: 'actor', attempt: 1 }),
  };
}

describe('dynamic delegation', () => {
  it('reports a missing credential without creating or dispatching a financial reservation', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>();
    const assertReady = () => {
      throw new AiProviderRequestFailure('AI_PROVIDER_CREDENTIAL_MISSING', { kind: 'rejected' });
    };
    const { run, finance, events } = fixture(respond, 5, {}, assertReady);
    await expect(run()).rejects.toThrow('AI_PROVIDER_CREDENTIAL_MISSING');
    expect(respond).not.toHaveBeenCalled();
    expect(finance.reserve).not.toHaveBeenCalled();
    expect(finance.markInFlight).not.toHaveBeenCalled();
    expect(finance.markUnknown).not.toHaveBeenCalled();
    expect(events.append).toHaveBeenCalledWith('run', 'agent.failed',
      expect.objectContaining({ category: 'AI_PROVIDER_CONFIGURATION', modelCalls: 0, toolCalls: 0 }));
  });

  it('selects and meters profile models without an extra classification call', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>()
      .mockResolvedValueOnce(delegate(1))
      .mockResolvedValueOnce(answer('lower-cost-child', 'Checked'))
      .mockResolvedValueOnce(answer('parent-final', 'Complete'));
    const { run, finance } = fixture(respond, 5, {
      executionProfile: 'Advanced', advancedModel: 'test-model', delegatedModel: 'gpt-6-luna',
    });
    await expect(run()).resolves.toMatchObject({ text: 'Complete' });
    expect(finance.reserve).toHaveBeenCalledWith('run', 'actor', false, 'test-model');
    expect(respond.mock.calls.map(([request]) => request.model)).toEqual(['test-model', 'gpt-6-luna', 'test-model']);
    expect(finance.recordUsage).toHaveBeenCalledWith('run', 'lower-cost-child',
      { inputTokens: 10, outputTokens: 10 }, true, expect.objectContaining({ selectedModel: 'gpt-6-luna', outputCostPerMillionUsd: 0.5 }));
  });

  it('keeps discovery and delegation callable when the registered schemas exceed the paid input envelope', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>().mockImplementation(async ({ tools }) => {
      expect(tools.map((tool) => tool.name)).toEqual(['select_crm_tools', DELEGATION_TOOL]);
      expect(tools[0]?.description).toContain('search_products');
      expect(JSON.stringify(tools).length).toBeLessThan(12_000);
      return answer('compact-catalog', 'Model selected its next action');
    });
    const { run, registry } = fixture(respond);
    registry.enabledHandlers.mockResolvedValue([{
      definition: { name: 'search_products', risk: 'READ', permissions: [] },
      handler: { description: 'Detailed property. '.repeat(1000), inputSchema: { type: 'object', properties: {} }, requiredPermissions: [] },
    }]);
    await expect(run()).resolves.toMatchObject({ text: 'Model selected its next action' });
    expect(respond).toHaveBeenCalledOnce();
  });

  it('reserves one shared group and collects independently scoped child results in order', async () => {
    let childrenActive = 0;
    let releaseChildren: () => void = () => undefined;
    const bothActive = new Promise<void>((resolve) => { releaseChildren = resolve; });
    const respond = vi.fn<AiAgentProvider['respond']>().mockImplementation(async (call) => {
      const first = call.input[0];
      if (first && 'role' in first && 'content' in first && typeof first.content === 'string' && first.content.includes('Scoped context')) {
        expect(first.content).not.toContain('Private parent request');
        expect(call.tools).toHaveLength(0);
        expect(call.reasoningEffort).toBe('low');
        const index = ++childrenActive;
        if (index === 2) releaseChildren();
        await bothActive;
        return answer(`child-${index}`, `Verified result ${index}`);
      }
      const output = call.input.find((entry) => entry.type === 'function_call_output');
      if (!output) {
        expect(call.tools.some((tool) => tool.name === DELEGATION_TOOL)).toBe(true);
        return delegate(2);
      }
      if (!('output' in output) || typeof output.output !== 'string') throw new Error('Expected collected results');
      expect(JSON.parse(output.output)).toEqual({
        status: 'COLLECTED',
        results: [
          { child: 1, status: 'COMPLETED', text: 'Verified result 1', evidence: [] },
          { child: 2, status: 'COMPLETED', text: 'Verified result 2', evidence: [] },
        ],
      });
      return answer('parent-complete', 'Synthesized results');
    });
    const { run, finance } = fixture(respond);
    await expect(run()).resolves.toMatchObject({ text: 'Synthesized results' });
    expect(finance.reserve).toHaveBeenCalledTimes(1);
    expect(finance.markInFlight).toHaveBeenCalledWith('run', 2, 0.0312);
    expect(finance.recordUsage).toHaveBeenCalledWith('run', 'child-1', { inputTokens: 10, outputTokens: 10 }, true);
    expect(finance.recordUsage).toHaveBeenCalledWith('run', 'child-2', { inputTokens: 10, outputTokens: 10 }, true);
    expect(finance.completeGroup).toHaveBeenCalledTimes(1);
    expect(finance.settle).toHaveBeenCalledTimes(1);
  });

  it('skips local cost admission and stops child and parent dispatch when provider credit is exhausted', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>()
      .mockResolvedValueOnce(delegate(2))
      .mockRejectedValueOnce(new AiProviderRequestFailure('AI_PROVIDER_CREDITS_EXHAUSTED', { kind: 'rejected' }));
    const { run, finance } = fixture(respond, 5, { subagentParallelism: 1 });
    finance.reserve.mockResolvedValue({
      maxToolCalls: 5, selectedModel: 'test-model', maxInputTokens: 12000, maxOutputTokens: 900,
      inputCostPerMillionUsd: 1, outputCostPerMillionUsd: 4, financialMode: 'PROVIDER_ONLY', perRunLimitUsd: 0,
    });
    await expect(run()).rejects.toThrow('AI_PROVIDER_CREDITS_EXHAUSTED');
    expect(respond).toHaveBeenCalledTimes(2);
    expect(finance.reserveDispatch).toHaveBeenCalledTimes(2);
    expect(finance.markUnknown).not.toHaveBeenCalled();
    expect(finance.settle).toHaveBeenCalledWith('run');
  });

  it('stops new paid work and preserves the reservation when a child usage is unknown', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>()
      .mockResolvedValueOnce(delegate(2))
      .mockRejectedValueOnce(new Error('Provider request lost'))
      .mockResolvedValueOnce(answer('known-child', 'Recorded evidence'));
    const { run, finance, events } = fixture(respond);
    await expect(run()).resolves.toMatchObject({ text: expect.stringContaining('usage could not be verified') });
    expect(respond).toHaveBeenCalledTimes(3);
    expect(finance.markUnknown).toHaveBeenCalledTimes(1);
    expect(finance.completeGroup).not.toHaveBeenCalled();
    expect(finance.recordUsage).toHaveBeenCalledWith('run', 'known-child', { inputTokens: 10, outputTokens: 10 }, true);
    expect(events.append).toHaveBeenCalledWith('run', 'delegate.finished', expect.objectContaining({ status: 'FAILED' }));
  });

  it('charges a noncompleted child response with usage and still synthesizes other child results', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>()
      .mockResolvedValueOnce(delegate(2))
      .mockRejectedValueOnce(new AiProviderRequestFailure('AI_PROVIDER_INCOMPLETE_RESPONSE', {
        kind: 'charged',
        receipt: { responseId: 'partial-child', usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 } },
      }))
      .mockResolvedValueOnce(answer('known-child', 'Recorded evidence'))
      .mockResolvedValueOnce(answer('parent-end', 'Ending safely'));
    const { run, finance, events } = fixture(respond);
    await expect(run()).resolves.toMatchObject({ text: 'Ending safely' });
    expect(finance.markUnknown).not.toHaveBeenCalled();
    expect(finance.recordUsage).toHaveBeenCalledWith('run', 'partial-child', { inputTokens: 10, outputTokens: 20 }, true);
    expect(events.append).toHaveBeenCalledWith('run', 'agent.delegated', {
      status: 'PARTIAL', batchCount: 2, maxParallelism: 2,
      children: [{ child: 1, status: 'FAILED' }, { child: 2, status: 'COMPLETED' }],
    });
  });

  it('charges a capped final answer and uses the SDK retry without rerunning tools', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>()
      .mockRejectedValueOnce(new AiProviderRequestFailure('AI_PROVIDER_INCOMPLETE_RESPONSE', {
        kind: 'charged', receipt: { responseId: 'capped-final', usage: { inputTokens: 10, outputTokens: 900, totalTokens: 910 } },
      }, { operation: 'generate', reason: 'max_output_tokens' }))
      .mockResolvedValueOnce(answer('concise-final', 'Verified concise result'));
    const { run, finance, events } = fixture(respond, 1);
    await expect(run()).resolves.toMatchObject({ text: 'Verified concise result' });
    expect(respond).toHaveBeenCalledTimes(2);
    expect(respond.mock.calls[1]?.[0].tools).toEqual([]);
    expect(finance.markInFlight).toHaveBeenCalledTimes(2);
    expect(finance.recordUsage).toHaveBeenCalledTimes(2);
    expect(finance.markUnknown).not.toHaveBeenCalled();
    expect(events.append).toHaveBeenCalledWith('run', 'agent.provider_error', {
      category: 'AI_PROVIDER_OUTPUT_LIMIT', operation: 'generate', reason: 'max_output_tokens', accounted: true,
    });
  });

  it('runs one scoped descendant within the reserved parent group at depth two', async () => {
    const call = (id: string, task: string, maxToolCalls: number): AiAgentProviderResult => ({
      ...answer(id, ''), calls: [{ callId: id, name: DELEGATION_TOOL, arguments: JSON.stringify({
        tasks: [{ task, context: '', tools: [], workingObjectKeys: [], maxToolCalls }],
      }) }],
    });
    let count = 0;
    const respond = vi.fn<AiAgentProvider['respond']>().mockImplementation(async ({ tools, input }) => {
      count++;
      if (count === 1) return call('root', 'child task', 2);
      if (count === 2) {
        expect(tools.map(({ name }) => name)).toEqual([DELEGATION_TOOL]);
        return call('nested', 'grandchild task', 0);
      }
      if (count === 3) {
        expect(tools).toEqual([]);
        expect(JSON.stringify(input)).toContain('grandchild task');
        return answer('grandchild', 'verified evidence');
      }
      if (count === 4) return answer('child', 'collected evidence');
      return answer('final', 'synthesized');
    });
    const { run, finance } = fixture(respond, 5, { delegationDepth: 2, maxSubagents: 3 });
    await expect(run()).resolves.toMatchObject({ text: 'synthesized' });
    expect(respond).toHaveBeenCalledTimes(5);
    expect(finance.markInFlight).toHaveBeenCalledTimes(3);
    expect(finance.recordUsage).toHaveBeenCalledTimes(5);
  });

  it('keeps short responses inexpensive under the larger owner profile', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>().mockResolvedValue(answer('short-1', 'Short answer'));
    const { run, finance } = fixture(respond, 40, { maxModelCalls: 25, maxSdkTurns: 25, providerTimeoutMs: 180000 });
    finance.reserve.mockResolvedValue({
      maxToolCalls: 40, selectedModel: 'test-model', maxInputTokens: 64000, maxOutputTokens: 8192,
      inputCostPerMillionUsd: 2.5, outputCostPerMillionUsd: 10, perRunLimitUsd: 0.5,
    });
    await expect(run()).resolves.toMatchObject({ text: 'Short answer' });
    expect(respond).toHaveBeenCalledOnce();
    expect(respond.mock.calls[0]?.[0].maxOutputTokens).toBeLessThan(1500);
    expect(respond.mock.calls[0]?.[0].timeoutMs).toBe(180000);
    expect(finance.reserve).toHaveBeenCalledWith('run', 'actor', true);
    expect(finance.reserveDispatch).toHaveBeenCalledWith('run', 1, expect.any(Number), 25);
    expect(finance.reserveDispatch.mock.calls[0]?.[2]).toBeLessThan(0.03);
  });

  it('declines children when no provider continuation capacity remains', async () => {
    const respond = vi.fn<AiAgentProvider['respond']>().mockResolvedValueOnce(delegate(2)).mockResolvedValueOnce(answer('parent-end', 'Ending safely'));
    const { run, finance } = fixture(respond, 1);
    await expect(run()).resolves.toMatchObject({ text: 'Ending safely' });
    expect(respond).toHaveBeenCalledTimes(2);
    expect(finance.markInFlight.mock.calls).toEqual([['run', 1, expect.any(Number)], ['run', 1, expect.any(Number)]]);
  });
});
