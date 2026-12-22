import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AiProviderFinalizationRetry, AiProviderRequestFailure } from '../providers/ai-agent-provider.interface.js';
import { isAiCancellation } from './ai-run-retry.js';

export function aiTerminationCode(error: unknown): string {
  if (isAiCancellation(error)) return 'AI_CANCELLED';
  if (error instanceof Error && ['AI_PROVIDER_CREDENTIAL_MISSING', 'AI_PROVIDER_MODEL_NOT_CONFIGURED'].includes(error.message)) {
    return 'AI_PROVIDER_CONFIGURATION';
  }
  if (error instanceof ForbiddenException || error instanceof UnauthorizedException) return 'AI_AUTHORIZATION';
  if (error instanceof AiProviderFinalizationRetry) return 'AI_PROVIDER_OUTPUT_LIMIT';
  if (error instanceof AiProviderRequestFailure) {
    if (error.message === 'AI_PROVIDER_CREDITS_EXHAUSTED') return error.message;
    if (error.diagnostics?.reason === 'max_output_tokens') return 'AI_PROVIDER_OUTPUT_LIMIT';
    if (error.diagnostics?.operation === 'count') return 'AI_PROVIDER_TOKEN_COUNT';
    if (error.diagnostics?.httpStatus === 429) return 'AI_PROVIDER_RATE_LIMIT';
    return error.accounting.kind === 'rejected' ? 'AI_PROVIDER_REJECTED' : 'AI_PROVIDER_INCOMPLETE';
  }
  if (!(error instanceof Error)) return 'TASK_FAILED';
  if (/timeout|timed out/i.test(error.message) || error.name === 'TimeoutError') return 'AI_TIMEOUT';
  if (error.message.startsWith('AI_BUDGET') || error.message.startsWith('AI_FINANCIAL')) return 'AI_FINANCIAL_LIMIT';
  if (error.message === 'AI_INPUT_TOKEN_LIMIT') return 'AI_CONTEXT_LIMIT';
  if (error.message === 'AI_TASK_LEASE_LOST') return 'AI_LEASE_LOST';
  if (error.message.startsWith('AI_SESSION')) return 'AI_SESSION_INVALID';
  if (error.message === 'AI_PROVIDER_OUTCOME_UNKNOWN') return error.message;
  if (error.message === 'AI_PROVIDER_PAYLOADS_NOT_APPROVED') return error.message;
  if (error.message.startsWith('AI_PROVIDER')) return 'AI_PROVIDER_FAILURE';
  if (error.constructor.name === 'ToolCallError' || error.message.startsWith('AI tool')) return 'AI_TOOL_FAILURE';
  if (['UserError', 'SystemError', 'ModelBehaviorError'].includes(error.constructor.name)) return 'AI_SDK_FAILURE';
  return 'TASK_FAILED';
}
