import { describe, expect, it } from 'vitest';
import { summarizeRunDiagnostics } from './ai-run-diagnostics.js';

const receipt = {
  eventType: 'agent.model_usage', contentRedacted: false,
  safePayload: { inputTokens: 200, cachedInputTokens: 0, cacheWriteTokens: 100, outputTokens: 20,
    reasoningTokens: 10, returnedCompactionItems: 1, amountUsd: 0.000032 },
};

describe('owner run diagnostics', () => {
  it('totals provider receipts including cache counters and emitted compactions', () => {
    expect(summarizeRunDiagnostics([receipt, receipt], new Date(500), new Date(2500))).toEqual({
      durationMs: 2000, meteredModelCalls: 2, inputTokens: 400, cachedInputTokens: 0, cacheWriteTokens: 200,
      outputTokens: 40, reasoningTokens: 20, returnedCompactionItems: 2, calculatedCostUsd: 0.000064,
    });
  });
  it('leaves unavailable historical or redacted counters blank', () => {
    const historical = { ...receipt, safePayload: { inputTokens: 100 } };
    expect(summarizeRunDiagnostics([receipt, historical], null, null)).toMatchObject({
      durationMs: null, inputTokens: 300, cachedInputTokens: null, returnedCompactionItems: null, calculatedCostUsd: null,
    });
    expect(summarizeRunDiagnostics([{ ...receipt, contentRedacted: true }], null, null)).toMatchObject({
      inputTokens: null, meteredModelCalls: 1,
    });
  });
});
