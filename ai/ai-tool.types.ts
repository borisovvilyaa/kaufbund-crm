export type AiResultCompleteness = {
  page: number;
  pageSize: number;
  returnedCount: number;
  totalCount: number;
  hasMore: boolean;
  nextCursor?: string | null;
  isComplete: boolean;
  pagesVisited: number;
  recordsLoaded: number;
  status:
    | 'PAGE'
    | 'COMPLETE'
    | 'PAGE_LIMIT'
    | 'DATASET_CHANGED'
    | 'SOURCE_INCONSISTENT'
    | 'PAGE_ERROR';
  observedAt: string;
  appliedFilters: Record<string, string | number | boolean | null>;
  sort: { field: string; direction: 'asc' | 'desc' } | null;
};
