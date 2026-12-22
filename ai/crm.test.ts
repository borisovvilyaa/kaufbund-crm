import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerPrefix } from './ai-live-text.ts';
import {
  datasetCheckpoint,
  updateDatasetCheckpoints,
  datasetContinuationMemory,
  incompleteDatasetProgress,
} from './ai-dataset-checkpoints.ts';
const grants = ['ai.use', 'orders.read'];
const page = {
  page: 1,
  pageSize: 20,
  returnedCount: 20,
  totalCount: 21,
  hasMore: true,
  isComplete: false,
  pagesVisited: 1,
  recordsLoaded: 20,
  status: 'PAGE' as const,
  observedAt: '2026-03-01T10:00:00Z',
  appliedFilters: { status: 'COMPLETED' },
  sort: null,
  nextCursor: 'page-two',
};
const query = { status: 'COMPLETED', limit: 20 };
const saved = datasetCheckpoint('orders', query, page, false, grants)!;
test('Resume only when the same permissions are present, in any order', () => {
  assert.deepEqual(
    datasetContinuationMemory([saved], grants.toReversed(), 1)[0].input,
    { ...query, cursor: 'page-two' },
  );
  assert.deepEqual(datasetContinuationMemory([saved], ['ai.use'], 1), []);
  assert.deepEqual(
    datasetContinuationMemory([{ ...saved, savedAt: 0 }], grants, 1),
    [],
  );
  assert.equal('input' in incompleteDatasetProgress([saved])[0], false);
});
test('Finishing a query removes its cursor even if the page size changes', () => {
  const end = datasetCheckpoint(
    'orders',
    { ...query, limit: 10, cursor: 'page-two' },
    {
      ...page,
      page: 2,
      pageSize: 10,
      returnedCount: 1,
      hasMore: false,
      pagesVisited: 2,
      recordsLoaded: 21,
      status: 'COMPLETE',
      isComplete: true,
      nextCursor: null,
    },
    true,
    grants,
  )!;
  assert.deepEqual(updateDatasetCheckpoints([saved], [end]), []);
});
test('Preview only complete characters from the visible answer', () => {
  const text = 'Order "A"\n📦';
  const body = JSON.stringify({
    status: 'answer',
    text,
    workspaceAction: { body: 'internal' },
  });
  for (let i = 0; i < body.length; i++)
    assert.ok(text.startsWith(answerPrefix(body.slice(0, i))));
  assert.equal(answerPrefix(body), text);
  assert.equal(answerPrefix('{"arguments":{"text":"hidden"}}'), '');
  assert.equal(answerPrefix('{"status":"answer","text":"ok\\u004'), 'ok');
});
