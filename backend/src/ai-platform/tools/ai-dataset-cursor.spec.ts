import { describe, expect, it } from 'vitest';
import { decodeDatasetCursor, encodeDatasetCursor } from './ai-dataset-cursor.js';

describe('dataset cursor authentication', () => {
  it('authenticates the tool, actor, canonical filters, effective grants, and cursor bytes', () => {
    const filters = { status: 'DRAFT', search: 'synthetic data' };
    const position = { anchor: 'opaque-anchor', revision: 'v1', loaded: 10, page: 1, total: 11 };
    const grants = ['ai.use', 'orders.read'];
    const cursor = encodeDatasetCursor('search_orders', 'fixture-actor', filters, grants, position);

    expect(decodeDatasetCursor('search_orders', 'fixture-actor', {
      search: 'synthetic data', status: 'DRAFT',
    }, grants.toReversed(), cursor)).toEqual(position);
    expect(() => decodeDatasetCursor('search_clients', 'fixture-actor', filters, grants, cursor)).toThrow('Invalid dataset cursor');
    expect(() => decodeDatasetCursor('search_orders', 'another-actor', filters, grants, cursor)).toThrow('Invalid dataset cursor');
    expect(() => decodeDatasetCursor('search_orders', 'fixture-actor', { ...filters, status: 'COMPLETED' }, grants, cursor)).toThrow('Invalid dataset cursor');
    expect(() => decodeDatasetCursor('search_orders', 'fixture-actor', filters, ['ai.use'], cursor)).toThrow('Invalid dataset cursor');

    const tampered = Buffer.from(cursor, 'base64url');
    tampered[0] = tampered[0]! ^ 1;
    expect(() => decodeDatasetCursor('search_orders', 'fixture-actor', filters, grants, tampered.toString('base64url'))).toThrow('Invalid dataset cursor');
  });
});
