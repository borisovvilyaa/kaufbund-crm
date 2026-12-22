import { describe, expect, it } from 'vitest';
import type { ResponseInputItem } from 'openai/resources/responses/responses.js';
import { LEGACY_CRM_SNAPSHOT, projectReplay } from './ai-replay-input.js';

describe('scoped provider projection', () => {
  it.each([50, 100, 200])('sends one CRM snapshot after %i turns and retains the native compaction marker', (turns) => {
    const memory = [{ entityType: 'Product', items: [{ entityRef: 'fixture-ref', name: 'Synthetic SKU' }], details: 'value '.repeat(300) }];
    const snapshot = JSON.stringify(memory);
    const history: ResponseInputItem[] = Array.from({ length: turns }, (_, index) => ({
      role: 'user', content: `Synthetic turn ${index}` + LEGACY_CRM_SNAPSHOT + snapshot,
    }));
    const currentText = 'Continue the synthetic order';
    history.push({ role: 'user', content: currentText });
    const before = Buffer.byteLength(JSON.stringify(history));
    const projected = projectReplay(history, { currentText, memory });
    const after = Buffer.byteLength(JSON.stringify(projected));
    expect(projected.filter(item => 'role' in item && item.role === 'developer')).toHaveLength(1);
    expect(projected).toContainEqual({ role: 'user', content: currentText });
    expect(after).toBeLessThan(before / 10);
    expect(Buffer.byteLength(JSON.stringify(history))).toBe(before);
    const marker = { type: 'compaction' as const, id: 'cmp_fixture', encrypted_content: 'encrypted' };
    const compacted = projectReplay([...history.slice(0, turns - 1), marker, ...history.slice(turns - 1)], { currentText, memory });
    expect(compacted[0]).toEqual(marker);
    expect(Buffer.byteLength(JSON.stringify(compacted))).toBeLessThan(after);
  });
});
