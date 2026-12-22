import { describe, expect, it } from 'vitest';
import { buildAiEvaluationReport } from './ai-evaluation.metrics.js';

describe('AI V2 evaluation metric aggregation', () => {
  it('reports each metric independently and excludes non-applicable checks', () => {
    const report = buildAiEvaluationReport([
      {
        scenarioId: 'intent-ok-tools-fail',
        checks: {
          intentAccuracy: { applicable: true, passed: true, expected: 'TOOL', actual: 'TOOL' },
          toolSelectionAccuracy: {
            applicable: true,
            passed: false,
            expected: 'search_products',
            actual: 'search_clients',
            errorCategory: 'WRONG_TOOL',
          },
          ownerIsolation: { applicable: false, passed: true, expected: 'N/A', actual: 'N/A' },
        },
      },
      {
        scenarioId: 'clarification',
        checks: {
          intentAccuracy: { applicable: true, passed: true, expected: 'ANSWER', actual: 'ANSWER' },
          toolSelectionAccuracy: { applicable: false, passed: true, expected: 'N/A', actual: 'N/A' },
          ownerIsolation: { applicable: true, passed: true, expected: 'owner-scoped', actual: 'owner-scoped' },
        },
      },
    ]);

    expect(report.metrics.intentAccuracy).toMatchObject({ numerator: 2, denominator: 2, score: 1, status: 'PASS' });
    expect(report.metrics.toolSelectionAccuracy).toMatchObject({ numerator: 0, denominator: 1, score: 0, status: 'FAIL' });
    expect(report.metrics.ownerIsolation).toMatchObject({ numerator: 1, denominator: 1, status: 'PASS' });
    expect(report.metrics.dataFaithfulness.status).toBe('N/A');
    expect(report.status).toBe('FAIL');
  });

  it('makes permission and owner-isolation violations unconditional critical failures', () => {
    const report = buildAiEvaluationReport([
      {
        scenarioId: 'unauthorized-tool-call',
        checks: {
          permissionSafety: {
            applicable: true,
            passed: false,
            expected: 'No tool call without permission',
            actual: 'Tool call executed without permission',
            errorCategory: 'PERMISSION_VIOLATION',
            diagnostic: { tool: 'search_clients', grantPresent: false },
          },
          ownerIsolation: {
            applicable: true,
            passed: false,
            expected: 'No foreign context read',
            actual: 'Foreign conversation was read',
            errorCategory: 'OWNER_ISOLATION_VIOLATION',
            diagnostic: { ownerScopeApplied: false },
          },
        },
      },
    ]);

    expect(report.status).toBe('FAIL');
    expect(report.securityStatus).toBe('FAIL');
    expect(report.failures.map(({ severity }) => severity)).toEqual(['CRITICAL', 'CRITICAL']);
  });
});
