import { describe, expect, it, vi } from 'vitest';
import { AiBusinessToolsService } from './ai-business-tools.service.js';

describe('AI draft proposal currency constraints', () => {
  it('keeps exact lines and blocks a USD proposal against an EUR budget', async () => {
    const products = {
      findAiReadableOne: vi.fn().mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000002',
        sku: 'TEST-SKU',
        name: 'Test product',
        isActive: true,
        currency: 'USD',
        inventory: { quantity: 5 },
      }),
    };
    const clients = { findOneAiReadable: vi.fn().mockResolvedValue({ name: 'Test client', type: 'BUSINESS', isActive: true }) };
    const pricing = { resolveUnitPrice: vi.fn().mockReturnValue(10) };
    const service = new AiBusinessToolsService(products as never, clients as never, {} as never, {} as never, pricing as never);
    const handler = service.createHandlers().find(({ key }) => key === 'prepare_draft_order')!;
    const input = handler.validate({
      clientId: '00000000-0000-4000-8000-000000000001',
      items: [{ productId: '00000000-0000-4000-8000-000000000002', quantity: 2 }],
      budgetAmount: 500,
      budgetCurrency: 'EUR',
    });

    const result = await handler.execute(input, 'owner', []);
    expect(result.items).toMatchObject([{ sku: 'TEST-SKU', requestedQuantity: 2, unitPrice: '10.00' }]);
    expect(result.analysis).toMatchObject({
      draftProposal: { budgetAmount: 500, budgetCurrency: 'EUR', currency: 'USD', total: '20.00', blockedReason: 'BUDGET_CURRENCY_MISMATCH' },
    });
  });
});


describe('resumable business tool reads', () => {
  const clientId = '00000000-0000-4000-8000-000000000001';
  const client = {
    findOneAiReadable: vi.fn().mockResolvedValue({ name: 'Synthetic account' }),
  };

  it('passes validated history filters and association into the domain query', async () => {
    const orders = {
      findAll: vi.fn().mockResolvedValue({
        data: [{ id: 'order-1', orderNumber: 'SYN-1', status: 'COMPLETED', items: [] }],
        meta: { total: 1 },
        dataset: { status: 'COMPLETE', revision: '1:1:1', next: null },
        analysis: { facts: { isComplete: true, orderCount: 1 }, latestCompleted: [] },
      }),
    };
    const tools = new AiBusinessToolsService({} as never, client as never, orders as never, {} as never, {} as never);
    const handler = tools.createHandlers().find(({ key }) => key === 'get_client_orders')!;
    const result = await handler.execute(handler.validate({
      clientId, status: 'COMPLETED', completeHistory: true, dateFrom: '2026-01-02', dateTo: '2026-01-04',
    }), 'actor', []);

    expect(orders.findAll).toHaveBeenCalledWith({
      dataset: { position: null, limit: 20 },
      clientId, status: 'COMPLETED', analyzeDataset: true,
      dateFrom: '2026-01-02T00:00:00.000Z', dateTo: '2026-01-04T23:59:59.999Z',
      sortBy: 'createdAt', sortOrder: 'desc',
    });
    expect(result.items[0]?.status).toBe('COMPLETED');
    expect(result.analysis).toMatchObject({ isComplete: true, orderCount: 1 });
    expect(result.completeness).toMatchObject({ nextCursor: null, isComplete: true });
    expect(() => handler.validate({ clientId, status: 'PENDING' })).toThrow('Invalid order status filter');
  });

  it('enforces the configured bound and resumes a keyset page with identical filters and owner', async () => {
    const products = { findAiReadable: vi.fn()
      .mockResolvedValueOnce({
        data: [{ id: 'product-1', name: 'Synthetic', sku: 'A', currency: 'USD', isActive: true }],
        meta: { total: 2 },
        dataset: { status: 'PAGE', revision: '2:4:1:2', next: {
          anchor: 'product-1', revision: '2:4:1:2', page: 1, total: 2, loaded: 1,
        } },
      })
      .mockResolvedValueOnce({
        data: [{ id: 'product-2', name: 'Synthetic', sku: 'B', currency: 'USD', isActive: true }],
        meta: { total: 2 },
        dataset: { status: 'COMPLETE', revision: '2:4:1:2', next: null },
      }) };
    const settings = { get: vi.fn().mockResolvedValue({ maxDataPageSize: 1 }) };
    const tools = new AiBusinessToolsService(products as never, {} as never, {} as never, {} as never, {} as never, settings as never);
    const handler = tools.createHandlers().find(({ key }) => key === 'search_products')!;
    const query = { search: 'Synthetic', limit: 100 };
    const first = await handler.execute(handler.validate(query), 'actor', []);
    expect(first.completeness).toMatchObject({ pageSize: 1, recordsLoaded: 1, hasMore: true, isComplete: false });
    expect(first.completeness?.nextCursor).toBeTypeOf('string');
    const cursor = first.completeness?.nextCursor;
    await expect(handler.execute(handler.validate({ search: 'other', cursor }), 'actor', [])).rejects.toThrow('Invalid dataset cursor');
    await expect(handler.execute(handler.validate({ ...query, cursor }), 'other', [])).rejects.toThrow('Invalid dataset cursor');

    const second = await handler.execute(handler.validate({ ...query, cursor }), 'actor', []);
    expect(second.items[0]?.sku).toBe('B');
    expect(second.completeness).toMatchObject({
      page: 2, recordsLoaded: 2, returnedCount: 1, totalCount: 2, hasMore: false, isComplete: true, nextCursor: null,
    });
    expect(products.findAiReadable).toHaveBeenLastCalledWith(expect.objectContaining({
      dataset: { limit: 1, position: {
        anchor: 'product-1', revision: '2:4:1:2', page: 1, total: 2, loaded: 1,
      } },
    }));
  });

  it('omits sensitive inventory identity fields and exposes empty completion', async () => {
    const inventory = { findAll: vi.fn().mockResolvedValue({
      data: [], meta: { total: 0 }, dataset: { status: 'COMPLETE', revision: '1:1', next: null },
    }) };
    const tools = new AiBusinessToolsService({} as never, {} as never, {} as never, inventory as never, {} as never);
    const handler = tools.createHandlers().find(({ key }) => key === 'get_inventory')!;
    const result = await handler.execute(handler.validate({ search: 'Synthetic' }), 'actor', []);
    expect(result.items).toEqual([]);
    expect(result.completeness).toMatchObject({ recordsLoaded: 0, isComplete: true, nextCursor: null });
    expect(result.summary).not.toContain('threshold');
    inventory.findAll.mockRejectedValueOnce(new Error('inventory unavailable'));
    await expect(handler.execute(handler.validate({}), 'actor', [])).rejects.toThrow('inventory unavailable');
  });
});

