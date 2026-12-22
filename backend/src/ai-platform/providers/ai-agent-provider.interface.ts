import { ServiceUnavailableException } from '@nestjs/common';
import type { FunctionTool, ResponseInputItem } from 'openai/resources/responses/responses.js';

import type { AiRequestAttribution, trackAiRequests } from './ai-request-attribution.js';
import type { AiReasoningEffort } from '../admin/ai-runtime-settings.service.js';

export type AiAgentTool = FunctionTool & { type: 'function'; strict: true };

export type AiAgentCall = {
  callId: string;
  name: string;
  arguments: string;
};

export type AiAgentProviderResult = {
  responseId: string;
  outputItems: ResponseInputItem[];
  calls: AiAgentCall[];
  outputText: string;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; reasoningTokens?: number };
  status: string;
  providerModel?: string;
  providerReasoningEffort?: string;
  returnedCompactionItems?: number;
  requestAttribution?: AiRequestAttribution;
};

export type AiProviderUsageReceipt = Pick<AiAgentProviderResult, 'responseId' | 'usage' | 'requestAttribution' | 'providerModel' | 'providerReasoningEffort' | 'returnedCompactionItems'>;

export class AiProviderFinalizationRetry extends ServiceUnavailableException {
  constructor() { super('AI_PROVIDER_FINALIZATION_OUTPUT_LIMIT'); }
}

export class AiProviderRequestFailure extends ServiceUnavailableException {
  constructor(
    message: string,
    readonly accounting: { kind: 'rejected' } | { kind: 'charged'; receipt: AiProviderUsageReceipt },
    readonly diagnostics?: { operation: 'generate' | 'count'; httpStatus?: number; reason?: string },
  ) {
    super(message);
  }
}

export interface AiAgentProvider {
  readonly name: string;
  readonly model: string;
  assertReady?(): void;
  countInputTokens?(args: {
    model: string;
    instructions: string;
    turnInstructions?: string;
    input: ResponseInputItem[];
    tools: AiAgentTool[];
    signal: AbortSignal;
    timeoutMs?: number;
    reasoningEffort?: AiReasoningEffort;
  }): Promise<number>;
  respond(args: {
    onText?: (text:string)=>void;
    instructions: string;
    turnInstructions?: string;
    input: ResponseInputItem[];
    tools: AiAgentTool[];
    maxOutputTokens: number;
    signal: AbortSignal;
    timeoutMs?: number;
    model?: string;
    reasoningEffort?: AiReasoningEffort;
    compactThreshold?: number;
    currentUserText?: string;
    trackRequest?: ReturnType<typeof trackAiRequests>;
    allowParallelTools?: boolean;
  }): Promise<AiAgentProviderResult>;
}

export const AI_AGENT_PROVIDER = Symbol('AI_AGENT_PROVIDER');
