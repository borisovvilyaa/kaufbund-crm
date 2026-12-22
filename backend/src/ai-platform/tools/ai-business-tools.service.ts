import { resolveOrderNumber } from '../../orders/invoice-number.js';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ClientType, OrderStatus, Prisma, type Product } from '@prisma/client';
import {
  PERMISSIONS,
  type PermissionCode,
} from '../../common/constants/permissions.js';
import { ClientsService } from '../../clients/clients.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { OrdersService } from '../../orders/orders.service.js';
import { ProductsService } from '../../products/products.service.js';
import { PricingService } from '../../pricing/pricing.service.js';
import type {
  AiJsonSchema,
  AiToolHandler,
  AiToolInput,
} from './ai-tool.types.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';
import type { DatasetPage, DatasetQuery } from '../../common/dto/dataset-page.js';
import { decodeDatasetCursor, encodeDatasetCursor } from './ai-dataset-cursor.js';

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

const stringValue = (value: unknown, max = 100) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const uuidSchema: AiJsonSchema = { type: 'string', format: 'uuid' };
const objectSchema = (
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

function recordStatusFilter(status: unknown) {
  return status === 'all' ? { includeInactive: true } : { isActive: status !== 'inactive' };
}


function orderDateBounds(input: Record<string, unknown>) {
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

const inputSchemas: Record<string, AiJsonSchema> = {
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

function completeness(args: {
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

@Injectable()
export class AiBusinessToolsService {
  constructor(
    private readonly products: ProductsService,
    private readonly clients: ClientsService,
    private readonly orders: OrdersService,
    private readonly inventory: InventoryService,
    private readonly pricing: PricingService,
    @Optional() private readonly runtimeSettings?: AiRuntimeSettingsService,
  ) {}

  createHandlers(): AiToolHandler[] {
    return [
      this.searchProducts(),
      this.getProduct(),
      this.searchClients(),
      this.getClient(),
      this.searchOrders(),
      this.getOrder(),
      this.getClientOrders(),
      this.getInventory(),
      this.prepareDraftOrder(),
      this.appendDraftOrderNote(),
    ];
  }

  private appendDraftOrderNote(): AiToolHandler {
    return {
      key: 'append_draft_order_note',
      description: 'Append an internal note to a draft order only when explicitly requested. First resolve the order with search_orders or get_client_orders. Use the exact note text supplied by the user. The requester must confirm before the note is appended.',
      executionMode: 'CONFIRMED_WRITE',
      requiredPermissions: [PERMISSIONS.ORDERS_READ, PERMISSIONS.ORDERS_UPDATE],
      inputSchema: objectSchema({
        orderId: uuidSchema,
        note: { type: 'string', minLength: 1, maxLength: 500 },
      }, ['orderId', 'note']),
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.orderId) || typeof input.note !== 'string' || !input.note.trim()) {
          throw new BadRequestException('A resolved order and a non-empty note are required');
        }
        return { orderId: input.orderId, note: input.note.trim() };
      },
      execute: async () => { throw new Error('Appending an order note requires requester confirmation'); },
      executeConfirmed: async (input, actor, executionId) => {
        const result = await this.orders.appendDraftNote(String(input.orderId), String(input.note), actor.id, executionId);
        return { kind: 'orders', items: [result], summary: 'Internal note appended to the draft order.' };
      },
    };
  }

  private async datasetAccess(
    name: string,
    input: AiToolInput,
    userId: string,
    grants: PermissionCode[],
  ) {
    const { cursor, limit, completeResults: _completeResults, completeHistory: _completeHistory,
      aggregate: _aggregate, ...filters } = input;
    const configuredSize = (await this.runtimeSettings?.get())?.maxDataPageSize ?? 20;
    const pageSize = Math.min(configuredSize, typeof limit === 'number' ? limit : configuredSize);
    const position = decodeDatasetCursor(name, userId, filters, grants, cursor);
    return {
      query: { position, limit: pageSize } satisfies DatasetQuery,
      metadata: (result: { data: unknown[]; meta: { total: number }; dataset?: DatasetPage<unknown>['dataset'] }) => {
        if (!result.dataset) throw new Error('Dataset page metadata unavailable');
        const next = result.dataset.next;
        return {
          page: (position?.page ?? 0) + 1,
          pageSize,
          status: result.dataset.status,
          returnedCount: result.data.length,
          totalCount: result.meta.total,
          recordsLoaded: (position?.loaded ?? 0) + result.data.length,
          nextCursor: next ? encodeDatasetCursor(name, userId, filters, grants, next) : null,
        };
      },
    };
  }

  private pagingInput(input: AiToolInput) {
    return {
      ...(typeof input.cursor === 'string' ? { cursor: input.cursor } : {}),
      ...(typeof input.limit === 'number' ? { limit: input.limit } : {}),
    };
  }

  private searchProducts(): AiToolHandler {
    return {
      key: 'search_products',
      inputSchema: inputSchemas.search_products!,
      requiredPermissions: [PERMISSIONS.PRODUCTS_READ],
      conditionalPermissions: [
        {
          permission: PERMISSIONS.PRICING_READ,
          condition: 'When clientType or price sorting is requested',
        },
        {
          permission: PERMISSIONS.INVENTORY_READ,
          condition: 'When a stock filter, sort or aggregate is requested',
        },
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (
          input.clientType !== undefined &&
          !Object.values(ClientType).includes(input.clientType as ClientType)
        ) {
          throw new BadRequestException('Invalid clientType');
        }
        if (input.inStock !== undefined && typeof input.inStock !== 'boolean') {
          throw new BadRequestException('Invalid inStock');
        }
        if (
          input.sortBy !== undefined &&
          !['name', 'retailPrice', 'businessPrice', 'stockQuantity'].includes(
            String(input.sortBy),
          )
        ) {
          throw new BadRequestException('Invalid sortBy');
        }
        if (
          input.sortOrder !== undefined &&
          !['asc', 'desc'].includes(String(input.sortOrder))
        ) {
          throw new BadRequestException('Invalid sortOrder');
        }
        if (
          input.limit !== undefined &&
          (!Number.isInteger(input.limit) ||
            Number(input.limit) < 1 ||
            Number(input.limit) > 100)
        ) {
          throw new BadRequestException('Invalid result limit');
        }
        const threshold = input.aggregateStockAtMost;
        if (threshold !== undefined && (typeof threshold !== 'number' || !Number.isInteger(threshold) ||
            threshold < 0 || threshold > 2147483647 || input.cursor || input.completeResults)) {
          throw new BadRequestException('Stock aggregates require a nonnegative integer threshold and no cursor or full-row option');
        }
        const skus = Array.isArray(input.skus)
          ? [...new Set(input.skus.map((sku) => stringValue(sku)).filter(Boolean))]
          : [];
        return {
          ...(skus.length ? { skus } : {}),
          ...(threshold === undefined ? {} : { aggregateStockAtMost: threshold }),
          ...(input.completeResults === true ? { completeResults: true } : {}),
          search: stringValue(input.search),
          recordStatus: input.recordStatus ?? 'active',
          clientType: input.clientType as ClientType | undefined,
          inStock: input.inStock as boolean | undefined,
          sortBy: input.sortBy as string | undefined,
          sortOrder: input.sortOrder as 'asc' | 'desc' | undefined,
          ...this.pagingInput(input),
        };
      },
      additionalPermissions: (input) => [
        ...(input.clientType ? [PERMISSIONS.PRICING_READ] : []),
        ...(input.sortBy === 'retailPrice' || input.sortBy === 'businessPrice'
          ? [PERMISSIONS.PRICING_READ]
          : []),
        ...(input.aggregateStockAtMost !== undefined || input.inStock !== undefined || input.sortBy === 'stockQuantity'
          ? [PERMISSIONS.INVENTORY_READ]
          : []),
      ],
      execute: async (input, userId, grants) => {
        if (typeof input.aggregateStockAtMost === 'number') {
          const inventorySummary = await this.products.aggregateAiStock({
            ...(Array.isArray(input.skus) ? { skus: input.skus as string[] } : {}),
            search: stringValue(input.search),
            ...recordStatusFilter(input.recordStatus),
            inStock: input.inStock as boolean | undefined,
          }, input.aggregateStockAtMost);
          return {
            kind: 'products', items: [], totalCount: inventorySummary.products, analysis: { inventorySummary },
            summary: 'Complete stock counts for the matching product scope. Out-of-stock counts include quantities of zero or less.',
          };
        }
        const access = await this.datasetAccess('search_products', input, userId, grants);
        const rows = await this.products.findAiReadable({
          dataset: access.query,
          ...(Array.isArray(input.skus) ? { skus: input.skus as string[] } : {}),
          search: stringValue(input.search),
          ...recordStatusFilter(input.recordStatus),
          inStock: input.inStock as boolean | undefined,
          sortBy: String(input.sortBy ?? 'name'),
          sortOrder: (input.sortOrder ?? 'asc') as 'asc' | 'desc',
        });
        const metadata = access.metadata(rows);
        const items = rows.data.map((product) =>
          this.productSnapshot(
            product as Record<string, unknown>,
            grants,
            input.clientType as ClientType | undefined,
          ),
        );
        return {
          kind: 'products',
          entityType: 'Product',
          resultSetRole: 'SEARCH',
          items,
          totalCount: rows.meta.total,
          completeness: completeness({
            ...metadata,
            appliedFilters: {
              search: stringValue(input.search),
              isActive: recordStatusFilter(input.recordStatus).isActive ?? null,
              ...(Array.isArray(input.skus) ? { requestedSkus: input.skus.join(',') } : {}),
              ...(input.inStock !== undefined
                ? { inStock: input.inStock as boolean }
                : {}),
              ...(input.clientType
                ? { clientType: String(input.clientType) }
                : {}),
            },
            sort: {
              field: String(input.sortBy ?? 'name'),
              direction: (input.sortOrder ?? 'asc') as 'asc' | 'desc',
            },
          }),
          summary: this.datasetSummary('products', metadata),
        };
      },
    };
  }

  private getProduct(): AiToolHandler {
    return {
      key: 'get_product',
      inputSchema: inputSchemas.get_product!,
      requiredPermissions: [PERMISSIONS.PRODUCTS_READ],
      conditionalPermissions: [
        {
          permission: PERMISSIONS.PRICING_READ,
          condition: 'When clientType is requested',
        },
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.productId))
          throw new BadRequestException('Invalid productId');
        if (
          input.clientType !== undefined &&
          !Object.values(ClientType).includes(input.clientType as ClientType)
        ) {
          throw new BadRequestException('Invalid clientType');
        }
        return {
          productId: input.productId,
          clientType: input.clientType as ClientType | undefined,
        };
      },
      additionalPermissions: (input) =>
        input.clientType ? [PERMISSIONS.PRICING_READ] : [],
      execute: async (input, _userId, grants) => {
        const product = await this.products.findAiReadableOne(
          input.productId as string,
        );
        const item = this.productSnapshot(
          product as Record<string, unknown>,
          grants,
          input.clientType as ClientType | undefined,
        );
        return {
          kind: 'product',
          entityType: 'Product',
          resultSetRole: 'DETAIL',
          items: [item],
          summary: `Product ${item.name} details.`,
        };
      },
    };
  }

  private searchClients(): AiToolHandler {
    return {
      key: 'search_clients',
      inputSchema: inputSchemas.search_clients!,
      requiredPermissions: [PERMISSIONS.CLIENTS_READ],
      validate: (value) => {
        const input = this.objectInput(value);
        return {
          search: stringValue(input.search),
          recordStatus: input.recordStatus ?? 'active',
          ...this.pagingInput(input),
        };
      },
      execute: async (input, userId, grants) => {
        const access = await this.datasetAccess('search_clients', input, userId, grants);
        const rows = await this.clients.findAiReadable({
          dataset: access.query,
          search: stringValue(input.search),
          ...recordStatusFilter(input.recordStatus),
        });
        const metadata = access.metadata(rows);
        const items = rows.data.map((client) => {
          const row = client as Record<string, unknown>;
          return {
            id: row.id,
            type: row.type,
            name: row.name,
            companyName: row.companyName,
            isActive: row.isActive,
          };
        });
        return {
          kind: 'clients',
          entityType: 'Client',
          resultSetRole: 'SEARCH',
          items,
          totalCount: rows.meta.total,
          completeness: completeness({
            ...metadata,
            appliedFilters: {
              search: stringValue(input.search),
              isActive: recordStatusFilter(input.recordStatus).isActive ?? null,
            },
            sort: { field: 'name', direction: 'asc' },
          }),
          summary: this.datasetSummary('clients', metadata),
        };
      },
    };
  }

  private getClient(): AiToolHandler {
    return {
      key: 'get_client',
      inputSchema: inputSchemas.get_client!,
      requiredPermissions: [PERMISSIONS.CLIENTS_READ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.clientId))
          throw new BadRequestException('Invalid clientId');
        return { clientId: input.clientId };
      },
      execute: async (input) => {
        const client = (await this.clients.findOneAiReadable(
          input.clientId as string,
        )) as Record<string, unknown>;
        const item = {
          id: client.id,
          type: client.type,
          name: client.name,
          companyName: client.companyName,
          isActive: client.isActive,
        };
        return {
          kind: 'clients',
          entityType: 'Client',
          resultSetRole: 'DETAIL',
          items: [item],
          summary:
            'Client details. Contact details are not exposed through the current AI field allowlist.',
        };
      },
    };
  }

  private searchOrders(): AiToolHandler {
    return {
      key: 'search_orders',
      inputSchema: inputSchemas.search_orders!,
      requiredPermissions: [PERMISSIONS.ORDERS_READ],
      conditionalPermissions: [
        {
          permission: PERMISSIONS.CLIENTS_READ,
          condition: 'When filtering by clientId',
        },
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (input.clientId !== undefined && !isUuid(input.clientId)) {
          throw new BadRequestException('Invalid clientId');
        }
        const bounds = orderDateBounds(input);
        if (stringValue(input.search) && (bounds.dateFrom || bounds.dateTo)) {
          throw new BadRequestException('Use date filters on the order list without an exact order number');
        }
        return {
          ...bounds,
          search: stringValue(input.search),
          clientId: input.clientId as string | undefined,
          aggregate: input.aggregate === true,
          ...this.pagingInput(input),
        };
      },
      additionalPermissions: (input) =>
        input.clientId ? [PERMISSIONS.CLIENTS_READ] : [],
      execute: async (input, userId, grants) => {
        const search = stringValue(input.search);
        if (search && input.cursor) throw new BadRequestException('Exact order lookup has no continuation');
        const access = await this.datasetAccess('search_orders', input, userId, grants);
        const clientId = input.clientId as string | undefined;
        const matchingOrder = search ? await this.orders.findByOrderNumber(resolveOrderNumber(search)) : undefined;
        const page = search ? null : await this.orders.findAll({
          dataset: access.query,
          dateFrom: input.dateFrom as string | undefined,
          dateTo: input.dateTo as string | undefined,
          clientId,
          sortBy: 'createdAt',
          sortOrder: 'desc',
          analyzeDataset: input.aggregate === true,
        });
        const source = page?.data ?? (matchingOrder && (!clientId || matchingOrder.clientId === clientId)
          ? [matchingOrder]
          : []);
        const items = source.map((order) => this.orderSnapshot(order as Record<string, unknown>, grants));
        const total = page?.meta.total ?? items.length;
        const metadata = page ? access.metadata(page) : {
          page: 1, pageSize: 1, returnedCount: items.length, totalCount: total, nextCursor: null,
        };
        const analytics = page?.analysis
          ? this.orderAnalytics(page.analysis, grants)
          : undefined;
        return {
          kind: 'orders',
          entityType: 'Order',
          resultSetRole: 'SEARCH',
          items,
          totalCount: total,
          completeness: completeness({
            ...metadata,
            appliedFilters: {
              ...(typeof input.dateFrom === 'string' ? { dateFrom: input.dateFrom } : {}),
              ...(typeof input.dateTo === 'string' ? { dateTo: input.dateTo } : {}),
              ...(search ? { orderNumber: search } : {}),
              ...(input.clientId ? { clientId: String(input.clientId) } : {}),
            },
            sort: search ? null : { field: 'createdAt', direction: 'desc' },
          }),
          ...(analytics ? { analysis: analytics } : {}),
          summary: this.datasetSummary('orders', metadata),
        };
      },
    };
  }

  private getOrder(): AiToolHandler {
    return {
      key: 'get_order',
      inputSchema: inputSchemas.get_order!,
      requiredPermissions: [PERMISSIONS.ORDERS_READ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (isUuid(input.orderId) && input.orderNumber === undefined) return { orderId: input.orderId };
        if (input.orderId === undefined && typeof input.orderNumber === 'string' && input.orderNumber.trim()) {
          return { orderNumber: input.orderNumber.trim() };
        }
        throw new BadRequestException('Provide one order reference or exact order number');
      },
      execute: async (input, _userId, grants) => {
        const order = (typeof input.orderId === 'string'
          ? await this.orders.findOne(input.orderId)
          : await this.orders.findByOrderNumber(resolveOrderNumber(input.orderNumber as string))) as Record<string, unknown> | null;
        if (!order) throw new NotFoundException('Order not found');
        const item = { ...this.orderSnapshot(order, grants),
          ...(grants.includes(PERMISSIONS.ORDERS_UPDATE) ? { internalNotes: order.internalNotes ?? null } : {}),
        };
        return {
          kind: 'orders',
          entityType: 'Order',
          resultSetRole: 'DETAIL',
          items: [item],
          summary: `Order ${String(item.orderNumber)} details.`,
        };
      },
    };
  }

  private getClientOrders(): AiToolHandler {
    return {
      key: 'get_client_orders',
      inputSchema: inputSchemas.get_client_orders!,
      requiredPermissions: [PERMISSIONS.CLIENTS_READ, PERMISSIONS.ORDERS_READ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.clientId))
          throw new BadRequestException('Invalid clientId');
        if (
          input.status !== undefined &&
          !Object.values(OrderStatus).includes(input.status as OrderStatus)
        ) {
          throw new BadRequestException('Invalid order status filter');
        }
        const dateBounds = orderDateBounds(input);
        return {
          clientId: input.clientId,
          status: input.status as OrderStatus | undefined,
          completeHistory: input.completeHistory === true,
          dateFrom: dateBounds.dateFrom,
          dateTo: dateBounds.dateTo,
          ...this.pagingInput(input),
        };
      },
      execute: async (input, userId, grants) => {
        const client = await this.clients.findOneAiReadable(input.clientId as string);
        const access = await this.datasetAccess('get_client_orders', input, userId, grants);
        const page = await this.orders.findAll({
          dataset: access.query,
          clientId: input.clientId as string,
          status: input.status as OrderStatus | undefined,
          dateFrom: input.dateFrom as string | undefined,
          dateTo: input.dateTo as string | undefined,
          sortBy: 'createdAt',
          sortOrder: 'desc',
          analyzeDataset: input.completeHistory === true,
        });
        const items = page.data.map((order) => this.orderSnapshot(order as Record<string, unknown>, grants));
        const metadata = access.metadata(page);
        const analysis = page.analysis
          ? this.orderAnalytics(page.analysis, grants)
          : undefined;
        return {
          kind: 'orders',
          entityType: 'Order',
          resultSetRole: 'SEARCH',
          items,
          totalCount: page.meta.total,
          completeness: completeness({
            ...metadata,
            appliedFilters: {
              clientId: String(input.clientId),
              ...(input.status ? { status: String(input.status) } : {}),
              ...(typeof input.dateFrom === 'string' ? { dateFrom: input.dateFrom } : {}),
              ...(typeof input.dateTo === 'string' ? { dateTo: input.dateTo } : {}),
              ...(input.completeHistory ? { completeHistory: true } : {}),
            },
            sort: { field: 'createdAt', direction: 'desc' },
          }),
          ...(analysis ? { analysis } : {}),
          summary: `${client.companyName || client.name}. ${this.datasetSummary('orders', metadata)}`,
        };
      },
    };
  }

  private getInventory(): AiToolHandler {
    return {
      key: 'get_inventory',
      inputSchema: inputSchemas.get_inventory!,
      requiredPermissions: [PERMISSIONS.INVENTORY_READ],
      conditionalPermissions: [
        {
          permission: PERMISSIONS.PRODUCTS_READ,
          condition: 'Only to include product identity fields',
        },
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (input.productId !== undefined && !isUuid(input.productId)) {
          throw new BadRequestException('Invalid productId');
        }
        return {
          productId: input.productId as string | undefined,
          search: stringValue(input.search),
          ...this.pagingInput(input),
        };
      },
      execute: async (input, userId, grants) => {
        if (input.productId && input.cursor) throw new BadRequestException('Exact inventory lookup has no continuation');
        const access = await this.datasetAccess('get_inventory', input, userId, grants);
        const page = input.productId ? null : await this.inventory.findAll({
          dataset: access.query,
          search: stringValue(input.search) || undefined,
        });
        const result = page?.data ?? [await this.inventory.findByProductId(input.productId as string)];
        const totalCount = page?.meta.total ?? result.length;
        const metadata = page ? access.metadata(page) : {
          page: 1, pageSize: 1, returnedCount: result.length, totalCount, nextCursor: null,
        };
        const observedAt = new Date().toISOString();
        const items = result.map((value) => {
          const row = value as unknown as Record<string, unknown>;
          const product = row.product as Record<string, unknown> | undefined;
          return {
            productId: row.productId,
            quantity: row.quantity,
            observedAt,
            ...(grants.includes(PERMISSIONS.PRODUCTS_READ) && product
              ? {
                  product: {
                    id: product.id,
                    name: product.name,
                    sku: product.sku,
                    isActive: product.isActive,
                  },
                }
              : {}),
          };
        });
        return {
          kind: 'inventory',
          items,
          totalCount,
          completeness: completeness({
            ...metadata,
            appliedFilters: input.productId
              ? { productId: String(input.productId) }
              : {
                  search: stringValue(input.search),
                },
            sort: input.productId
              ? null
              : { field: 'updatedAt', direction: 'desc' },
          }),
          summary: this.datasetSummary('inventory records', metadata),
        };
      },
    };
  }

  prepareDraftOrder(): AiToolHandler {
    return {
      key: 'prepare_draft_order',
      executionMode: 'APPROVAL_PROPOSAL',
      inputSchema: inputSchemas.prepare_draft_order!,
      requiredPermissions: [
        PERMISSIONS.ORDERS_CREATE,
        PERMISSIONS.CLIENTS_READ,
        PERMISSIONS.ORDERS_READ,
        PERMISSIONS.PRODUCTS_READ,
        PERMISSIONS.PRICING_READ,
        PERMISSIONS.INVENTORY_READ,
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.clientId) || !Array.isArray(input.items)) {
          throw new BadRequestException('Invalid draft-order proposal');
        }
        const items = input.items.map((value) => {
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new BadRequestException('Invalid proposal line');
          }
          const line = value as Record<string, unknown>;
          if (
            !isUuid(line.productId) ||
            !Number.isInteger(line.quantity) ||
            Number(line.quantity) < 1 ||
            Number(line.quantity) > 10000
          ) {
            throw new BadRequestException('Invalid proposal quantity');
          }
          return { productId: line.productId, quantity: Number(line.quantity) };
        });
        if (!items.length || items.length > 20) {
          throw new BadRequestException('Proposal must have 1–20 lines');
        }
        const budgetAmount = input.budgetAmount as number | undefined;
        const budgetCurrency = typeof input.budgetCurrency === 'string' ? input.budgetCurrency.toUpperCase() : undefined;
        if ((budgetAmount !== undefined || budgetCurrency !== undefined) &&
            (budgetAmount === undefined || !budgetCurrency || !/^[A-Z]{3}$/.test(budgetCurrency))) {
          throw new BadRequestException('Specify both the budget amount and currency');
        }
        return {
          clientId: input.clientId,
          items,
          ...(typeof input.internalNotes === 'string' && input.internalNotes.trim() ? { internalNotes: input.internalNotes.trim() } : {}),
          ...(budgetAmount !== undefined ? { budgetAmount, budgetCurrency: budgetCurrency! } : {}),
        };
      },
      execute: async (input) => {
        const client = await this.clients.findOneAiReadable(
          input.clientId as string,
        );
        if (client.type !== ClientType.BUSINESS || !client.isActive) {
          throw new BadRequestException(
            'Draft AI orders require an active business client',
          );
        }
        const items = await Promise.all(
          (input.items as Array<{ productId: string; quantity: number }>).map(
            async (line) => {
              const product = await this.products.findAiReadableOne(
                line.productId,
              );
              if (!product.isActive) {
                throw new BadRequestException(
                  `Product ${product.sku} is no longer active`,
                );
              }
              if (!product.inventory) {
                throw new BadRequestException(
                  `Inventory could not be verified for ${product.sku}; draft creation is blocked`,
                );
              }
              const unitPrice = this.pricing.resolveUnitPrice(
                product as Pick<Product, 'retailPrice' | 'businessPrice'>,
                ClientType.BUSINESS,
              );
              return {
                id: product.id,
                name: product.name,
                sku: product.sku,
                requestedQuantity: line.quantity,
                unitPrice: unitPrice.toFixed(2),
                currency: product.currency,
                availableQuantity: product.inventory.quantity,
                stockObservedAt: new Date().toISOString(),
                insufficientStock: product.inventory.quantity < line.quantity,
              };
            },
          ),
        );
        const total = items.reduce(
          (sum, item) => sum.plus(new Prisma.Decimal(item.unitPrice).times(item.requestedQuantity)),
          new Prisma.Decimal(0),
        );
        const currency = items[0]!.currency;
        const budgetCurrency = input.budgetCurrency;
        const budgetAmount = input.budgetAmount as number | undefined;
        const blockedReason = items.some((item) => item.currency !== currency)
          ? 'MIXED_CURRENCIES'
          : budgetCurrency && budgetCurrency !== currency
            ? 'BUDGET_CURRENCY_MISMATCH'
            : budgetAmount !== undefined && total.gt(budgetAmount)
              ? 'BUDGET_EXCEEDED'
              : null;
        return {
          kind: 'orders',
          items,
          analysis: { draftProposal: {
            currency, total: total.toFixed(2), blockedReason, customer: client.companyName || client.name,
            ...(budgetAmount !== undefined ? { budgetAmount, budgetCurrency } : {}),
          } },
          summary:
            `Draft proposal for ${client.companyName || client.name}. Estimated total ${total.toFixed(2)} ${items[0]?.currency ?? ''}. Stock is not reserved. ${items.some((item) => item.insufficientStock) ? 'Some quantities exceed current stock; approval is still required.' : ''}`.trim(),
        };
      },
    };
  }

  private productSnapshot(
    product: Record<string, unknown>,
    grants: PermissionCode[],
    clientType?: ClientType,
  ) {
    const brand = product.brand as Record<string, unknown> | null;
    const category = product.category as Record<string, unknown> | null;
    const inventory = product.inventory as Record<string, unknown> | null;
    const item: Record<string, unknown> = {
      id: product.id,
      sku: product.sku,
      name: product.name,
      description: product.description,
      isActive: product.isActive,
      ...(brand ? { brand: { name: brand.name } } : {}),
      ...(category ? { category: { name: category.name } } : {}),
      currency: product.currency,
    };
    if (grants.includes(PERMISSIONS.PRICING_READ) && clientType) {
      const price = this.pricing.resolveUnitPrice(
        product as Pick<Product, 'retailPrice' | 'businessPrice'>,
        clientType,
      );
      item.price = price.toFixed(2);
      item.priceType = clientType;
    }
    if (grants.includes(PERMISSIONS.INVENTORY_READ) && inventory) {
      item.quantity = inventory.quantity;
      item.stockObservedAt = new Date().toISOString();
    }
    return item;
  }

  private orderSnapshot(
    order: Record<string, unknown>,
    grants: PermissionCode[],
  ) {
    const items = Array.isArray(order.items)
      ? (order.items as Record<string, unknown>[])
      : [];
    const client = order.client as Record<string, unknown> | null;
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt instanceof Date ? order.createdAt.toISOString() : order.createdAt,
      subtotal: order.subtotal?.toString?.() ?? order.subtotal,
      discountAmount:
        order.discountAmount?.toString?.() ?? order.discountAmount,
      totalAmount: order.totalAmount?.toString?.() ?? order.totalAmount,
      currency: order.currency,
      items: items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: item.unitPrice?.toString?.() ?? item.unitPrice,
        lineTotal: item.lineTotal?.toString?.() ?? item.lineTotal,
      })),
      ...(grants.includes(PERMISSIONS.CLIENTS_READ) && client
        ? {
            client: {
              id: client.id,
              type: client.type,
              name: client.name,
              companyName: client.companyName,
            },
          }
        : {}),
    };
  }

  private orderAnalytics(
    aggregate: Awaited<ReturnType<typeof import('../../orders/order-dataset-analytics.js').analyzeOrderDataset>>,
    grants: PermissionCode[],
  ) {
    return {
      ...aggregate.facts,
      comparison: this.compareCompletedOrderLines(aggregate.latestCompleted.map(
        (order) => this.orderSnapshot(order, grants),
      )),
    };
  }

  private compareCompletedOrderLines(orders: Record<string, unknown>[]) {
    const sorted = [...orders].sort((a, b) => {
      const aTime = a.createdAt instanceof Date ? a.createdAt.getTime() : Date.parse(String(a.createdAt ?? ''));
      const bTime = b.createdAt instanceof Date ? b.createdAt.getTime() : Date.parse(String(b.createdAt ?? ''));
      return bTime - aTime;
    });
    const [latest, previous] = sorted;
    if (!latest || !previous) return null;
    const indexLines = (order: Record<string, unknown>) => {
      const lines = Array.isArray(order.items) ? order.items as Record<string, unknown>[] : [];
      return new Map(lines.map((line) => {
        const key = typeof line.productId === 'string'
          ? `id:${line.productId}`
          : `sku:${typeof line.sku === 'string' ? line.sku : ''}|name:${typeof line.productName === 'string' ? line.productName : ''}`;
        return [key, line] as const;
      }));
    };
    const latestLines = indexLines(latest);
    const previousLines = indexLines(previous);
    const keys = new Set([...latestLines.keys(), ...previousLines.keys()]);
    const items = [...keys].flatMap((key) => {
      const current = latestLines.get(key);
      const before = previousLines.get(key);
      if (!current || !before) {
        const line = current ?? before;
        return line ? [{
          productName: typeof line.productName === 'string' ? line.productName : 'Unknown product',
          sku: typeof line.sku === 'string' ? line.sku : null,
          change: current ? 'ADDED' : 'REMOVED',
          previousQuantity: typeof before?.quantity === 'number' ? before.quantity : null,
          currentQuantity: typeof current?.quantity === 'number' ? current.quantity : null,
          previousUnitPrice: before?.unitPrice?.toString?.() ?? null,
          currentUnitPrice: current?.unitPrice?.toString?.() ?? null,
        }] : [];
      }
      const previousQuantity = typeof before.quantity === 'number' ? before.quantity : null;
      const currentQuantity = typeof current.quantity === 'number' ? current.quantity : null;
      const previousUnitPrice = before.unitPrice?.toString?.() ?? null;
      const currentUnitPrice = current.unitPrice?.toString?.() ?? null;
      const quantityChanged = previousQuantity !== currentQuantity;
      const priceChanged = previousUnitPrice !== currentUnitPrice;
      if (!quantityChanged && !priceChanged) return [];
      return [{
        productName: typeof current.productName === 'string' ? current.productName : 'Unknown product',
        sku: typeof current.sku === 'string' ? current.sku : null,
        change: quantityChanged && priceChanged ? 'QUANTITY_AND_PRICE_CHANGED' : quantityChanged ? 'QUANTITY_CHANGED' : 'PRICE_CHANGED',
        previousQuantity,
        currentQuantity,
        previousUnitPrice,
        currentUnitPrice,
      }];
    });
    return {
      fromOrder: String(previous.orderNumber ?? ''),
      toOrder: String(latest.orderNumber ?? ''),
      items,
    };
  }

  private datasetSummary(label: string, metadata: {
    page: number;
    returnedCount: number;
    totalCount: number;
    nextCursor: string | null;
    status?: string;
  }) {
    if (metadata.status === 'DATASET_CHANGED')
      return 'The dataset changed. Restart the scan before drawing conclusions.';
    if (metadata.status === 'SOURCE_INCONSISTENT')
      return 'Page coverage could not be verified. Restart the scan before drawing conclusions.';
    if (metadata.nextCursor)
      return `Showing ${metadata.returnedCount} ${label} from ${metadata.totalCount} matches. Continue with the cursor for more rows.`;
    if (metadata.page > 1)
      return `Showing the final ${metadata.returnedCount} ${label} from ${metadata.totalCount} matches.`;
    return `Found ${metadata.totalCount} matching ${label}.`;
  }

  private objectInput(value: unknown): AiToolInput {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('Tool input must be an object');
    }
    return value as AiToolInput;
  }
}
