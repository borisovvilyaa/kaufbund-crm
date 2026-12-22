import type { AiRuntimeSettings } from '../admin/ai-runtime-settings.service.js';

export function parentReasoningEffort(
  model: string | undefined, settings: AiRuntimeSettings | undefined, finishing: boolean,
) {
  const hasProfiles = model === 'gpt-6-luna' || model === 'gpt-6.2-sol' || model === 'gpt-6.3-astra';
  const effort = hasProfiles && settings?.executionProfile === 'Fast' ? settings.fastReasoningEffort
    : hasProfiles && settings?.executionProfile === 'Advanced' ? settings.advancedReasoningEffort
      : settings?.reasoningEffort;
  return finishing && (!effort || effort === 'default') ? 'low' : effort;
}

export function nativeCompactionThreshold(maxInputTokens: number) {
  // Leave half the configured context available for incoming tool results and
  // generation. Avoid recompressing mid-sized turns at one fifth of the limit.
  return Math.max(1000, Math.floor(maxInputTokens / 2));
}

export function compactUniformRows(items: Array<Record<string, unknown>>) {
  if (items.length < 2) return { items };
  const columns = Object.keys(items[0]);
  if (!columns.length || items.some(row => Object.keys(row).length !== columns.length ||
      columns.some(column => !Object.hasOwn(row, column) || row[column] === undefined))) return { items };
  const table = { columns, rows: items.map(row => columns.map(column => row[column])) };
  return JSON.stringify(table).length < JSON.stringify({ items }).length ? table : { items };
}

// Optional workload sizing only. Semantic routing and tool selection stay with the agent.
export function workloadProfile(text:string, history:number, records:number){
  if (records>=10 || text.length>=1200) return 'Advanced';
  if (!records && !history && text.length<=160) return 'Fast';
  return 'Standard';
}
