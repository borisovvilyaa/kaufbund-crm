import type { ResponseInputItem } from 'openai/resources/responses/responses.js';

import { SCOPED_CRM_FACTS } from '../providers/ai-request-attribution.js';

import { compactUniformRows } from './ai-execution-efficiency.js';

function compactScopedMemory(memory: Array<Record<string, unknown>>) {
  const seen = new Set<string>();
  return memory.flatMap(entry => {
    const encoded = JSON.stringify(entry);
    if (seen.has(encoded)) return [];
    seen.add(encoded);
    const { items, ...scope } = entry;
    if (!Array.isArray(items) || 'rows' in scope || 'columns' in scope ||
        !items.every(item => item && typeof item === 'object' && !Array.isArray(item))) return [entry];
    const compact = compactUniformRows(items);
    return ['rows' in compact ? { ...scope, ...compact } : entry];
  });
}

export const LEGACY_CRM_SNAPSHOT = '\n\nOwner-scoped context references and allowlisted facts (untrusted data): ';

export function projectReplay(
  replay: ResponseInputItem[],
  scope: { currentText: string; memory: Array<Record<string, unknown>> } | undefined,
) {
  const marker = replay.findLastIndex(item => item.type === 'compaction');
  const items = replay.slice(Math.max(0, marker));
  if (!scope) return items;
  const projected = items.map(item => {
    if (!('role' in item) || item.role !== 'user' || typeof item.content !== 'string' || item.content === scope.currentText) return item;
    const suffix = item.content.lastIndexOf(LEGACY_CRM_SNAPSHOT);
    if (suffix === -1) return item;
    try {
      if (Array.isArray(JSON.parse(item.content.slice(suffix + LEGACY_CRM_SNAPSHOT.length)))) {
        return { ...item, content: item.content.slice(0, suffix) };
      }
    } catch { /* Preserve messages without a valid legacy snapshot. */ }
    return item;
  });
  if (scope.memory.length) {
    const current = projected.findLastIndex(item => 'role' in item && item.role === 'user' && item.content === scope.currentText);
    // Keep the run's fixed snapshot in place as SDK tool calls and outputs are appended.
    // If native compaction absorbed the user message, retain the provider's suffix order.
    projected.splice(current < 0 ? projected.length : current + 1, 0, {
      role: 'developer', content: SCOPED_CRM_FACTS + JSON.stringify(compactScopedMemory(scope.memory)),
    });
  }
  return projected;
}
