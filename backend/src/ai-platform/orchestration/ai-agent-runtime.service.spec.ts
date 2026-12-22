import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { AiAgentRuntimeService } from './ai-agent-runtime.service.js';
import { SyntheticAgentProvider } from '../providers/synthetic-agent.provider.js';
import type { AiAgentProviderResult } from '../providers/ai-agent-provider.interface.js';
import type { AiToolHandler } from '../tools/ai-tool.types.js';

const productId = 'c0a80101-0000-4000-8000-000000000001';
const referenceId = 'c0a80101-0000-4000-8000-000000000002';

function modelResult(args: {
  responseId: string;
  call?: { callId: string; name: string; input: Record<string, unknown> };
  answer?: string;
}): AiAgentProviderResult {
  const outputItems: AiAgentProviderResult['outputItems'] = args.call ? [{
    type: 'function_call', id: `fc_${args.call.callId}`, call_id: args.call.callId,
    name: args.call.name, arguments: JSON.stringify(args.call.input), status: 'completed',
  }] : [];
  return {
    responseId: args.responseId,
    outputItems,
    calls: args.call ? [{ callId: args.call.callId, name: args.call.name, arguments: JSON.stringify(args.call.input) }] : [],
    outputText: args.answer ?? '',
    usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
    status: 'completed',
  };
}

function handler(key: string, requiredPermissions: AiToolHandler['requiredPermissions']): AiToolHandler {
  const isLookup = key === 'get_product' || key === 'get_order';
  const referenceField = key === 'get_order' ? 'orderId' : 'productId';
  return {
    key,
    inputSchema: isLookup
      ? { type: 'object', properties: { [referenceField]: { type: 'string', format: 'uuid' } }, required: [referenceField], additionalProperties: false }
      : { type: 'object', properties: { search: { type: 'string' } }, required: ['search'], additionalProperties: false },
    requiredPermissions,
    validate: (input) => input as Record<string, unknown>,
    execute: async () => ({ kind: 'product', items: [], summary: '' }),
  };
}

