import { BadRequestException } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import type { AiJsonSchema } from './ai-tool.types.js';

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

export const stringValue = (value: unknown, max = 100) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export const uuidSchema: AiJsonSchema = { type: 'string', format: 'uuid' };
export const objectSchema = (
  properties: Record<string, AiJsonSchema>,
  required: string[] = [],
): AiJsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const cursorSchema: AiJsonSchema = { type: 'string', minLength: 1, maxLength: 1024 };
const pageLimitSchema: AiJsonSchema = { type: 'integer', minimum: 1, maximum: 100 };
const recordStatusSchema: AiJsonSchema = { type: 'string', enum: ['active', 'inactive', 'all'] };

export function recordStatusFilter(status: unknown) {
  return status === 'all' ? { includeInactive: true } : { isActive: status !== 'inactive' };
}


export function orderDateBounds(input: Record<string, unknown>) {
  const bounds: { dateFrom?: string; dateTo?: string } = {};
  for (const field of ['dateFrom', 'dateTo'] as const) {
    const value = input[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value.slice(0, 10)) {
      throw new BadRequestException(`Invalid ${field} date`);
    }
    bounds[field] = value.length === 10
      ? value + (field === 'dateFrom' ? 'T00:00:00.000Z' : 'T23:59:59.999Z')
      : new Date(value).toISOString();
  }
  if (bounds.dateFrom && bounds.dateTo && bounds.dateFrom > bounds.dateTo) {
    throw new BadRequestException('dateFrom must be earlier than or equal to dateTo');
  }
  return bounds;
}

export const inputSchemas: Record<string, AiJsonSchema> = {
  search_products: objectSchema({
    recordStatus: recordStatusSchema,
    cursor: cursorSchema,
    completeResults: { type: 'boolean' },
    skus: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 100 } },
    search: { type: 'string', maxLength: 100 },
    clientType: { type: 'string', enum: ['BUSINESS', 'RETAIL'] },
    aggregateStockAtMost: { type: 'integer', minimum: 0, maximum: 2147483647 },
    inStock: { type: 'boolean' },
    sortBy: {
      type: 'string',
      enum: ['name', 'retailPrice', 'businessPrice', 'stockQuantity'],
    },
    sortOrder: { type: 'string', enum: ['asc', 'desc'] },
    limit: pageLimitSchema,
  }),
  get_product: objectSchema(
    {
      productId: uuidSchema,
      clientType: { type: 'string', enum: ['BUSINESS', 'RETAIL'] },
    },
    ['productId'],
  ),
  search_clients: objectSchema({
    recordStatus: recordStatusSchema,
    search: { type: 'string', maxLength: 100 },
    completeResults: { type: 'boolean' },
    cursor: cursorSchema,
    limit: pageLimitSchema,
  }),
  get_client: objectSchema({ clientId: uuidSchema }, ['clientId']),
  search_orders: objectSchema({
    dateFrom: { type: 'string', maxLength: 40 },
    dateTo: { type: 'string', maxLength: 40 },
    search: { type: 'string', maxLength: 100 },
    clientId: uuidSchema,
    cursor: cursorSchema,
    limit: pageLimitSchema,
    aggregate: { type: 'boolean' },
  }),
  get_order: objectSchema({ orderId: uuidSchema, orderNumber: { type: 'string', minLength: 1, maxLength: 80 } }),
  get_client_orders: objectSchema(
    {
      clientId: uuidSchema,
      status: { type: 'string', enum: Object.values(OrderStatus) },
      completeHistory: { type: 'boolean' },
      cursor: cursorSchema,
      limit: pageLimitSchema,
      dateFrom: { type: 'string', maxLength: 40 },
      dateTo: { type: 'string', maxLength: 40 },
    },
    ['clientId'],
  ),
  get_inventory: objectSchema({
    limit: pageLimitSchema,
    productId: uuidSchema,
    search: { type: 'string', maxLength: 100 },
    cursor: cursorSchema,
    completeResults: { type: 'boolean' },
  }),
  prepare_draft_order: objectSchema(
    {
      clientId: uuidSchema,
      internalNotes: { type: 'string', maxLength: 4000 },
      budgetAmount: { type: 'number', minimum: 0.01, maximum: 10000000 },
      budgetCurrency: { type: 'string', minLength: 3, maxLength: 3 },
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: objectSchema(
          {
            productId: uuidSchema,
            quantity: { type: 'integer', minimum: 1, maximum: 10000 },
          },
          ['productId', 'quantity'],
        ),
      },
    },
    ['clientId', 'items'],
  ),
};

export function completeness(args: {
  page: number;
  pageSize: number;
  returnedCount: number;
  totalCount: number;
  appliedFilters?: Record<string, string | number | boolean | null>;
  sort?: { field: string; direction: 'asc' | 'desc' } | null;
  status?:
    | 'PAGE'
    | 'COMPLETE'
    | 'PAGE_LIMIT'
    | 'DATASET_CHANGED'
    | 'SOURCE_INCONSISTENT'
    | 'PAGE_ERROR';
  nextCursor?: string | null;
  recordsLoaded?: number;
}) {
  const totalCount = Math.max(0, args.totalCount);
  const returnedCount = Math.max(0, args.returnedCount);
  const hasMore = args.nextCursor !== undefined ? args.nextCursor !== null : returnedCount < totalCount;
  const status = args.status ?? (hasMore ? 'PAGE' : 'COMPLETE');
  return {
    page: args.page,
    pageSize: args.pageSize,
    returnedCount,
    totalCount,
    hasMore,
    isComplete: status === 'COMPLETE',
    pagesVisited: args.page,
    recordsLoaded: args.recordsLoaded ?? returnedCount,
    ...(args.nextCursor !== undefined ? { nextCursor: args.nextCursor } : {}),
    status,
    observedAt: new Date().toISOString(),
    appliedFilters: args.appliedFilters ?? {},
    sort: args.sort ?? null,
  } as const;
}
