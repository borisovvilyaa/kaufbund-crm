import { Agent, Runner, MaxTurnsExceededError, OpenAIResponsesModel, tool, type AgentInputItem, type ModelRequest, type Session } from '@openai/agents';
import type OpenAI from 'openai';
import type { ResponseInputItem } from 'openai/resources/responses/responses.js';
import { AiProviderFinalizationRetry, type AiAgentProviderResult, type AiAgentTool } from '../providers/ai-agent-provider.interface.js';

export class AiSdkPartialResult extends Error {}

type RunnerOptions = {
  input: ResponseInputItem[];
  instructions: string;
  tools: AiAgentTool[];
  signal: AbortSignal;
  maxTurns: number;
  allowFinalizationRetry?: boolean;
  finalAfterTools?: () => string | undefined;
  session?: Session & {
    loadCheckpoint(): Promise<AgentInputItem[]>;
    loadPriorIncompleteTurn?(): Promise<AgentInputItem[]>;
    saveCheckpoint(items: AgentInputItem[]): Promise<void>;
    retainPartialTurn(): Promise<void>;
  };
  respond(input: ResponseInputItem[]): Promise<AiAgentProviderResult>;
  execute(result: AiAgentProviderResult, outputs: ResponseInputItem[]): Promise<void>;
};

class MeteredResponsesModel extends OpenAIResponsesModel {
  constructor(private readonly invoke: (input: ResponseInputItem[], structured: AgentInputItem[]) => Promise<OpenAI.Responses.Response>) {
    // All transport goes through invoke and the existing CRM accounting boundary.
    super({} as ConstructorParameters<typeof OpenAIResponsesModel>[0], 'mks-metered-responses');
  }

  override getRetryAdvice() { return undefined; }

  protected override async _fetchResponse(request: ModelRequest, stream: false): ReturnType<OpenAIResponsesModel['_fetchResponse']> {
    if (stream) throw new Error('Streaming transport is unavailable for metered CRM calls');
    const { requestData } = this._buildResponsesCreateRequest(request, false);
    return await this.invoke(requestData.input as ResponseInputItem[], request.input as AgentInputItem[]) as never;
  }
}

export async function runSdkAgent(options: RunnerOptions): Promise<string | undefined> {
  let batch: Promise<Map<string, string>> | undefined;
  let latest: AiAgentProviderResult | undefined;
  let callbackError: unknown;
  const model = new MeteredResponsesModel(async (input, structured) => {
    await options.session?.saveCheckpoint(structured);
    batch = undefined;
    const result = await options.respond(input.map((item) => {
      if ('role' in item && item.role === 'user' && Array.isArray(item.content) &&
          item.content.every((part) => part.type === 'input_text')) {
        return { role: 'user', content: item.content.map((part) => part.text).join('') };
      }
      return item;
    }));
    latest = result;
    const output = [...result.outputItems];
    for (const call of result.calls) {
      if (!output.some((item) => item.type === 'function_call' && item.call_id === call.callId)) {
        output.push({ type: 'function_call', call_id: call.callId, name: call.name, arguments: call.arguments });
      }
    }
    if (!result.calls.length && !output.some((item) => item.type === 'message')) {
      output.push({ type: 'message', id: result.responseId + '_message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: result.outputText, annotations: [] }] });
    }
    return {
      id: result.responseId, status: 'completed', output,
      usage: { input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens,
        total_tokens: result.usage.totalTokens, input_tokens_details: { cached_tokens: result.usage.cachedInputTokens ?? 0 },
        output_tokens_details: { reasoning_tokens: result.usage.reasoningTokens ?? 0 } },
    } as OpenAI.Responses.Response;
  });
  const agent = new Agent({
    name: 'CRM', instructions: options.instructions, model,
    modelSettings: { store: false, retry: options.allowFinalizationRetry ? {
      maxRetries: 1,
      policy: ({ error }) => error instanceof AiProviderFinalizationRetry
        ? { retry: true, delayMs: 0, approveUnsafeReplay: true } : false,
    } : { maxRetries: 0 } },
    ...(options.finalAfterTools ? { toolUseBehavior: () => {
      const finalOutput = options.finalAfterTools!();
      return finalOutput === undefined
        ? { isFinalOutput: false, isInterrupted: undefined }
        : { isFinalOutput: true, isInterrupted: undefined, finalOutput };
    } } : {}),
    tools: options.tools.map((definition) => tool({
      name: definition.name,
      description: definition.description ?? definition.name,
      parameters: {
        ...definition.parameters, type: 'object' as const, additionalProperties: false as const,
        properties: (definition.parameters?.properties ?? {}) as Record<string, never>,
        required: (definition.parameters?.required ?? []) as string[],
      },
      strict: true,
      errorFunction: null,
      execute: async (_input, _context, details) => {
        if (!latest || !details?.toolCall?.callId) throw new Error('Missing SDK tool call context');
        const result = latest;
        batch ??= (async () => {
          const outputs: ResponseInputItem[] = [];
          try {
            await options.execute(result, outputs);
          } catch (error) {
            callbackError = error;
            throw error;
          }
          return new Map(outputs.flatMap((item) => item.type === 'function_call_output' && typeof item.output === 'string'
            ? [[item.call_id, item.output] as const] : []));
        })();
        const value = (await batch).get(details.toolCall.callId);
        if (value === undefined) throw new Error('Missing CRM tool result');
        return value;
      },
    })),
  });
  try {
    const checkpoint = await options.session?.loadCheckpoint();
    const unfinished = checkpoint?.length ? [] : await options.session?.loadPriorIncompleteTurn?.();
    const runner = new Runner({ tracingDisabled: true, traceIncludeSensitiveData: false });
    const input = options.input.map((item) => 'role' in item && item.role === 'user' && typeof item.content === 'string'
      ? { type: 'message', role: 'user', content: [{ type: 'input_text', text: item.content }] }
      : 'role' in item && item.role === 'assistant' && typeof item.content === 'string'
        ? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: item.content }] } : item) as AgentInputItem[];
    const result = await runner.run(agent, input, {
      maxTurns: options.maxTurns, signal: options.signal, session: options.session,
      reasoningItemIdPolicy: 'omit',
      ...(options.session ? { sessionInputCallback: (history, fresh) =>
        checkpoint?.length ? checkpoint : unfinished?.length ? [...unfinished, fresh.at(-1)!] : history.length ? [...history, fresh.at(-1)!] : fresh } : {}),
    });
    return result.finalOutput;
  } catch (error) {
    if (error instanceof MaxTurnsExceededError || error instanceof AiSdkPartialResult || callbackError instanceof AiSdkPartialResult) {
      await options.session?.retainPartialTurn();
      return undefined;
    }
    throw callbackError ?? error;
  }
}