describe('AiAgentRuntimeService', () => {
  it('fails closed when the provider violates the response contract', async () => {
    const invalidProvider = {
      name: 'synthetic-fixture',
      model: 'synthetic-fixture',
      respond: vi.fn().mockResolvedValue({
        responseId: '', outputItems: [], calls: [], outputText: '',
        usage: { inputTokens: Number.NaN, outputTokens: 0, totalTokens: 0 }, status: 'failed',
      }),
    };
    const service = new AiAgentRuntimeService(
      invalidProvider as never,
      { enabledHandlers: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE]) } as never,
      {} as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'synthetic request', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      {
        aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
        aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue({}) },
      } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    await expect(service.run({
      taskId: 'task-malformed', runId: 'run-malformed', conversationId: 'conversation-malformed',
      triggerMessageId: 'message-malformed', ownerUserId: 'owner-synthetic', attempt: 1,
    })).rejects.toThrow('AI_PROVIDER_INVALID_RESPONSE');
  });

  it('enforces the fixed tool-call ceiling across sequential provider continuations', async () => {
    const provider = new SyntheticAgentProvider();
    let responseCount = 0;
    provider.setResponder(() => {
      responseCount += 1;
      return modelResult({
        responseId: `step-response-${responseCount}`,
        call: { callId: `step-call-${responseCount}`, name: 'search_products', input: { search: 'synthetic' } },
      });
    });
    const searchHandler = handler('search_products', [PERMISSIONS.PRODUCTS_READ]);
    const definition = {
      id: 'search-products-id', version: 1, name: 'search_products', risk: 'READ',
      permissions: [{ permission: { code: PERMISSIONS.PRODUCTS_READ } }],
    };
    const registry = {
      enabledHandlers: vi.fn().mockResolvedValue([{ definition, handler: searchHandler }]),
      getEnabled: vi.fn().mockResolvedValue({ definition, handler: searchHandler }),
    };
    const executor = {
      execute: vi.fn().mockResolvedValue({
        output: { kind: 'products', entityType: 'Product', items: [{ id: productId, name: 'Synthetic item' }], summary: 'One verified item.' },
        executionId: 'execution-synthetic',
      }),
    };
    const service = new AiAgentRuntimeService(
      provider,
      registry as never,
      executor as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE, PERMISSIONS.PRODUCTS_READ]) } as never,
      { saveToolResult: vi.fn().mockResolvedValue({ items: [{ id: referenceId, entityId: productId, safeSnapshot: { name: 'Synthetic item' } }] }) } as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'Find synthetic products', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      {
        aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
        aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue({}) },
      } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    const result = await service.run({
      taskId: 'task-steps', runId: 'run-steps', conversationId: 'conversation-steps',
      triggerMessageId: 'message-steps', ownerUserId: 'owner-synthetic', attempt: 1,
    });

    expect(executor.execute).toHaveBeenCalledTimes(5);
    expect(responseCount).toBe(6);
    expect(result.text).toContain('безопасном лимите');
    expect(result.text).toContain('частичные данные');
  });

  it('returns malformed read arguments to the model for recovery without executing them', async () => {
    const provider = new SyntheticAgentProvider();
    const respond = vi.spyOn(provider, 'respond');
    provider.enqueue({
      responseId: 'malformed-args-response',
      outputItems: [],
      calls: [{ callId: 'malformed-args-call', name: 'search_products', arguments: '{' }],
      outputText: '',
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      status: 'completed',
    });
    provider.enqueue(modelResult({ responseId: 'recovery-final', answer: JSON.stringify({ presentation: 'text_only', status: 'clarification', text: 'Уточните название товара.' }) }));
    const searchHandler = handler('search_products', [PERMISSIONS.PRODUCTS_READ]);
    const definition = { id: 'search-products-id', version: 1, name: 'search_products', risk: 'READ', permissions: [{ permission: { code: PERMISSIONS.PRODUCTS_READ } }] };
    const executor = { execute: vi.fn() };
    const service = new AiAgentRuntimeService(
      provider,
      { enabledHandlers: vi.fn().mockResolvedValue([{ definition, handler: searchHandler }]), getEnabled: vi.fn().mockResolvedValue({ definition, handler: searchHandler }) } as never,
      executor as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE, PERMISSIONS.PRODUCTS_READ]) } as never,
      {} as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'Find a synthetic product', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      {
        aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
        aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue({}) },
      } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    await expect(service.run({
      taskId: 'task-invalid-args', runId: 'run-invalid-args', conversationId: 'conversation-invalid-args',
      triggerMessageId: 'message-invalid-args', ownerUserId: 'owner-synthetic', attempt: 1,
    })).resolves.toMatchObject({ text: 'Уточните название товара.' });
    expect(JSON.stringify(respond.mock.calls[1]?.[0].input)).toContain('parsing tool arguments');
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('aborts an overall agent run at the configured timeout and releases the pending provider call', async () => {
    const provider = new SyntheticAgentProvider();
    let providerAborted = false;
    provider.setResponder(({ signal }) => new Promise<AiAgentProviderResult>((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        providerAborted = true;
        reject(signal.reason);
      }, { once: true });
    }));
    const service = new AiAgentRuntimeService(
      provider,
      { enabledHandlers: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE]) } as never,
      {} as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'synthetic request', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      {
        aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
        aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue({}) },
      } as never,
      { get: (key: string, fallback: unknown) => key === 'aiPlatformV2.agentTimeoutMs' ? 1000 : fallback } as never,
    );

    await expect(service.run({
      taskId: 'task-timeout', runId: 'run-timeout', conversationId: 'conversation-timeout',
      triggerMessageId: 'message-timeout', ownerUserId: 'owner-synthetic', attempt: 1,
    })).rejects.toThrow('timed out');
    expect(providerAborted).toBe(true);
  });

  it('lets the model select sequential tools and resolves opaque refs only on the backend', async () => {
    class RecordingProvider extends SyntheticAgentProvider {
      readonly requests: Parameters<SyntheticAgentProvider['respond']>[0][] = [];
      override async respond(args: Parameters<SyntheticAgentProvider['respond']>[0]) {
        this.requests.push(args);
        return super.respond(args);
      }
    }
    const provider = new RecordingProvider();
    provider.enqueue(modelResult({ responseId: 'resp-1', call: { callId: 'call-1', name: 'search_products', input: { search: 'synthetic tea' } } }));
    provider.enqueue(modelResult({ responseId: 'resp-2', call: { callId: 'call-2', name: 'get_product', input: { productRef: referenceId } } }));
    provider.enqueue(modelResult({ responseId: 'resp-3', answer: JSON.stringify({ presentation: 'latest_result', status: 'answer', text: 'Найден Synthetic Tea.' }) }));

    const searchHandler = handler('search_products', [PERMISSIONS.PRODUCTS_READ]);
    const getHandler = handler('get_product', [PERMISSIONS.PRODUCTS_READ]);
    const definition = (name: string) => ({
      id: `${name}-id`, version: 1, name, risk: 'READ',
      permissions: [{ permission: { code: PERMISSIONS.PRODUCTS_READ } }],
    });
    const registry = {
      enabledHandlers: vi.fn().mockResolvedValue([
        { definition: definition('search_products'), handler: searchHandler },
        { definition: definition('get_product'), handler: getHandler },
      ]),
      getEnabled: vi.fn(async (name: string) => ({ definition: definition(name), handler: name === 'search_products' ? searchHandler : getHandler })),
    };
    const outputs = [
      { kind: 'products' as const, entityType: 'Product' as const, items: [{ id: productId, name: 'Synthetic Tea', sku: 'SYN-1' }], summary: 'Found one product.' },
      { kind: 'product' as const, entityType: 'Product' as const, items: [{ id: productId, name: 'Synthetic Tea', sku: 'SYN-1' }], summary: 'Product details.' },
    ];
    const executor = { execute: vi.fn().mockImplementation(async () => ({ output: outputs.shift()!, executionId: 'exec-1' })) };
    const context = {
      resolveAgentReference: vi.fn().mockResolvedValue(productId),
      saveToolResult: vi.fn().mockResolvedValue({ items: [{ id: referenceId, entityId: productId, safeSnapshot: { name: 'Synthetic Tea' } }] }),
    };
    const authorization = { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE, PERMISSIONS.PRODUCTS_READ]) };
    const contextBuilder = { build: vi.fn().mockResolvedValue({ currentText: 'Find Synthetic Tea', messages: [], memory: [] }) };
    const events = { append: vi.fn().mockResolvedValue(undefined) };
    // Offline synthetic runs never use external provider egress approval.
    const availability = {
      externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false),
      assertPrivateBetaUser: vi.fn(),
    };
    const prisma = {
      aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) },
      aiV2Run: { update: vi.fn().mockResolvedValue({}), findUnique: vi.fn().mockResolvedValue({ usage: null }) },
    };
    const config = { get: (_key: string, fallback: unknown) => fallback };
    const service = new AiAgentRuntimeService(provider, registry as never, executor as never, authorization as never, context as never, contextBuilder as never, events as never, availability as never, prisma as never, config as never);

    const result = await service.run({ taskId: 'task-1', runId: 'run-1', conversationId: 'conversation-1', triggerMessageId: 'message-1', ownerUserId: 'owner-1', attempt: 1 });

    expect(result.text).toBe('Найден Synthetic Tea.');
    expect(executor.execute.mock.calls.map(([call]) => [call.name, call.input])).toEqual([
      ['search_products', { search: 'synthetic tea' }],
      ['get_product', { productId }],
    ]);
    expect(context.resolveAgentReference).toHaveBeenCalledWith({ ownerUserId: 'owner-1', conversationId: 'conversation-1', entityType: 'Product', reference: referenceId });
    expect(provider.requests).toHaveLength(3);
    expect(provider.requests[0]?.tools.map((tool) => tool.name)).toEqual(['search_products']);
    expect(provider.requests[1]?.tools.map((tool) => tool.name)).toEqual(['search_products', 'get_product']);
    const lookupSchema = provider.requests[1]?.tools.find((tool) => tool.name === 'get_product')?.parameters;
    expect(lookupSchema).toMatchObject({ required: ['productRef'] });
    expect(JSON.stringify(lookupSchema)).not.toContain('productId');
    expect(JSON.stringify(provider.requests[1]?.input)).toContain('function_call_output');
    expect(prisma.aiV2Run.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'run-1' }, data: expect.objectContaining({ modelAlias: 'synthetic-fixture' }) }));
  });

  it('does not expose draft preparation or execute a model-invented unavailable tool', async () => {
    const provider = new SyntheticAgentProvider();
    provider.enqueue(modelResult({ responseId: 'resp-write', call: { callId: 'write-call', name: 'prepare_draft_order', input: { clientId: productId, items: [] } } }));
    const writeHandler = handler('prepare_draft_order', [PERMISSIONS.ORDERS_CREATE]);
    const registry = { enabledHandlers: vi.fn().mockResolvedValue([{ definition: { id: 'write-tool', version: 1, name: 'prepare_draft_order', risk: 'WRITE', permissions: [] }, handler: writeHandler }]) };
    const executor = { execute: vi.fn() };
    const service = new AiAgentRuntimeService(
      provider,
      registry as never,
      executor as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE]) } as never,
      {} as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'Create a draft order', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { gateBEnabled: vi.fn().mockReturnValue(false), externalProviderPayloadsAllowed: vi.fn().mockReturnValue(true), assertPrivateBetaUser: vi.fn() } as never,
      { aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) }, aiV2Run: { update: vi.fn().mockResolvedValue({}), findUnique: vi.fn().mockResolvedValue({ usage: null }) } } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    await expect(service.run({ taskId: 'task-1', runId: 'run-1', conversationId: 'conversation-1', triggerMessageId: 'message-1', ownerUserId: 'owner-1', attempt: 1 })).rejects.toThrow('not available');
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('exposes only opaque conversation references for draft-order entities', async () => {
    class RecordingProvider extends SyntheticAgentProvider {
      readonly requests: Parameters<SyntheticAgentProvider['respond']>[0][] = [];
      override async respond(args: Parameters<SyntheticAgentProvider['respond']>[0]) {
        this.requests.push(args);
        return super.respond(args);
      }
    }
    const provider = new RecordingProvider();
    provider.enqueue(modelResult({ responseId: 'draft-invalid-ref', call: {
      callId: 'draft-reference-call', name: 'prepare_draft_order', input: { clientRef: 'expired', items: [{ productRef: 'fixture', quantity: 1 }] },
    } }));
    provider.enqueue(modelResult({ responseId: 'draft-schema-answer', answer: JSON.stringify({ presentation: 'latest_result', status: 'answer', text: 'Ready.' }) }));
    const writeHandler: AiToolHandler = {
      key: 'prepare_draft_order',
      executionMode: 'APPROVAL_PROPOSAL',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['clientId', 'items'],
        properties: {
          clientId: { type: 'string', format: 'uuid' },
          items: {
            type: 'array', minItems: 1,
            items: {
              type: 'object', additionalProperties: false, required: ['productId', 'quantity'],
              properties: { productId: { type: 'string', format: 'uuid' }, quantity: { type: 'integer', minimum: 1 } },
            },
          },
        },
      },
      requiredPermissions: [PERMISSIONS.ORDERS_CREATE, PERMISSIONS.CLIENTS_READ, PERMISSIONS.PRODUCTS_READ],
      validate: (input) => input as Record<string, unknown>,
      execute: async () => ({ kind: 'orders', items: [], summary: '' }),
    };
    const definition = { id: 'draft-tool', version: 1, name: 'prepare_draft_order', risk: 'WRITE', permissions: [] };
    const registry = { enabledHandlers: vi.fn().mockResolvedValue([{ definition, handler: writeHandler }]), getEnabled: vi.fn().mockResolvedValue({ definition, handler: writeHandler }) };
    const execute = vi.fn();
    const service = new AiAgentRuntimeService(
      provider,
      registry as never,
      { execute } as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE, PERMISSIONS.ORDERS_CREATE, PERMISSIONS.CLIENTS_READ, PERMISSIONS.PRODUCTS_READ]) } as never,
      { resolveAgentReference: vi.fn().mockResolvedValue(null) } as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'Prepare a draft', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { gateBEnabled: vi.fn().mockReturnValue(true), externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      { aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) }, aiV2Run: { findUnique: vi.fn().mockResolvedValue({ usage: null }), update: vi.fn().mockResolvedValue({}) } } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    await service.run({ taskId: 'task-draft-schema', runId: 'run-draft-schema', conversationId: 'conversation-draft-schema', triggerMessageId: 'message-draft-schema', ownerUserId: 'owner-synthetic', attempt: 1 });
    expect(JSON.stringify(provider.requests[1]?.input)).toContain('INVALID_ENTITY_REFERENCE');
    expect(execute).not.toHaveBeenCalled();
    const parameters = provider.requests[0]?.tools.find((tool) => tool.name === 'prepare_draft_order')?.parameters;
    expect(parameters).toMatchObject({ required: expect.arrayContaining(['clientRef', 'items']) });
    expect(JSON.stringify(parameters)).toContain('productRef');
    expect(JSON.stringify(parameters)).not.toContain('clientId');
    expect(JSON.stringify(parameters)).not.toContain('productId');
  });

  it('offers exact order lookup immediately and validates opaque references when supplied', async () => {
    class RecordingProvider extends SyntheticAgentProvider {
      readonly requests: Parameters<SyntheticAgentProvider['respond']>[0][] = [];
      override async respond(args: Parameters<SyntheticAgentProvider['respond']>[0]) {
        this.requests.push(args);
        return super.respond(args);
      }
    }
    const provider = new RecordingProvider();
    provider.enqueue(modelResult({ responseId: 'order-search', call: { callId: 'search-order', name: 'search_orders', input: { search: 'SYN-ORD-001' } } }));
    provider.enqueue(modelResult({ responseId: 'order-read', call: { callId: 'read-order', name: 'get_order', input: { orderRef: referenceId } } }));
    provider.enqueue(modelResult({ responseId: 'order-answer', answer: JSON.stringify({ presentation: 'latest_result', status: 'answer', text: 'Synthetic order found.' }) }));
    const searchHandler = handler('search_orders', [PERMISSIONS.ORDERS_READ]);
    const getHandler = handler('get_order', [PERMISSIONS.ORDERS_READ]);
    const definition = (name: string) => ({ id: `${name}-id`, version: 1, name, risk: 'READ', permissions: [{ permission: { code: PERMISSIONS.ORDERS_READ } }] });
    const registry = {
      enabledHandlers: vi.fn().mockResolvedValue([
        { definition: definition('search_orders'), handler: searchHandler },
        { definition: definition('get_order'), handler: getHandler },
      ]),
      getEnabled: vi.fn(async (name: string) => ({ definition: definition(name), handler: name === 'search_orders' ? searchHandler : getHandler })),
    };
    const outputs = [
      { kind: 'orders' as const, entityType: 'Order' as const, items: [{ id: productId, orderNumber: 'SYN-ORD-001', status: 'COMPLETED', createdAt: '2026-12-13T10:03:35.009Z' }], summary: 'Found synthetic order.' },
      { kind: 'order' as const, entityType: 'Order' as const, items: [{ id: productId, orderNumber: 'SYN-ORD-001', status: 'COMPLETED' }], summary: 'Synthetic order details.' },
    ];
    const executor = { execute: vi.fn().mockImplementation(async () => ({ output: outputs.shift()!, executionId: 'order-exec' })) };
    const context = {
      resolveAgentReference: vi.fn().mockResolvedValue(productId),
      saveToolResult: vi.fn().mockResolvedValue({ items: [{ id: referenceId, entityId: productId, safeSnapshot: { orderNumber: 'SYN-ORD-001' } }] }),
    };
    const service = new AiAgentRuntimeService(
      provider,
      registry as never,
      executor as never,
      { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE, PERMISSIONS.ORDERS_READ]) } as never,
      context as never,
      { build: vi.fn().mockResolvedValue({ currentText: 'Find synthetic order SYN-ORD-001', messages: [], memory: [] }) } as never,
      { append: vi.fn().mockResolvedValue(undefined) } as never,
      { externalProviderPayloadsAllowed: vi.fn().mockReturnValue(false), assertPrivateBetaUser: vi.fn() } as never,
      { aiV2Task: { findUnique: vi.fn().mockResolvedValue({ cancelRequestedAt: null }) }, aiV2Run: { update: vi.fn().mockResolvedValue({}), findUnique: vi.fn().mockResolvedValue({ usage: null }) } } as never,
      { get: (_key: string, fallback: unknown) => fallback } as never,
    );

    await service.run({ taskId: 'task-order', runId: 'run-order', conversationId: 'conversation-order', triggerMessageId: 'message-order', ownerUserId: 'owner-order', attempt: 1 });

    expect(provider.requests[0]?.tools.map((tool) => tool.name)).toEqual(['search_orders', 'get_order']);
    expect(provider.requests[1]?.tools.map((tool) => tool.name)).toEqual(['search_orders', 'get_order']);
    expect(JSON.stringify(provider.requests[1]?.input)).toContain('2026-12-13T10:03:35.009Z');
    expect(provider.requests[0]?.instructions).toContain('Request time:');
    expect(executor.execute.mock.calls.map(([call]) => call.name)).toEqual(['search_orders', 'get_order']);
    expect(context.resolveAgentReference).toHaveBeenCalledWith({ ownerUserId: 'owner-order', conversationId: 'conversation-order', entityType: 'Order', reference: referenceId });
  });
});

