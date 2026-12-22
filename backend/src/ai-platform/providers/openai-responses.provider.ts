import {answerPrefix} from '../runs/ai-live-text.js';
import { workspaceActionSchema } from '../orchestration/ai-workspace-action.js';
import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { ResponseCreateParamsNonStreaming, ResponseInputItem } from 'openai/resources/responses/responses.js';
import { trackAiRequests } from './ai-request-attribution.js';
import { AiProviderRequestFailure, type AiAgentProvider, type AiAgentProviderResult } from './ai-agent-provider.interface.js';

import type { AiReasoningEffort } from '../admin/ai-runtime-settings.service.js';

function providerEffort(model: string, effort: Exclude<AiReasoningEffort, 'default'>) {
  return model === 'gpt-6.3-astra' && effort === 'minimal' ? 'low' : effort;
}

function creditsExhausted(error: unknown) {
  const apiError = error as { code?: string; type?: string } | null;
  return [apiError?.code, apiError?.type].some(code =>
    code === 'insufficient_quota' || code === 'billing_hard_limit_reached' ||
    code === 'insufficient_credits' || code === 'billing_not_active');
}

@Injectable()
export class OpenAiResponsesProvider implements AiAgentProvider {
  private readonly streaming: boolean;
  readonly name = 'openai-responses';
  readonly model: string;
  private readonly client: OpenAI | null;

  constructor(config: ConfigService) {
    const apiKey = config.get<string>('openai.apiKey', '').trim();
    this.model = config.get<string>('openai.v2Model', '');
    const nodeEnv = config.get<string>('nodeEnv', 'development');
    const testFetch = nodeEnv === 'test'
      ? config.get<typeof fetch | undefined>('openai.testFetch', undefined)
      : undefined;
    this.streaming = !testFetch;
    this.client = apiKey ? new OpenAI({
      apiKey,
      ...(testFetch ? { fetch: testFetch } : {}),
      timeout: config.get<number>('aiPlatformV2.providerTimeoutMs', 45000),
      maxRetries: 0,
    }) : null;
  }

  assertReady() {
    this.configuredClient();
  }

  private configuredClient() {
    if (!this.client) {
      throw new AiProviderRequestFailure('AI_PROVIDER_CREDENTIAL_MISSING', { kind: 'rejected' });
    }
    return this.client;
  }

  async verifyModelAvailable(modelAlias: string): Promise<void> {
    if (!this.client) throw new ServiceUnavailableException('AI_PROVIDER_CREDENTIAL_MISSING');
    try {
      const model = await this.client.models.retrieve(modelAlias);
      if (model.id !== modelAlias) throw new Error('Model identifier mismatch');
    } catch {
      throw new ServiceUnavailableException('AI_PROVIDER_MODEL_NOT_AVAILABLE');
    }
  }

