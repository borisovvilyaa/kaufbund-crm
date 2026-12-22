type TraceEvent = { eventType: string; safePayload: unknown; contentRedacted: boolean };

export function summarizeRunDiagnostics(
  events: TraceEvent[], startedAt: Date | null, finishedAt: Date | null,
) {
  const calls = events.filter(event => event.eventType === 'agent.model_usage');
  const receipts = calls.flatMap(event => !event.contentRedacted && event.safePayload &&
    typeof event.safePayload === 'object' && !Array.isArray(event.safePayload)
    ? [event.safePayload as Record<string, unknown>] : []);
  const sum = (field: string) => {
    if (!receipts.length || receipts.length !== calls.length) return null;
    const values = receipts.map(receipt => receipt[field]);
    if (!values.every((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)) return null;
    return values.reduce((total, value) => total + value, 0);
  };
  const cost = sum('amountUsd');
  return {
    durationMs: startedAt && finishedAt ? finishedAt.getTime() - startedAt.getTime() : null,
    meteredModelCalls: calls.length,
    inputTokens: sum('inputTokens'),
    cachedInputTokens: sum('cachedInputTokens'),
    cacheWriteTokens: sum('cacheWriteTokens'),
    outputTokens: sum('outputTokens'),
    reasoningTokens: sum('reasoningTokens'),
    returnedCompactionItems: sum('returnedCompactionItems'),
    calculatedCostUsd: cost === null ? null : Number(cost.toFixed(6)),
  };
}
