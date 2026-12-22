export type BoundedPage<T> = {
  records: T[];
  totalCount: number;
  pagesVisited: number;
  completeness:
    | 'COMPLETE'
    | 'PAGE_LIMIT'
    | 'DATASET_CHANGED'
    | 'SOURCE_INCONSISTENT'
    | 'PAGE_ERROR';
  observedAt: string;
};

/** Fetches additional pages only when a caller explicitly requests complete data. */
export async function collectBoundedPages<T>(args: {
  pageSize: number;
  maxPages: number;
  recordId: (record: T) => string | null | undefined;
  fetchPage: (page: number) => Promise<{ data: T[]; total: number }>;
}): Promise<BoundedPage<T>> {
  const seen = new Map<string, T>();
  let expectedTotal: number | undefined;
  let pagesVisited = 0;
  let completeness: BoundedPage<T>['completeness'] = 'COMPLETE';

  for (let page = 1; page <= args.maxPages; page += 1) {
    let result: Awaited<ReturnType<typeof args.fetchPage>>;
    try {
      result = await args.fetchPage(page);
    } catch {
      completeness = 'PAGE_ERROR';
      pagesVisited = page;
      break;
    }
    pagesVisited = page;
    if (!Number.isInteger(result.total) || result.total < 0) {
      completeness = 'SOURCE_INCONSISTENT';
      break;
    }
    if (expectedTotal === undefined) expectedTotal = result.total;
    else if (expectedTotal !== result.total) {
      completeness = 'DATASET_CHANGED';
      break;
    }
    if (!Array.isArray(result.data) || result.data.length > args.pageSize) {
      completeness = 'SOURCE_INCONSISTENT';
      break;
    }
    for (const record of result.data) {
      const id = args.recordId(record);
      if (typeof id !== 'string' || !id || seen.has(id)) {
        completeness = 'DATASET_CHANGED';
        break;
      }
      seen.set(id, record);
    }
    if (completeness !== 'COMPLETE') break;
    if (seen.size > expectedTotal) {
      completeness = 'SOURCE_INCONSISTENT';
      break;
    }
    if (seen.size >= expectedTotal) break;
    if (result.data.length === 0 || result.data.length < args.pageSize) {
      completeness = 'SOURCE_INCONSISTENT';
      break;
    }
    if (page === args.maxPages) completeness = 'PAGE_LIMIT';
  }

  return {
    records: [...seen.values()],
    totalCount: expectedTotal ?? 0,
    pagesVisited,
    completeness,
    observedAt: new Date().toISOString(),
  };
}
