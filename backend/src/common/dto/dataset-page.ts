import { Prisma, type PrismaClient } from '@prisma/client';

export type DatasetPosition = {
  anchor: string;
  revision: string;
  loaded: number;
  page: number;
  total: number;
};

export type DatasetQuery = {
  limit: number;
  position: DatasetPosition | null;
};

export type DatasetPage<T, A = never> = {
  data: T[];
  meta: { total: number };
  dataset: {
    revision: string;
    status: 'PAGE' | 'COMPLETE' | 'DATASET_CHANGED' | 'SOURCE_INCONSISTENT';
    next: DatasetPosition | null;
  };
  analysis?: A;
};

type PaginationArgs = { take: number; cursor?: { id: string }; skip?: number };

export async function readDatasetPage<T extends { id: string }, A = never>(
  prisma: PrismaClient,
  query: DatasetQuery,
  tables: readonly string[],
  count: (tx: Prisma.TransactionClient) => Promise<number>,
  find: (tx: Prisma.TransactionClient, args: PaginationArgs) => Promise<T[]>,
  analyze?: (tx: Prisma.TransactionClient) => Promise<A>,
): Promise<DatasetPage<T, A>> {
  return prisma.$transaction(async (tx) => {
    const [snapshot] = await tx.$queryRaw<{ revision: string }[]>`
      SELECT md5(COALESCE(string_agg(
        "tableName" || ':' || "writerPid"::text || ':' || "revision"::text,
        ',' ORDER BY "tableName", "writerPid"
      ), '')) AS "revision"
      FROM "AiDatasetRevision"
      WHERE "tableName" IN (${Prisma.join(tables)})
    `;
    if (!snapshot) throw new Error('Dataset revision unavailable');
    const { revision } = snapshot;
    const position = query.position;
    if (position && revision !== position.revision) {
      return {
        data: [],
        meta: { total: await count(tx) },
        dataset: { revision, status: 'DATASET_CHANGED', next: null },
      };
    }

    const [total, rows, analysis] = await Promise.all([
      position?.total ?? count(tx),
      find(tx, {
        take: query.limit + 1,
        ...(position ? { cursor: { id: position.anchor }, skip: 1 } : {}),
      }),
      analyze?.(tx),
    ]);
    const data = rows.slice(0, query.limit);
    const loaded = (position?.loaded ?? 0) + data.length;
    const hasMore = rows.length > query.limit;
    const consistent = loaded <= total && hasMore === (loaded < total);
    const next = consistent && hasMore
      ? { anchor: data[data.length - 1]!.id, revision, loaded, total, page: (position?.page ?? 0) + 1 }
      : null;
    return {
      data,
      meta: { total },
      dataset: { revision, status: consistent ? (next ? 'PAGE' : 'COMPLETE') : 'SOURCE_INCONSISTENT', next },
      ...(analysis === undefined ? {} : { analysis }),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
