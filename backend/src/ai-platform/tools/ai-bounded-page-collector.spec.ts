import { describe, expect, it, vi } from 'vitest';
import { collectBoundedPages } from './ai-bounded-page-collector.js';

describe('collectBoundedPages', () => {
  it('does not request another page when the first response contains the full result', async () => {
    const fetchPage = vi.fn(async () => ({
      data: [{ id: 'a' }, { id: 'b' }],
      total: 2,
    }));
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 10,
      recordId: (record: { id: string }) => record.id,
      fetchPage,
    });
    expect(result).toMatchObject({
      totalCount: 2,
      pagesVisited: 1,
      completeness: 'COMPLETE',
    });
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('loads all pages within its cap and deduplicates by backend ID', async () => {
    const fetchPage = vi.fn(async (page: number) =>
      page === 1
        ? { data: [{ id: 'a' }, { id: 'b' }], total: 3 }
        : { data: [{ id: 'c' }], total: 3 },
    );
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 4,
      recordId: (record: { id: string }) => record.id,
      fetchPage,
    });
    expect(result.records.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(result).toMatchObject({
      totalCount: 3,
      pagesVisited: 2,
      completeness: 'COMPLETE',
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('stops and marks the result changed when total matches drift between pages', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      data: page === 1 ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'c' }],
      total: page === 1 ? 4 : 5,
    }));
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 5,
      recordId: (record: { id: string }) => record.id,
      fetchPage,
    });
    expect(result.completeness).toBe('DATASET_CHANGED');
    expect(result.pagesVisited).toBe(2);
    expect(result.records.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('deduplicates overlapping page IDs and marks the resulting sample incomplete', async () => {
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 5,
      recordId: (record: { id: string }) => record.id,
      fetchPage: async (page: number) => ({
        data:
          page === 1 ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'b' }, { id: 'c' }],
        total: 3,
      }),
    });
    expect(result.records.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(result.completeness).toBe('DATASET_CHANGED');
  });

  it('marks a capped retrieval incomplete instead of claiming full coverage', async () => {
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 2,
      recordId: (record: { id: string }) => record.id,
      fetchPage: async (page) => ({
        data: [{ id: `${page}-a` }, { id: `${page}-b` }],
        total: 9,
      }),
    });
    expect(result).toMatchObject({
      pagesVisited: 2,
      completeness: 'PAGE_LIMIT',
      totalCount: 9,
    });
    expect(result.records).toHaveLength(4);
  });

  it('marks premature empty pages as inconsistent source pagination', async () => {
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 4,
      recordId: (record: { id: string }) => record.id,
      fetchPage: async (page) => ({
        data: page === 1 ? [{ id: 'a' }, { id: 'b' }] : [],
        total: 5,
      }),
    });
    expect(result.completeness).toBe('SOURCE_INCONSISTENT');
  });

  it('returns already loaded records as explicitly incomplete when a later page fails', async () => {
    const fetchPage = vi.fn(async (page: number) => {
      if (page === 2) throw new Error('synthetic page failure');
      return { data: [{ id: 'a' }, { id: 'b' }], total: 5 };
    });
    const result = await collectBoundedPages({
      pageSize: 2,
      maxPages: 10,
      recordId: (record: { id: string }) => record.id,
      fetchPage,
    });
    expect(result).toMatchObject({
      records: [{ id: 'a' }, { id: 'b' }],
      totalCount: 5,
      pagesVisited: 2,
      completeness: 'PAGE_ERROR',
    });
  });
});
