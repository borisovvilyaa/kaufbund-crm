export function isAiCancellation(error: unknown) {
  return error instanceof Error && /AI agent execution cancelled/i.test(error.message);
}

export function canRetryAiRun(error: unknown, attempt: number) {
  const configured = Number.parseInt(process.env.AI_V2_MAX_TASK_RETRIES ?? '2', 10);
  const maxRetries = Number.isFinite(configured) ? Math.max(0, Math.min(5, configured)) : 2;
  return attempt <= maxRetries && !isAiCancellation(error) && error instanceof Error &&
    /DOMAIN_UNAVAILABLE|temporarily|timeout|AI_PROVIDER_(RATE_LIMIT|UNAVAILABLE)/i.test(error.message);
}
