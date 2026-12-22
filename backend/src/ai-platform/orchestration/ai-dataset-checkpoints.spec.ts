import { describe, expect, it } from 'vitest';
import type { AiResultCompleteness } from '../tools/ai-tool.types.js';
import { datasetCheckpoint, datasetContinuationMemory, incompleteDatasetProgress, updateDatasetCheckpoints } from './ai-dataset-checkpoints.js';

describe('dataset cursor checkpoints', () => {
  const page: AiResultCompleteness = {
    page: 1, pageSize: 20, returnedCount: 20, totalCount: 21, hasMore: true, isComplete: false,
    pagesVisited: 1, recordsLoaded: 20, status: 'PAGE', observedAt: '2026-03-01T10:00:00Z',
    appliedFilters: { search: 'synthetic data' }, sort: null, nextCursor: 'opaque-cursor',
  };

  it('resumes with original filters, but only under the original explicit grants', () => {
    const grants = ['ai.use', 'products.read'];
    const checkpoint = datasetCheckpoint('search_products', { search: 'synthetic data', limit: 20 }, page, false, grants)!;
    const saved = updateDatasetCheckpoints([], [checkpoint]);
    expect(datasetContinuationMemory(saved, grants.toReversed(), 2)).toEqual([{
      entityType: 'DatasetContinuation', tool: 'search_products',
      input: { search: 'synthetic data', limit: 20, cursor: 'opaque-cursor' },
      totalCount: 21, recordsLoaded: 20,
    }]);
    expect(datasetContinuationMemory(saved, ['ai.use'], 2)).toEqual([]);
    expect(incompleteDatasetProgress(saved)).toEqual([{
      tool: 'search_products', recordsLoaded: 20, totalCount: 21, status: 'PAGE', aggregateComplete: false,
    }]);
    expect(updateDatasetCheckpoints(saved, [datasetCheckpoint(
      'search_products', { search: 'synthetic data', limit: 10, cursor: 'opaque-cursor' },
      { ...page, status: 'COMPLETE', isComplete: true, nextCursor: null, recordsLoaded: 21 }, false, grants,
    )!])).toEqual([]);
  });

  it('drops expired checkpoints and does not display sensitive cursor inputs in progress', () => {
    const checkpoint = datasetCheckpoint('search_products', { search: 'synthetic data' }, page, true, ['products.read'])!;
    expect(datasetContinuationMemory([{ ...checkpoint, savedAt: 0 }], ['products.read'], 2)).toEqual([]);
    expect(incompleteDatasetProgress([checkpoint])[0]).not.toHaveProperty('input');
    expect(incompleteDatasetProgress([checkpoint])[0]).toHaveProperty('aggregateComplete', true);
  });
});