it.each([
  { status: 'answer', text: 'result' },
  { status: 'answer', text: 'result', presentation: 'unknown' },
  { status: 'answer', text: 'result', presentation: 'text_only', unexpected: true },
])('rejects a response outside the provider decision schema', decision => {
  const parse = AiAgentRuntimeService.prototype['parseDecision'];
  expect(() => parse(JSON.stringify(decision))).toThrow('AI_PROVIDER_INVALID_STRUCTURED_RESPONSE');
});

it('includes null in optional tool enum values under strict provider schemas', () => {
  const format = (AiAgentRuntimeService.prototype as unknown as {
    modelSchema(name: string, schema: unknown, grants: Set<string>): unknown;
  }).modelSchema;
  expect(format('get_client_orders', {
    type: 'object',
    properties: { status: { type: 'string', enum: ['DRAFT', 'COMPLETED'] } },
    required: [],
  }, new Set())).toMatchObject({
    required: ['status'],
    properties: { status: { type: ['string', 'null'], enum: ['DRAFT', 'COMPLETED', null] } },
  });
});

it('runs distinct model-selected reads concurrently and publishes in model order', async () => {
  const provider = new SyntheticAgentProvider();
  const first = modelResult({ responseId: 'batch', call: { callId: 'products', name: 'search_products', input: { search: 'demo' } } });
  const second = modelResult({ responseId: 'unused', call: { callId: 'clients', name: 'search_clients', input: { search: 'demo' } } });
  provider.enqueue({ ...first, calls: [...first.calls, ...second.calls], outputItems: [...first.outputItems, ...second.outputItems] });
  provider.enqueue(modelResult({ responseId: 'done', answer: JSON.stringify({ presentation: 'latest_result', status: 'answer', text: 'Verified.' }) }));
  const respond = vi.spyOn(provider, 'respond');
  const tools = ['search_products', 'search_clients'].map((name) => ({
    definition: { name, risk: 'READ', permissions: [] },
    handler: handler(name, [PERMISSIONS.AI_USE]),
  }));
  const started: string[] = [];
  let release!: () => void;
  const bothStarted = new Promise<void>((resolve) => { release = resolve; });
  const execute = vi.fn(async ({ name }: { name: string }) => {
    started.push(name);
    if (started.length === 2) release();
    await bothStarted;
    return { executionId: name, output: { kind: name === 'search_products' ? 'products' : 'clients', items: [] } };
  });
  const service = new AiAgentRuntimeService(
    provider,
    { enabledHandlers: vi.fn().mockResolvedValue(tools), getEnabled: vi.fn(async (name: string) => tools.find((tool) => tool.definition.name === name)) } as never,
    { execute } as never,
    { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.AI_USE]) } as never,
    { saveToolResult: vi.fn().mockResolvedValue(null) } as never,
    { build: vi.fn().mockResolvedValue({ currentText: 'Compare independent sources', messages: [], memory: [] }) } as never,
    { append: vi.fn() } as never,
    { assertPrivateBetaUser: vi.fn() } as never,
    { aiV2Task: { findUnique: vi.fn().mockResolvedValue(null) }, aiV2Run: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() } } as never,
    { get: (_key: string, fallback: unknown) => fallback } as never,
  );
  const run = service.run({ taskId: 't', runId: 'r', conversationId: 'c', triggerMessageId: 'm', ownerUserId: 'u', attempt: 1 });
  await expect(run).resolves.toMatchObject({ text: 'Verified.' });
  expect(started).toEqual(['search_products', 'search_clients']);
  expect(execute.mock.calls.map(([call]) => (call as { sequence?: number }).sequence)).toEqual([1, 2]);
  expect(respond.mock.calls[1]?.[0].input.filter((item) => item.type === 'function_call_output').map((item) => item.call_id)).toEqual(['products', 'clients']);
});
