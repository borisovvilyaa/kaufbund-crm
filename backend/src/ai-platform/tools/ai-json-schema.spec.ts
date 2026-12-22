import { describe, expect, it } from 'vitest';
import { assertJsonSchema, assertToolOutput } from './ai-json-schema.js';
import { AiBusinessToolsService } from './ai-business-tools.service.js';

describe('AI tool contracts', () => {
  it.each([
    { label: 'missing required arguments', tool: 'get_product', input: {} },
    { label: 'malformed identifiers', tool: 'get_product', input: { productId: 'not-a-uuid' } },
    { label: 'unexpected fields', tool: 'search_products', input: { search: 'item', sql: 'SELECT *' } },
    { label: 'oversized strings', tool: 'search_products', input: { search: 'x'.repeat(101) } },
    { label: 'invalid enum values', tool: 'search_products', input: { search: 'item', clientType: 'retail' } },
    {
      label: 'unexpected nested fields', tool: 'prepare_draft_order',
      input: { clientId: '00000000-0000-4000-8000-000000000001', items: [{ productId: '00000000-0000-4000-8000-000000000002', quantity: 1, price: 99 }] },
    },
  ])('rejects $label before handler validation or domain execution', ({ tool, input }) => {
    const handler = new AiBusinessToolsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
    ).createHandlers().find(({ key }) => key === tool);
    if (!handler) throw new Error(`Missing synthetic contract for ${tool}`);

    expect(() => assertJsonSchema(input, handler.inputSchema, 'Tool input')).toThrow();
  });

  it('rejects unknown input properties and invalid nested proposal lines', () => {
    const handler = new AiBusinessToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    )
      .createHandlers()
      .find(({ key }) => key === 'prepare_draft_order')!;

    expect(() =>
      assertJsonSchema(
        {
          clientId: '00000000-0000-4000-8000-000000000001',
          items: [
            {
              productId: '00000000-0000-4000-8000-000000000002',
              quantity: 1,
              price: 99,
            },
          ],
        },
        handler.inputSchema,
        'Tool input',
      ),
    ).toThrow('unsupported field price');
  });

  it('rejects an output whose completeness counts disagree with its cards', () => {
    expect(() =>
      assertToolOutput({
        kind: 'products',
        items: [{ id: 'product-1' }],
        summary: 'Showing products',
        totalCount: 5,
        completeness: {
          page: 1,
          pageSize: 5,
          returnedCount: 5,
          totalCount: 5,
          hasMore: false,
          isComplete: true,
          pagesVisited: 1,
          recordsLoaded: 5,
          status: 'COMPLETE',
          observedAt: new Date().toISOString(),
          appliedFilters: {},
          sort: null,
        },
      }),
    ).toThrow('returnedCount does not match items');
  });

  it('accepts a truthful paginated result envelope', () => {
    expect(() =>
      assertToolOutput({
        kind: 'products',
        items: [{ id: 'product-1' }],
        summary: 'Showing 1 of 5 matching products. The result is incomplete.',
        totalCount: 5,
        completeness: {
          page: 1,
          pageSize: 1,
          returnedCount: 1,
          totalCount: 5,
          hasMore: true,
          isComplete: false,
          pagesVisited: 1,
          recordsLoaded: 1,
          status: 'PAGE',
          observedAt: new Date().toISOString(),
          appliedFilters: { isActive: true },
          sort: { field: 'name', direction: 'asc' },
        },
      }),
    ).not.toThrow();
  });

  it('accepts only a well-formed server-issued draft approval card', () => {
    expect(() => assertToolOutput({
      kind: 'orders',
      items: [{ id: 'product-id', requestedQuantity: 1, unitPrice: '10.00', availableQuantity: 5 }],
      summary: 'Draft proposal only. Stock is not reserved.',
      approval: {
        id: '00000000-0000-4000-8000-000000000001',
        status: 'PENDING',
        version: 0,
        payloadHash: 'a'.repeat(64),
        expiresAt: new Date().toISOString(),
      },
    }, 'prepare_draft_order')).not.toThrow();

    expect(() => assertToolOutput({
      kind: 'orders',
      items: [],
      summary: 'Draft proposal only.',
      approval: {
        id: 'model-invented-id', status: 'PENDING', version: 0,
        payloadHash: 'a'.repeat(64), expiresAt: new Date().toISOString(),
      },
    }, 'prepare_draft_order')).toThrow();
  });
});

it('accepts a read-only invoice download with a valid order reference only', () => {
  const item = { id:'11111111-1111-4111-8111-111111111111',orderNumber:'ORD-000021',status:'COMPLETED',invoiceAvailable:true };
  const output = {kind:'orders',entityType:'Order',resultSetRole:'DETAIL',items:[item],summary:'Available'};
  expect(()=>assertToolOutput(output,'crm_order_invoice')).not.toThrow();
  expect(()=>assertToolOutput({...output,items:[{...item,id:'invalid'}]},'crm_order_invoice')).toThrow();
  expect(()=>assertToolOutput({...output,kind:'help'},'crm_order_invoice')).toThrow();
});
