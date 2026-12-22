import { canRetryAiRun } from '../orchestration/ai-run-retry.js';
import { aiTerminationCode } from '../orchestration/ai-termination.js';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import type { ResponseInputItem } from 'openai/resources/responses/responses.js';
import { SCOPED_CRM_FACTS, trackAiRequests } from './ai-request-attribution.js';
import { projectReplay } from '../orchestration/ai-replay-input.js';
import { compactUniformRows, nativeCompactionThreshold } from '../orchestration/ai-execution-efficiency.js';
import { OpenAiResponsesProvider } from './openai-responses.provider.js';

describe('OpenAiResponsesProvider', () => {
  it('compares equivalent Luna wire requests across tool and compaction boundaries using no provider traffic', async () => {
    const captured: string[] = [];
    const captureFetch: typeof fetch = async (target, init) => {
      captured.push(await new Request(target, init).text());
      return Response.json({
        id: 'resp_synthetic_efficiency', model: 'gpt-6-luna', reasoning: { effort: 'medium' }, status: 'completed',
        output: [], usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110,
          input_tokens_details: { cached_tokens: 20, cache_write_tokens: 30 }, output_tokens_details: { reasoning_tokens: 8 } },
      });
    };
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        nodeEnv: 'test', 'openai.apiKey': 'synthetic-only', 'openai.testFetch': captureFetch,
      }[key] ?? fallback),
    } as never);
    const instructions = 'Use synthetic evidence and preserve constraints.';
    const currentText = 'Continue the synthetic objective with the same constraints.';
    const scope = { currentText, memory: [{ entityType: 'WorkingObject', reference: 'fixture-only', constraints: 'Synthetic constraint' }] };
    const crmFacts: ResponseInputItem = { role: 'developer', content: SCOPED_CRM_FACTS + JSON.stringify(scope.memory) };
    const item = { role: 'user' as const, content: currentText };
    const marker = { type: 'compaction' as const, id: 'cmp_fixture', encrypted_content: 'encrypted'.repeat(2_000) };
    const reasoning = { type: 'reasoning' as const, id: 'rs_fixture', summary: [], encrypted_content: 'encoded'.repeat(500) };
    const items = Array.from({ length: 100 }, (_, index) => ({
      entityRef: `fixture-${index}`, productName: `Synthetic product ${index}`, availableQuantity: index, currency: 'USD',
    }));
    const call = { type: 'function_call' as const, call_id: 'call_fixture', name: 'crm_list_fixture', arguments: '{}' };
    const output = (value: unknown) => ({ type: 'function_call_output' as const, call_id: call.call_id, output: JSON.stringify(value) });
    const tail = 'Finalize using recorded evidence.';
    const common = {
      instructions, maxOutputTokens: 1024, signal: new AbortController().signal, model: 'gpt-6-luna',
      reasoningEffort: 'medium' as const,
    };
    const listTool = { type: 'function' as const, name: call.name, description: 'List synthetic records.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }, strict: true as const };
    const trackRequest = trackAiRequests();
    const before: Array<Record<string, unknown>> = [];
    const after: Array<Record<string, unknown>> = [];
    for (const [index, raw] of ([[item], [item, reasoning, call, output({ items })],
      [marker, item, call, output({ items })]] as ResponseInputItem[][]).entries()) {
      const tools = index < 2 ? [listTool] : [];
      const turnInstructions = index === 2 ? tail : undefined;
      // The baseline mirrors the previous Luna adapter’s wire layout and replay projection.
      const legacy = { model: common.model, instructions: turnInstructions ? instructions + ' ' + turnInstructions : instructions,
        input: [...raw, crmFacts], ...(tools.length ? { tools, tool_choice: 'auto', parallel_tool_calls: false } : {}),
        max_output_tokens: common.maxOutputTokens, reasoning: { effort: common.reasoningEffort },
        include: ['reasoning.encrypted_content'], ...(tools.length ? { context_management: [{ type: 'compaction', compact_threshold: 12_800 }] } : {}),
        store: false };
      const replay = raw.map(entry => entry.type === 'function_call_output' ? output(compactUniformRows(items)) : entry);
      const result = await provider.respond({ ...common, tools, turnInstructions, trackRequest, currentUserText: currentText,
        input: projectReplay(replay, scope), ...(tools.length ? { compactThreshold: nativeCompactionThreshold(64_000) } : {}) });
      const wire = captured[index];
      const body = JSON.parse(wire);
      const attribution = result.requestAttribution!;
      expect(attribution.bodyBytes).toBe(Buffer.byteLength(wire));
      expect(Object.values(attribution.components).reduce((sum, size) => sum + size)).toBe(attribution.bodyBytes);
      expect(attribution).toMatchObject({ sentReasoningEffort: 'medium' });
      expect(result).toMatchObject({ providerModel: 'gpt-6-luna', providerReasoningEffort: 'medium' });
      expect(result.usage).toMatchObject({ inputTokens: 100, cachedInputTokens: 20, cacheWriteTokens: 30 });
      expect(attribution.components.workingContext).toBeGreaterThan(0);
      expect(attribution.components.latestUserMessage).toBeGreaterThan(0);
      expect(JSON.stringify(attribution)).not.toContain('fixture-only');
      expect(body.store).toBe(false);
      if (index === 1) expect(attribution).toMatchObject({ repeatedInputPrefixItems: 3, sameToolCatalogBytes: expect.any(Number) });
      if (index === 2) {
        expect(body.input[1]).toEqual(marker);
        expect(body.input.at(-1)).toEqual({ role: 'developer', content: tail });
        expect(attribution.components.compaction).toBeGreaterThan(15_000);
      }
      before.push({ ...legacy, text: body.text });
      after.push(body);
    }
    const size = (request: unknown) => Buffer.byteLength(JSON.stringify(request));
    const baseline = before.map(size);
    const updated = after.map(size);
    expect(updated[1]).toBeLessThan(baseline[1]);
    expect(updated[2]).toBeLessThan(baseline[2]);
    expect(captured).toHaveLength(3);
    console.info('Synthetic Luna request bytes', { baseline, updated });
  });

  it('verifies a configured model by sending only its identifier to the provider', async () => {
    let capturedUrl = '';
    const verifyFetch: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      capturedUrl = request.url;
      return new Response(JSON.stringify({ id: 'gpt-synthetic-test', object: 'model', created: 0, owned_by: 'synthetic' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        nodeEnv: 'test',
        'openai.apiKey': 'synthetic-local-only-key',
        'openai.testFetch': verifyFetch,
      }[key] ?? fallback),
    } as never);

    await provider.verifyModelAvailable('gpt-synthetic-test');

    expect(capturedUrl).toContain('/models/gpt-synthetic-test');
    expect(capturedUrl).not.toContain('business');
  });

  it('captures the SDK-serialized Responses request locally and excludes unapproved fields', async () => {
    let capturedBody = '';
    let capturedAuthorization = '';
    const captureFetch: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      capturedAuthorization = request.headers.get('authorization') ?? '';
      capturedBody = await request.text();
      return new Response(JSON.stringify({
        id: 'resp-local-payload-capture',
        status: 'completed',
        output_text: '{"status":"answer","text":"Synthetic product found."}',
        output: [{
          id: 'msg-local-payload-capture',
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: '{"status":"answer","text":"Synthetic product found."}', annotations: [] }],
        }],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15,
          input_tokens_details: { cached_tokens: 4, cache_write_tokens: 3 }, output_tokens_details: { reasoning_tokens: 2 } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        'nodeEnv': 'test',
        'openai.apiKey': 'synthetic-local-only-key',
        'openai.v2Model': 'gpt-6.2-sol',
        'openai.testFetch': captureFetch,
        'aiPlatformV2.providerTimeoutMs': 2000,
      }[key] ?? fallback),
    } as never);
    const safeContext = JSON.stringify([{ entityType: 'Product', items: [{
      entityRef: 'server-issued-opaque-reference',
      name: 'Synthetic Filter 20g',
      sku: 'SYN-FILTER-20',
      quantity: 3,
    }] }]);
    const result = await provider.respond({
      instructions: 'Use only the supplied synthetic test facts.',
      input: [{ role: 'user', content: `Find SKU SYN-FILTER-20. Context: ${safeContext}` }],
      tools: [],
      maxOutputTokens: 100,
      signal: new AbortController().signal,
    });

    const body = JSON.parse(capturedBody) as Record<string, unknown>;
    expect(result.usage).toMatchObject({ cachedInputTokens: 4, cacheWriteTokens: 3, reasoningTokens: 2 });
    expect(body).not.toHaveProperty('instructions');
    expect(body.input).toMatchObject([{ role: 'developer', content: 'Use only the supplied synthetic test facts.' }, { role: 'user' }]);
    expect(capturedAuthorization).toBe('Bearer synthetic-local-only-key');
    expect(body).toMatchObject({
      model: 'gpt-6.2-sol',
      store: false,
      max_output_tokens: 100,
    });
    expect(body).not.toHaveProperty('parallel_tool_calls');
    expect(body).not.toHaveProperty('tool_choice');
    expect(capturedBody).toContain('SYN-FILTER-20');
    expect(capturedBody).toContain('server-issued-opaque-reference');
    for (const excluded of [
      'private-contact@example.invalid',
      '+1 555 010 0100',
      'private internal notes',
      '52000000-0000-4000-8000-000000000001',
      'synthetic-local-only-key',
    ]) expect(capturedBody).not.toContain(excluded);
  });

  it('uses stateless Responses API, strict functions, and returns tool-call/usage metadata', async () => {
    const config = {
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-test-key',
        'openai.v2Model': 'synthetic-test-model',
        'aiPlatformV2.providerTimeoutMs': 2000,
      }[key] ?? fallback),
    };
    const provider = new OpenAiResponsesProvider(config as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    const create = vi.spyOn(client.responses, 'create').mockResolvedValue({
      id: 'resp-synthetic-1',
      status: 'completed',
      output_text: '',
      output: [{ type: 'function_call', id: 'fc-synthetic-1', call_id: 'call-synthetic-1', name: 'search_products', arguments: '{"search":"synthetic"}', status: 'completed' }],
      usage: { input_tokens: 11, output_tokens: 3, total_tokens: 14 },
    } as never);
    const controller = new AbortController();
    const result = await provider.respond({
      instructions: 'Synthetic-only instruction',
      input: [{ role: 'user', content: 'Find a synthetic product' }],
      tools: [{ type: 'function', name: 'search_products', description: 'Synthetic search', parameters: { type: 'object', additionalProperties: false }, strict: true }],
      maxOutputTokens: 100,
      signal: controller.signal,
    });

    expect(result).toMatchObject({
      responseId: 'resp-synthetic-1',
      calls: [{ callId: 'call-synthetic-1', name: 'search_products', arguments: '{"search":"synthetic"}' }],
      usage: { inputTokens: 11, outputTokens: 3, totalTokens: 14 },
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      model: 'synthetic-test-model',
      store: false,
      parallel_tool_calls: false,
      tools: [expect.objectContaining({ type: 'function', strict: true })],
    }), expect.objectContaining({ signal: controller.signal }));
  });

  it.each([['synthetic-model', 'low'], ['gpt-6.3-astra', 'minimal']] as const)(
    'sends compatible reasoning effort for %s and rejects missing usage', async (model, effort) => {
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-only-key',
        'openai.v2Model': model,
      }[key] ?? fallback),
    } as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    const create = vi.spyOn(client.responses, 'create').mockResolvedValue({
      id: 'resp-no-usage', status: 'completed', output: [], output_text: '',
    } as never);
    await expect(provider.respond({
      instructions: 'Synthetic test', input: [], tools: [],
      maxOutputTokens: 100, signal: new AbortController().signal, reasoningEffort: effort,
    })).rejects.toThrow('AI_PROVIDER_INVALID_USAGE');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      reasoning: { effort: 'low' }, include: ['reasoning.encrypted_content'], store: false,
    }), expect.anything());
  });

  it('requests native compaction and encrypted reasoning with storage disabled', async () => {
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-only-key',
        'openai.v2Model': 'synthetic-model',
      }[key] ?? fallback),
    } as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    const compacted = { type: 'compaction', id: 'cmp_local', encrypted_content: 'encrypted-history' };
    const create = vi.spyOn(client.responses, 'create').mockResolvedValue({
      id: 'resp_local', status: 'completed', output: [compacted], output_text: '',
      usage: { input_tokens: 120, output_tokens: 10, total_tokens: 130 },
    } as never);
    await expect(provider.respond({
      instructions: 'Fixture', input: [], tools: [],
      maxOutputTokens: 100, signal: new AbortController().signal, compactThreshold: 2400,
    })).resolves.toMatchObject({ outputItems: [compacted], usage: { totalTokens: 130 } });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      context_management: [{ type: 'compaction', compact_threshold: 2400 }],
      include: ['reasoning.encrypted_content'], store: false,
    }), expect.anything());
  });

  it('fails closed without an API key and does not fall back to another provider', async () => {
    const provider = new OpenAiResponsesProvider({ get: (_key: string, fallback: unknown) => fallback } as never);
    await expect(provider.respond({
      instructions: 'x', input: [], tools: [], maxOutputTokens: 10, signal: new AbortController().signal,
    })).rejects.toMatchObject({ message: 'AI_PROVIDER_CREDENTIAL_MISSING', accounting: { kind: 'rejected' } });
    expect(() => provider.assertReady()).toThrow('AI_PROVIDER_CREDENTIAL_MISSING');
  });

  it('preserves explicit user cancellation instead of converting it into a retryable timeout', async () => {
    const config = {
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-test-key',
        'openai.v2Model': 'synthetic-test-model',
      }[key] ?? fallback),
    };
    const provider = new OpenAiResponsesProvider(config as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    vi.spyOn(client.responses, 'create').mockRejectedValue(new Error('request aborted'));
    const controller = new AbortController();
    controller.abort(new Error('AI agent execution cancelled'));

    await expect(provider.respond({
      instructions: 'x', input: [], tools: [], maxOutputTokens: 10, signal: controller.signal,
    })).rejects.toThrow('AI agent execution cancelled');
  });

  it('rejects incomplete provider responses rather than treating them as empty answers', async () => {
    const config = {
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-test-key',
        'openai.v2Model': 'synthetic-test-model',
      }[key] ?? fallback),
    };
    const provider = new OpenAiResponsesProvider(config as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    vi.spyOn(client.responses, 'create').mockResolvedValue({
      id: 'resp-incomplete', status: 'incomplete', output_text: '', output: [],
    } as never);

    await expect(provider.respond({
      instructions: 'x', input: [], tools: [], maxOutputTokens: 10, signal: new AbortController().signal,
    })).rejects.toThrow('AI_PROVIDER_INCOMPLETE_RESPONSE');
  });

  it('preserves reported charges for incomplete responses and identifies rejected requests', async () => {
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-only-key',
        'openai.v2Model': 'synthetic-model',
      }[key] ?? fallback),
    } as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    vi.spyOn(client.responses, 'create').mockResolvedValueOnce({
      id: 'resp-incomplete-priced', status: 'incomplete', output: [], output_text: '',
      usage: { input_tokens: 70, output_tokens: 25, total_tokens: 95 },
    } as never).mockRejectedValueOnce(Object.assign(new Error('unsupported setting'), { status: 400 }));
    const send = () => provider.respond({
      instructions: 'Synthetic test', input: [], tools: [],
      maxOutputTokens: 25, signal: new AbortController().signal,
    });

    await expect(send()).rejects.toMatchObject({
      message: 'AI_PROVIDER_INCOMPLETE_RESPONSE',
      accounting: {
        kind: 'charged', receipt: { responseId: 'resp-incomplete-priced', usage: { inputTokens: 70, outputTokens: 25, totalTokens: 95 } },
      },
    });
    await expect(send()).rejects.toMatchObject({
      message: 'AI_PROVIDER_REQUEST_FAILED', accounting: { kind: 'rejected' },
    });
  });

  it.each([
    { label: 'rate limiting', status: 429, expected: 'AI_PROVIDER_RATE_LIMIT temporarily unavailable' },
    { label: 'upstream failure', status: 503, expected: 'AI_PROVIDER_UNAVAILABLE temporarily unavailable' },
    { label: 'credential rejection', status: 401, expected: 'AI_PROVIDER_REQUEST_FAILED' },
  ])('classifies $label without exposing provider error details', async ({ status, expected }) => {
    const config = {
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-test-key',
        'openai.v2Model': 'synthetic-test-model',
      }[key] ?? fallback),
    };
    const provider = new OpenAiResponsesProvider(config as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    vi.spyOn(client.responses, 'create').mockRejectedValue(
      Object.assign(new Error('synthetic-secret-provider-detail'), { status }),
    );

    const request = provider.respond({
      instructions: 'x', input: [], tools: [], maxOutputTokens: 10, signal: new AbortController().signal,
    });
    const error: unknown = await request.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) throw new Error('Expected sanitized provider error');
    expect(error.message).toBe(expected);
    expect(error.message).not.toContain('synthetic-secret-provider-detail');
  });

  it.each([{ status: 429, code: 'insufficient_quota' }, { status: 402, code: undefined }])(
    'stops automatic retries for provider credit exhaustion ($status)',
    async (rejection) => {
      const provider = new OpenAiResponsesProvider({
        get: (name: string, fallback: unknown) => name === 'openai.apiKey' ? 'synthetic-key'
          : name === 'openai.v2Model' ? 'synthetic-model' : fallback,
      } as never);
      const client = Reflect.get(provider, 'client') as OpenAI;
      const send = vi.spyOn(client.responses, 'create').mockRejectedValue(Object.assign(new Error('private payload'), rejection));
      const error = await provider.respond({
        instructions: 'Fixture', input: [], tools: [], maxOutputTokens: 10, signal: new AbortController().signal,
      }).catch((failure: unknown) => failure);
      expect(error).toMatchObject({ message: 'AI_PROVIDER_CREDITS_EXHAUSTED', accounting: { kind: 'rejected' } });
      expect(aiTerminationCode(error)).toBe('AI_PROVIDER_CREDITS_EXHAUSTED');
      expect(canRetryAiRun(error, 1)).toBe(false);
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it('classifies provider timeout as retryable and keeps the configured timeout', async () => {
    const provider = new OpenAiResponsesProvider({
      get: (key: string, fallback: unknown) => ({
        'openai.apiKey': 'synthetic-test-key',
        'openai.v2Model': 'synthetic-test-model',
        'aiPlatformV2.providerTimeoutMs': 2100,
      }[key] ?? fallback),
    } as never);
    const client = Reflect.get(provider, 'client') as OpenAI;
    expect(client.timeout).toBe(2100);
    vi.spyOn(client.responses, 'create').mockRejectedValue(new Error('Request timed out'));

    await expect(provider.respond({
      instructions: 'x', input: [], tools: [], maxOutputTokens: 10, signal: new AbortController().signal,
    })).rejects.toThrow('AI_PROVIDER_TIMEOUT timeout');
  });
});
