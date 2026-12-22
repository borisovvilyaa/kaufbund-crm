import { describe, expect, it } from 'vitest';
import type { AiRuntimeSettings } from '../admin/ai-runtime-settings.service.js';
import { compactUniformRows, nativeCompactionThreshold, parentReasoningEffort } from './ai-execution-efficiency.js';

describe('execution efficiency', () => {
  it('uses the owner’s selected Luna profile even in finalization and output recovery', () => {
    const settings = { reasoningEffort: 'default', fastReasoningEffort: 'low', advancedReasoningEffort: 'high' } as AiRuntimeSettings;
    for (const finishing of [true, false]) {
      expect(parentReasoningEffort('gpt-6.3-astra', { ...settings, executionProfile: 'Advanced' }, finishing)).toBe('high');
      expect(parentReasoningEffort('gpt-6-luna', { ...settings, executionProfile: 'Advanced' }, finishing)).toBe('high');
      expect(parentReasoningEffort('gpt-6-luna', { ...settings, executionProfile: 'Fast' }, finishing)).toBe('low');
      expect(parentReasoningEffort('gpt-6-luna', { ...settings, executionProfile: 'Standard', reasoningEffort: 'medium' }, finishing)).toBe('medium');
    }
    expect(parentReasoningEffort('gpt-6-luna', { ...settings, executionProfile: 'Standard' }, true)).toBe('low');
  });

  it('leaves half of a 64k context for growth when requesting native compaction', () => {
    expect(nativeCompactionThreshold(64_000)).toBe(32_000);
    expect(nativeCompactionThreshold(12_000)).toBe(6_000);
  });

  it('uses compact rows only when all original fields can be reconstructed', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      entityRef: `opaque-${i}`, productName: 'Synthetic SKU', quantityAvailable: i, internalField: null,
    }));
    const result = compactUniformRows(items);
    if (!('columns' in result)) throw new Error('Expected compact fixture encoding');
    const { columns, rows } = result;
    expect(rows.map(row => Object.fromEntries(columns.map((column, i) => [column, row[i]])))).toEqual(items);
    expect(compactUniformRows([{ one: 1 }, { another: 2 }])).toEqual({ items: [{ one: 1 }, { another: 2 }] });
    expect(compactUniformRows([{ a: 1 }, { a: 2 }])).toEqual({ items: [{ a: 1 }, { a: 2 }] });
  });
});