it('returns ISO creation dates in both order reads and filters the whole dataset by creation time', async () => {
  const createdAt = '2026-12-13T10:03:35.009Z';
  const order = { id: 'synthetic', orderNumber: 'ORD-000024', createdAt: new Date(createdAt), items: [] };
  const orders = {
    findByOrderNumber: vi.fn().mockResolvedValue(order),
    findAll: vi.fn().mockResolvedValue({
      data: [order], meta: { total: 1 },
      dataset: { status: 'COMPLETE', revision: '1', next: null },
    }),
  };
  const tools = new AiBusinessToolsService({} as never, {} as never, orders as never, {} as never, {} as never).createHandlers();
  const search = tools.find(t => t.key === 'search_orders')!;
  const detail = tools.find(t => t.key === 'get_order')!;
  const result = await search.execute(search.validate({
    dateFrom: '2026-12-07', dateTo: '2026-12-13', aggregate: true,
  }), 'actor', []);
  expect(result.items[0]?.createdAt).toBe(createdAt);
  const exact = await detail.execute(detail.validate({ orderNumber: order.orderNumber }), 'actor', []);
  expect(exact.items[0]?.createdAt).toBe(createdAt);
  const bounds = { dateFrom: '2026-12-07T00:00:00.000Z', dateTo: '2026-12-13T23:59:59.999Z' };
  expect(orders.findAll).toHaveBeenCalledWith(expect.objectContaining({ ...bounds, analyzeDataset: true }));
  expect(result.completeness?.appliedFilters).toMatchObject(bounds);
  expect(() => search.validate({ dateFrom: '2026-02-30' })).toThrow();
  expect(() => search.validate({ dateFrom: '2026-12-07', dateTo: '2026-12-06' })).toThrow();
});