  async countInputTokens(args: Parameters<NonNullable<AiAgentProvider['countInputTokens']>>[0]) {
    const client = this.configuredClient();
    let count: number;
    try {
      ({ input_tokens: count } = await client.responses.inputTokens.count({
        model: args.model, ...this.prompt(args.model, args.instructions, args.input, args.turnInstructions), tools: args.tools,
        ...(args.reasoningEffort && args.reasoningEffort !== 'default'
          ? { reasoning: { effort: providerEffort(args.model, args.reasoningEffort) } } : {}),
      }, { signal: args.signal, ...(args.timeoutMs ? { timeout: args.timeoutMs } : {}) }));
    } catch (error) {
      if (args.signal.aborted) throw args.signal.reason;
      const status = (error as { status?: unknown } | null)?.status;
      throw new AiProviderRequestFailure(
        (status === 402 || creditsExhausted(error)) ? 'AI_PROVIDER_CREDITS_EXHAUSTED' : 'AI_PROVIDER_TOKEN_COUNT_FAILED', { kind: 'rejected' },
        { operation: 'count', ...(typeof status === 'number' && Number.isInteger(status) ? { httpStatus: status } : {}) },
      );
    }
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new ServiceUnavailableException('AI_PROVIDER_INVALID_TOKEN_COUNT');
    }
    return count;
  }

  private prompt(model: string, instructions: string, input: Parameters<AiAgentProvider['respond']>[0]['input'], turnInstructions?: string) {
    const stable = { role: 'developer' as const, content: instructions };
    if (model === 'gpt-6.2-sol' || model === 'gpt-6.3-astra') return { input: [stable, ...input], instructions: turnInstructions };
    if (model === 'gpt-6-luna') return {
      input: [stable, ...input, ...(turnInstructions ? [{ role: 'developer' as const, content: turnInstructions }] : [])],
    };
    return { instructions: turnInstructions ? instructions + ' ' + turnInstructions : instructions, input };
  }

  async respond(args: Parameters<AiAgentProvider['respond']>[0]): Promise<AiAgentProviderResult> {
    const client = this.configuredClient();
    const model = args.model ?? this.model;
    if (!model) throw new AiProviderRequestFailure('AI_PROVIDER_MODEL_NOT_CONFIGURED', { kind: 'rejected' });
    let response: Awaited<ReturnType<OpenAI['responses']['create']>>;
    const prompt = this.prompt(model, args.instructions, args.input, args.turnInstructions);
    const body: ResponseCreateParamsNonStreaming = {
      model,
      ...prompt,
      ...(args.tools.length ? {
        tools: args.tools, tool_choice: 'auto', parallel_tool_calls: args.allowParallelTools === true,
      } : {}),
      max_output_tokens: args.maxOutputTokens,
      ...(args.reasoningEffort && args.reasoningEffort !== 'default'
        ? { reasoning: { effort: providerEffort(model, args.reasoningEffort) }, include: ['reasoning.encrypted_content'] }
        : {}),
      ...(args.compactThreshold ? {
        include: ['reasoning.encrypted_content'],
        context_management: [{ type: 'compaction', compact_threshold: args.compactThreshold }],
      } : {}),
      store: false,
      text: {
        verbosity: 'low',
        format: {
          type: 'json_schema',
          name: 'assistant_decision',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['answer', 'clarification'] },
              text: { type: 'string' },
              workspaceAction: workspaceActionSchema,
              presentation: { type: 'string', enum: ['text_only', 'latest_result'] },
            },
            required: ['status', 'text', 'presentation', 'workspaceAction'],
            additionalProperties: false,
          },
        },
      },
    };
    const requestAttribution = (args.trackRequest ?? trackAiRequests())(body, prompt.input, {
      stableInput: model === 'gpt-6.2-sol' || model === 'gpt-6.3-astra' || model === 'gpt-6-luna',
      tailInput: model === 'gpt-6-luna' && Boolean(args.turnInstructions), currentUserText: args.currentUserText,
    });
    try {
      const options = { signal: args.signal, ...(args.timeoutMs ? { timeout: args.timeoutMs } : {}) };
      if (args.onText && this.streaming) {
        const stream = client.responses.stream({...body,stream:true}, options);
        stream.on('response.output_text.delta', event => {
          if (event.content_index === 0 && !args.signal.aborted) args.onText?.(answerPrefix(event.snapshot));
        });
        const final = await stream.finalResponse();
        // SDK parse annotations are not valid Responses replay input fields.
        response = {...final,output:final.output.map(item=>{
          if(item.type==='function_call'){
            const {parsed_arguments: _parsed,...call}=item;
            return call;
          }
          if(item.type==='message')return {...item,content:item.content.map(part=>{
            if(part.type!=='output_text')return part;
            const {parsed:_parsed,...text}=part;
            return text;
          })};
          return item;
        })};
      } else {
        response = await client.responses.create(body, options);
      }
    } catch (error) {
      if (args.signal.aborted) {
        const reason = args.signal.reason;
        const reasonText = reason instanceof Error ? reason.message : String(reason ?? '');
        if (/cancel/i.test(reasonText)) {
          throw new ServiceUnavailableException('AI agent execution cancelled');
        }
        if (/timeout|timed out/i.test(reasonText)) {
          throw new ServiceUnavailableException('AI_PROVIDER_TIMEOUT timeout');
        }
      }
      const status = error && typeof error === 'object' && 'status' in error ? (error as { status?: unknown }).status : null;
      const message = error instanceof Error ? error.message : '';
      if (status === 402 || creditsExhausted(error)) {
        throw new AiProviderRequestFailure('AI_PROVIDER_CREDITS_EXHAUSTED', { kind: 'rejected' },
          { operation: 'generate', ...(typeof status === 'number' ? { httpStatus: status } : {}) });
      }
      if (typeof status === 'number' && [400, 401, 402, 403, 404, 422, 429].includes(status)) {
        const code = status === 429 ? 'AI_PROVIDER_RATE_LIMIT temporarily unavailable' : 'AI_PROVIDER_REQUEST_FAILED';
        throw new AiProviderRequestFailure(code, { kind: 'rejected' }, { operation: 'generate', httpStatus: status });
      }
      if (typeof status === 'number' && status >= 500) throw new ServiceUnavailableException('AI_PROVIDER_UNAVAILABLE temporarily unavailable');
      if (/timeout|timed out|abort/i.test(message)) throw new ServiceUnavailableException('AI_PROVIDER_TIMEOUT timeout');
      throw new ServiceUnavailableException('AI_PROVIDER_REQUEST_FAILED');
    }
    if (!('output' in response)) throw new ServiceUnavailableException('AI_PROVIDER_STREAMING_UNEXPECTED');
    const rawUsage = response.usage;
    const usage = rawUsage && [rawUsage.input_tokens, rawUsage.output_tokens, rawUsage.total_tokens]
      .every((value) => Number.isSafeInteger(value) && value >= 0)
      ? {
        inputTokens: rawUsage.input_tokens, outputTokens: rawUsage.output_tokens, totalTokens: rawUsage.total_tokens,
        cachedInputTokens: rawUsage.input_tokens_details?.cached_tokens,
        cacheWriteTokens: rawUsage.input_tokens_details?.cache_write_tokens,
        reasoningTokens: rawUsage.output_tokens_details?.reasoning_tokens,
      }
      : null;
    const receiptMetadata = {
      requestAttribution,
      providerModel: response.model,
      providerReasoningEffort: response.reasoning?.effort ?? undefined,
      returnedCompactionItems: response.output?.filter(item => item.type === 'compaction').length,
    };
    if (response.status !== 'completed') {
      const code = response.status === 'incomplete'
        ? 'AI_PROVIDER_INCOMPLETE_RESPONSE'
        : 'AI_PROVIDER_RESPONSE_NOT_COMPLETED';
      if (usage && response.id) {
        const reason = response.incomplete_details?.reason;
        throw new AiProviderRequestFailure(code, { kind: 'charged', receipt: { responseId: response.id, usage, ...receiptMetadata } }, {
          operation: 'generate', ...(reason === 'max_output_tokens' || reason === 'content_filter' ? { reason } : {}),
        });
      }
      throw new ServiceUnavailableException(code);
    }
    if (!usage) throw new ServiceUnavailableException('AI_PROVIDER_INVALID_USAGE');
    const calls = response.output.flatMap((item) => item.type === 'function_call'
      ? [{ callId: item.call_id, name: item.name, arguments: item.arguments }]
      : []);
    const outputItems: ResponseInputItem[] = response.output.flatMap((item) =>
      item.type === 'message' || item.type === 'function_call' || item.type === 'reasoning' || item.type === 'compaction' ? [item] : [],
    );
    return {
      responseId: response.id,
      outputItems,
      calls,
      outputText: response.output_text,
      usage,
      ...receiptMetadata,
      status: response.status ?? 'unknown',
    };
  }
}
