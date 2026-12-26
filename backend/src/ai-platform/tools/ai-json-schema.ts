import { BadRequestException } from '@nestjs/common';
import type { AiJsonSchema } from './ai-tool.types.js';

export class AiToolContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiToolContractError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function assertJsonSchema(
  value: unknown,
  schema: AiJsonSchema,
  label = 'value',
): void {
  const fail = (reason: string): never => {
    throw new BadRequestException(`${label} ${reason}`);
  };

  if (value === null && schema.nullable) return;

  if (schema.type === 'object') {
    if (!isRecord(value)) fail('must be an object');
    const objectValue = value as Record<string, unknown>;
    for (const required of schema.required ?? [])
      if (!(required in objectValue))
        fail(`is missing required field ${required}`);
    const properties = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(objectValue))
        if (!(key in properties)) fail(`contains unsupported field ${key}`);
    }
    for (const [key, propertySchema] of Object.entries(properties))
      if (key in objectValue)
        assertJsonSchema(objectValue[key], propertySchema, `${label}.${key}`);
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) fail('must be an array');
    const arrayValue = value as unknown[];
    if (schema.minItems !== undefined && arrayValue.length < schema.minItems)
      fail(`must contain at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && arrayValue.length > schema.maxItems)
      fail(`must contain no more than ${schema.maxItems} items`);
    if (schema.items)
      arrayValue.forEach((item, index) =>
        assertJsonSchema(item, schema.items!, `${label}[${index}]`),
      );
    return;
  }

  if (schema.type === 'string') {
    if (typeof value !== 'string') fail('must be a string');
    const stringValue = value as string;
    if (schema.minLength !== undefined && stringValue.length < schema.minLength)
      fail(`must be at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && stringValue.length > schema.maxLength)
      fail(`must be no more than ${schema.maxLength} characters`);
    if (
      schema.format === 'uuid' &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        stringValue,
      )
    )
      fail('must be a UUID');
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value)) fail('must be an integer');
    const numeric = Number(value);
    if (schema.minimum !== undefined && numeric < schema.minimum)
      fail(`must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && numeric > schema.maximum)
      fail(`must be no more than ${schema.maximum}`);
  } else if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value))
      fail('must be a number');
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') {
    fail('must be a boolean');
  }

  if (schema.enum && !schema.enum.includes(value as string | number | boolean))
    fail(`must be one of ${schema.enum.join(', ')}`);
}

const objectFields = (fields: Record<string, AiJsonSchema>): AiJsonSchema => ({
  type: 'object',
  properties: fields,
  additionalProperties: false,
});

const itemSchemas: Record<string, AiJsonSchema> = {
  crm_order_invoice: {
    ...objectFields({ id: { type:'string',format:'uuid' }, orderNumber:{type:'string'}, status:{type:'string'}, invoiceAvailable:{type:'boolean',enum:[true]} }),
    required:['id','orderNumber','status','invoiceAvailable'],
  },
  append_draft_order_note: objectFields({ id: {}, orderNumber: {}, status: {}, noteAdded: { type: 'boolean' } }),
  commercial_proposal: objectFields({ key: {}, version: {}, code: {} }),
  read_attachment: objectFields({page:{type:'integer'},pages:{type:'integer'},body:{type:'string',maxLength:24000}}),
  working_objects: objectFields({
    objectType: { type: 'string', maxLength: 60 },
    title: { type: 'string', maxLength: 120 },
    objectStatus: { type: 'string', maxLength: 40 },
    key: { type: 'string', maxLength: 64 },
    version: { type: 'integer', minimum: 1 },
    valueJson: { type: 'string', maxLength: 4096 },
    code: { type: 'string', enum: ['UNAVAILABLE', 'NOT_FOUND', 'VERSION_CONFLICT'] },
  }),
  search_products: objectFields({
    id: {},
    sku: {},
    name: {},
    description: {},
    isActive: {},
    brand: objectFields({ name: {} }),
    category: objectFields({ name: {} }),
    currency: {},
    price: {},
    priceType: {},
    quantity: {},
    stockObservedAt: {},
  }),
  get_product: objectFields({
    id: {},
    sku: {},
    name: {},
    description: {},
    isActive: {},
    brand: objectFields({ name: {} }),
    category: objectFields({ name: {} }),
    currency: {},
    price: {},
    priceType: {},
    quantity: {},
    stockObservedAt: {},
  }),
  search_clients: objectFields({
    id: {},
    type: {},
    name: {},
    companyName: {},
    isActive: {},
  }),
  get_client: objectFields({
    id: {},
    type: {},
    name: {},
    companyName: {},
    isActive: {},
  }),
  search_orders: objectFields({
    id: {},
    orderNumber: {},
    status: {},
    createdAt: {},
    subtotal: {},
    discountAmount: {},
    totalAmount: {},
    currency: {},
    items: {
      type: 'array',
      items: objectFields({
        productId: {},
        productName: {},
        sku: {},
        quantity: {},
        unitPrice: {},
        lineTotal: {},
      }),
    },
    client: objectFields({ id: {}, type: {}, name: {}, companyName: {} }),
  }),
  get_order: objectFields({
    id: {},
    orderNumber: {},
    status: {},
    createdAt: {},
    subtotal: {},
    discountAmount: {},
    totalAmount: {},
    currency: {},
    internalNotes: { type: 'string', nullable: true },
    items: {
      type: 'array',
      items: objectFields({
        productId: {},
        productName: {},
        sku: {},
        quantity: {},
        unitPrice: {},
        lineTotal: {},
      }),
    },
    client: objectFields({ id: {}, type: {}, name: {}, companyName: {} }),
  }),
  get_client_orders: objectFields({
    id: {},
    orderNumber: {},
    status: {},
    createdAt: {},
    subtotal: {},
    discountAmount: {},
    totalAmount: {},
    currency: {},
    items: {
      type: 'array',
      items: objectFields({
        productId: {},
        productName: {},
        sku: {},
        quantity: {},
        unitPrice: {},
        lineTotal: {},
      }),
    },
    client: objectFields({ id: {}, type: {}, name: {}, companyName: {} }),
  }),
  get_inventory: objectFields({
    productId: {},
    quantity: {},
    observedAt: {},
    product: objectFields({ id: {}, name: {}, sku: {}, isActive: {} }),
  }),
  prepare_draft_order: objectFields({
    id: {},
    name: {},
    sku: {},
    requestedQuantity: {},
    unitPrice: {},
    currency: {},
    availableQuantity: {},
    stockObservedAt: {},
    insufficientStock: {},
  }),
};

const paginatedTools = new Set([
  'search_products',
  'search_clients',
  'search_orders',
  'get_client_orders',
  'get_inventory',
]);

const expectedKinds: Record<string, string> = {
  search_products: 'products',
  get_product: 'product',
  search_clients: 'clients',
  get_client: 'clients',
  search_orders: 'orders',
  get_order: 'orders',
  crm_order_invoice: 'orders',
  get_client_orders: 'orders',
  get_inventory: 'inventory',
  read_attachment: 'help',
  working_objects: 'help',
  commercial_proposal: 'help',
  append_draft_order_note: 'orders',
  prepare_draft_order: 'orders',
};

export const AI_PAGINATED_TOOL_NAMES = paginatedTools;

function outputSchemaFor(toolName: string): AiJsonSchema {
  const crm = toolName.startsWith('crm_') && !Object.hasOwn(itemSchemas, toolName);
  const confirmedPreview = crm || toolName === 'append_draft_order_note';
  const itemSchema = crm ? { type: 'object' as const } : itemSchemas[toolName];
  if (!itemSchema) throw new AiToolContractError('Unknown tool output schema');
  return {
    type: 'object',
    required: [
      'kind',
      'items',
      'summary',
      ...(paginatedTools.has(toolName) ? ['completeness'] : []),
    ],
    properties: {
      kind: {
        type: 'string',
        enum: ['products', 'clients', 'orders', 'inventory', 'product', 'help'],
      },
      items: {
        type: 'array',
        maxItems: paginatedTools.has(toolName)
          ? 100
          : 20,
        items: itemSchema,
      },
      summary: { type: 'string', maxLength: 2000 },
      ...(toolName === 'prepare_draft_order' || confirmedPreview ? {
        approval: {
          type: 'object',
          required: ['id', 'status', 'version', 'payloadHash', 'expiresAt'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            status: { type: 'string', enum: ['PENDING'] },
            version: { type: 'integer', minimum: 0 },
            payloadHash: { type: 'string', minLength: 64, maxLength: 64 },
            expiresAt: { type: 'string', maxLength: 40 },
            ...(confirmedPreview ? { preview: {
              type: 'object' as const,
              required: ['tool', 'items'],
              properties: {
                tool: { type: 'string' as const, enum: [toolName] },
                items: { type: 'array' as const, minItems: 1, maxItems: 10, items: { type: 'object' as const } },
              },
              additionalProperties: false,
            } } : {}),
          },
          additionalProperties: false,
        },
      } : {}),
      analysis: { type: 'object', additionalProperties: true },
      totalCount: { type: 'integer', minimum: 0 },
      entityType: { type: 'string', enum: ['Product', 'Client', 'Order'] },
      resultSetRole: { type: 'string', enum: ['SEARCH', 'DETAIL'] },
      completeness: {
        type: 'object',
        required: [
          'page',
          'pageSize',
          'returnedCount',
          'totalCount',
          'hasMore',
          'isComplete',
          'pagesVisited',
          'recordsLoaded',
          'status',
          'observedAt',
          'appliedFilters',
          'sort',
        ],
        properties: {
          page: { type: 'integer', minimum: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100 },
          nextCursor: { type: 'string', minLength: 1, maxLength: 1024, nullable: true },
          returnedCount: { type: 'integer', minimum: 0 },
          totalCount: { type: 'integer', minimum: 0 },
          hasMore: { type: 'boolean' },
          isComplete: { type: 'boolean' },
          pagesVisited: { type: 'integer', minimum: 1 },
          recordsLoaded: { type: 'integer', minimum: 0 },
          status: {
            type: 'string',
            enum: [
              'PAGE',
              'COMPLETE',
              'PAGE_LIMIT',
              'DATASET_CHANGED',
              'SOURCE_INCONSISTENT',
              'PAGE_ERROR',
            ],
          },
          observedAt: { type: 'string' },
          appliedFilters: { type: 'object' },
          sort: { type: 'object', nullable: true },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  };
}

export function assertToolOutput(
  value: unknown,
  toolName = 'search_products',
): asserts value is Record<string, unknown> {
  try {
    assertJsonSchema(value, outputSchemaFor(toolName), 'Tool output');
  } catch (error) {
    throw new AiToolContractError(
      error instanceof Error
        ? error.message
        : 'Tool output does not match its contract',
    );
  }
  const output = value as Record<string, unknown>;
  if (output.kind !== (expectedKinds[toolName] ?? (toolName.startsWith('crm_') ? 'help' : undefined)))
    throw new AiToolContractError(
      'Tool output kind does not match the handler',
    );
  const items = output.items as unknown[];
  const completeness = output.completeness as
    Record<string, unknown> | undefined;
  if (completeness) {
    if (completeness.returnedCount !== items.length)
      throw new AiToolContractError(
        'Tool output returnedCount does not match items',
      );
    if (completeness.totalCount !== output.totalCount)
      throw new AiToolContractError(
        'Tool output totalCount does not match completeness',
      );
    const isCursorPage = 'nextCursor' in completeness;
    const total = Number(completeness.totalCount);
    const loaded = Number(completeness.recordsLoaded);
    const isComplete = completeness.status === 'COMPLETE';
    const hasMore = isCursorPage ? completeness.nextCursor !== null : items.length < total;
    if (
      completeness.hasMore !== hasMore ||
      completeness.isComplete !== isComplete ||
      (isCursorPage
        ? loaded < items.length ||
          items.length > Number(completeness.pageSize) ||
          (hasMore && (completeness.status !== 'PAGE' || loaded >= total)) ||
          (isComplete && (hasMore || loaded !== total))
        : loaded !== items.length)
    )
      throw new AiToolContractError(
        'Tool output completeness flags are inconsistent',
      );
  }
}
