import { createHash } from 'node:crypto';
import { canonicalJson } from './ai-canonical-json.ts';
import type { AiResultCompleteness } from './ai-tool.types.ts';

const CHECKPOINT_LIMIT = 6;
const CHECKPOINT_TTL_MS = 24 * 60 * 60 * 1000;

type DatasetProgress = Pick<
  AiResultCompleteness,
  'recordsLoaded' | 'totalCount' | 'status'
> & {
  tool: string;
  aggregateComplete: boolean;
};

export type DatasetCheckpoint = DatasetProgress & {
  key: string;
  grantHash: string;
  savedAt: number;
  input: Record<string, unknown> | null;
};

const digest = (value: unknown) =>
  createHash('sha256').update(canonicalJson(value)).digest('hex');
const grantHash = (grants: readonly string[]) => digest([...grants].sort());

export function datasetCheckpoint(
  tool: string,
  request: Record<string, unknown>,
  completeness: AiResultCompleteness | undefined,
  aggregateComplete: boolean,
  grants: readonly string[],
): DatasetCheckpoint | undefined {
  if (!completeness || completeness.nextCursor === undefined) return;
  const {
    cursor,
    limit,
    completeResults,
    completeHistory,
    aggregate,
    ...filters
  } = request;
  const key = digest({
    tool,
    filters: Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== null),
    ),
  });
  return {
    key,
    grantHash: grantHash(grants),
    savedAt: Date.now(),
    tool,
    aggregateComplete,
    recordsLoaded: completeness.recordsLoaded,
    totalCount: completeness.totalCount,
    status: completeness.status,
    input: completeness.nextCursor
      ? { ...request, cursor: completeness.nextCursor }
      : null,
  };
}

function activeCheckpoints(value: unknown): DatasetCheckpoint[] {
  return Array.isArray(value)
    ? value.filter(
        (row): row is DatasetCheckpoint =>
          row &&
          typeof row === 'object' &&
          typeof row.key === 'string' &&
          typeof row.savedAt === 'number' &&
          row.savedAt > Date.now() - CHECKPOINT_TTL_MS &&
          typeof row.grantHash === 'string' &&
          typeof row.tool === 'string' &&
          row.input &&
          typeof row.input.cursor === 'string',
      )
    : [];
}

export function updateDatasetCheckpoints(
  existing: unknown,
  updates: DatasetCheckpoint[],
) {
  const values = new Map(
    activeCheckpoints(existing).map((checkpoint) => [
      checkpoint.key,
      checkpoint,
    ]),
  );
  for (const checkpoint of updates) {
    values.delete(checkpoint.key);
    if (checkpoint.input) values.set(checkpoint.key, checkpoint);
  }
  return [...values.values()].slice(-CHECKPOINT_LIMIT);
}

export function datasetContinuationMemory(
  value: unknown,
  grants: readonly string[],
  maximum: number,
) {
  const fingerprint = grantHash(grants);
  return activeCheckpoints(value)
    .reverse()
    .filter((checkpoint) => checkpoint.grantHash === fingerprint)
    .slice(0, maximum)
    .map(({ tool, input, totalCount, recordsLoaded }) => ({
      entityType: 'DatasetContinuation',
      tool,
      input,
      totalCount,
      recordsLoaded,
    }));
}

export function incompleteDatasetProgress(
  checkpoints: DatasetCheckpoint[],
): DatasetProgress[] {
  return checkpoints
    .filter((checkpoint) => checkpoint.status !== 'COMPLETE')
    .map(({ tool, recordsLoaded, totalCount, status, aggregateComplete }) => ({
      tool,
      recordsLoaded,
      totalCount,
      status,
      aggregateComplete,
    }));
}
