import { describe, expect, it, vi } from 'vitest';
import { AiIntentRouterService } from './ai-intent-router.service.js';

describe('AiIntentRouterService', () => {
  it('asks for the approved price context before ranking by price', async () => {
    const context = {
      resolveCheapest: vi.fn(),
      resolveOrdinal: vi.fn(),
      latestResultSet: vi.fn(),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Show the five most expensive products in stock',
    });
    expect(result).toEqual({
      type: 'ANSWER',
      text: 'Which price context should I use: business or retail?',
    });
    expect(context.resolveCheapest).not.toHaveBeenCalled();
  });

  it('continues the original inventory ranking after a business price clarification', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'business',
      pendingUserText:
        'Покажи 10 товаров с наибольшим остатком. Для каждого укажи название, артикул, цену и количество в наличии. Отсортируй по убыванию остатка.',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_products',
      input: {
        search: '',
        clientType: 'BUSINESS',
        sortBy: 'stockQuantity',
        sortOrder: 'desc',
        limit: 10,
      },
    });
  });

  it('continues an ambiguous client request after the user chooses the second saved client', async () => {
    const context = {
      resolveOrdinal: vi.fn().mockResolvedValue({
        entityType: 'Client',
        entityId: '20000000-0000-4000-8000-000000000002',
        snapshot: { companyName: 'Synthetic Company B' },
        resultSetId: 'synthetic-clients',
        resultSetItemId: 'synthetic-client-b',
      }),
    };
    const router = new AiIntentRouterService(context as never);

    const result = await router.route({
      ownerUserId: 'synthetic-user',
      conversationId: 'synthetic-conversation',
      text: 'второй',
      pendingUserText: 'Покажи заказы клиента Synthetic Company',
      pendingClientClarification: true,
    });

    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'Synthetic Company B' },
      followUp: 'CLIENT_ORDERS',
    });
    expect(context.resolveOrdinal).toHaveBeenCalledWith({
      ownerUserId: 'synthetic-user',
      conversationId: 'synthetic-conversation',
      text: 'второй',
      entityType: 'Client',
    });
  });

  it('does not guess when a short client choice cannot be resolved from persisted results', async () => {
    const router = new AiIntentRouterService({
      resolveOrdinal: vi.fn().mockResolvedValue(null),
    } as never);

    await expect(router.route({
      ownerUserId: 'synthetic-user',
      conversationId: 'synthetic-conversation',
      text: 'второй',
      pendingUserText: 'Покажи заказы клиента Synthetic Company',
      pendingClientClarification: true,
    })).resolves.toMatchObject({ type: 'ANSWER' });
  });

  it('selects the business price and stable descending top five for wholesale rankings', async () => {
    const context = {
      resolveCheapest: vi.fn(),
      resolveOrdinal: vi.fn(),
      latestResultSet: vi.fn(),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Show five most expensive wholesale products in stock',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_products',
      input: {
        clientType: 'BUSINESS',
        inStock: true,
        sortBy: 'businessPrice',
        sortOrder: 'desc',
        limit: 5,
      },
    });
  });

  it('requires a client before preparing a draft-order proposal', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Create a draft order for this client',
    });
    expect(result.type).toBe('ANSWER');
    expect(result.type === 'ANSWER' && result.text).toContain(
      'укажите клиента',
    );
  });

  it('resolves a draft-order history request to an exact business client search', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Создай заказ на базе того, что обычно заказывает mks и дай мне список',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'mks' },
      followUp: 'DRAFT_FROM_HISTORY',
      followUpInput: { completeHistory: true },
    });
  });

  it('routes highest-stock product queries to inventory sorting with the requested limit', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Найди 10 товаров с наибольшим остатком на складе и покажи количество',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_products',
      input: { sortBy: 'stockQuantity', sortOrder: 'desc', limit: 10 },
    });
  });

  it('uses a bounded full inventory retrieval only for an explicit full warehouse summary', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи полную сводку по складу',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'get_inventory',
      input: { completeResults: true },
    });
  });

  it('routes lowest-stock rankings without applying a made-up threshold', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи 10 товаров с наименьшим остатком на складе',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_products',
      input: { sortBy: 'stockQuantity', sortOrder: 'asc', limit: 10 },
    });
  });

  it('resolves a client before following a request for accessible order history', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Найди клиента с названием MKS и покажи основную информацию и историю заказов',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'MKS' },
      followUp: 'CLIENT_ORDERS',
    });
  });

  it('uses the saved client reference for a follow-up order-history request', async () => {
    const clientReference = {
      entityType: 'Client',
      entityId: 'client-from-saved-context',
      snapshot: {},
      resultSetId: 'owned-client-result-set',
      resultSetItemId: 'owned-client-result-item',
    };
    const context = {
      getSelectedReference: vi.fn().mockResolvedValue(clientReference),
      resolveUniqueResultEntity: vi.fn(),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи заказы этого клиента',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'get_client_orders',
      input: { clientId: 'client-from-saved-context' },
    });
    expect(context.getSelectedReference).toHaveBeenCalledWith(
      'u',
      'c',
      'Client',
    );
  });

  it('asks which client when a follow-up order request matches multiple clients', async () => {
    const context = {
      getSelectedReference: vi.fn().mockResolvedValue(null),
      resolveUniqueResultEntity: vi.fn().mockResolvedValue({ ambiguous: true }),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи заказы этого клиента',
    });
    expect(result.type).toBe('ANSWER');
    expect(result.type === 'ANSWER' && result.text).toContain(
      'multiple clients',
    );
  });

  it('uses an unambiguous product reference for a pronoun inventory follow-up', async () => {
    const productReference = {
      entityId: 'product-from-context',
      snapshot: {},
    };
    const context = {
      getSelectedReference: vi.fn(
        async (_userId: string, _conversationId: string, type: string) =>
          type === 'Product' ? productReference : null,
      ),
      resolveUniqueResultEntity: vi.fn().mockResolvedValue(null),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'А теперь его остатки',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'get_inventory',
      input: { productId: 'product-from-context' },
    });
  });

  it('asks for clarification when a pronoun inventory follow-up has multiple client matches', async () => {
    const context = {
      getSelectedReference: vi.fn().mockResolvedValue(null),
      resolveUniqueResultEntity: vi.fn(
        async ({ entityType }: { entityType: string }) =>
          entityType === 'Client' ? { ambiguous: true as const } : null,
      ),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'А теперь его остатки',
    });
    expect(result.type).toBe('ANSWER');
    expect(result.type === 'ANSWER' && result.text).toContain('Уточните');
  });

  it('does not interpret a client reference as product inventory', async () => {
    const clientReference = { entityId: 'client-from-context', snapshot: {} };
    const context = {
      getSelectedReference: vi.fn(
        async (_userId: string, _conversationId: string, type: string) =>
          type === 'Client' ? clientReference : null,
      ),
      resolveUniqueResultEntity: vi.fn().mockResolvedValue(null),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'А теперь его остатки',
    });
    expect(result.type).toBe('ANSWER');
    expect(result.type === 'ANSWER' && result.text).toContain('Укажите товар');
  });

  it('marks completed-only client purchase analysis for a server-side status filter', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Проанализируй только завершённые заказы клиента MKS Global Trade INC. Какие товары он действительно покупал?',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'MKS Global Trade INC' },
      followUp: 'CLIENT_COMPLETED_ORDERS',
      followUpInput: { completeHistory: true },
    });
  });

  it('passes explicit ISO date ranges to bounded completed-purchase analysis', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Проанализируй завершённые заказы клиента MKS с 2026-01-01 по 2026-03-31',
    });
    expect(result).toMatchObject({
      followUp: 'CLIENT_COMPLETED_ORDERS',
      followUpInput: {
        completeHistory: true,
        dateFrom: '2026-01-01T00:00:00.000Z',
        dateTo: '2026-03-31T23:59:59.999Z',
      },
    });
  });

  it('routes client order comparison to completed orders for that named client', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Сравни последние завершённые заказы клиента MKS',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'MKS' },
      followUp: 'COMPARE_CLIENT_ORDERS',
    });
  });

  it('resolves a company named in a direct question about its orders', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Какие заказы сделал MKS?',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'MKS' },
      followUp: 'CLIENT_ORDERS',
    });
  });

  it('routes usual client product questions to completed purchase analysis', async () => {
    const router = new AiIntentRouterService({} as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Какие позиции обычно заказывает mks?',
    });
    expect(result).toEqual({
      type: 'TOOL',
      name: 'search_clients',
      input: { search: 'mks' },
      followUp: 'CLIENT_COMPLETED_ORDERS',
      followUpInput: { completeHistory: true },
    });
  });

  it('resolves third-item follow-ups against the saved result list', async () => {
    const context = {
      resolveCheapest: vi.fn(),
      resolveOrdinal: vi.fn().mockResolvedValue({
        entityType: 'Product',
        entityId: 'product-3',
        snapshot: { priceType: 'RETAIL' },
      }),
      latestResultSet: vi.fn(),
    };
    const router = new AiIntentRouterService(context as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи подробную информацию о третьем товаре из этого списка',
    });
    expect(context.resolveOrdinal).toHaveBeenCalledWith({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи подробную информацию о третьем товаре из этого списка',
      entityType: 'Product',
    });
    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'get_product',
      input: { productId: 'product-3', clientType: 'RETAIL' },
    });
  });

  it('asks which entity type an ordinal refers to when multiple result types are active', async () => {
    const router = new AiIntentRouterService({
      resolveOrdinal: vi.fn().mockResolvedValue({
        ambiguous: true,
        entityTypes: ['Client', 'Product'],
      }),
    } as never);
    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Show the second one',
    });
    expect(result).toMatchObject({
      type: 'ANSWER',
      text: expect.stringContaining('different record types'),
    });
  });

  it('routes comparisons to the first two products in the saved list', async () => {
    const context = {
      latestResultSet: vi.fn().mockResolvedValue({
        id: 'set-1',
        entityType: 'Product',
      }),
      resolveResultItem: vi
        .fn()
        .mockResolvedValueOnce({
          entityId: 'product-1',
          snapshot: { priceType: 'BUSINESS' },
        })
        .mockResolvedValueOnce({
          entityId: 'product-2',
          snapshot: { priceType: 'BUSINESS' },
        }),
    };
    const router = new AiIntentRouterService(context as never);

    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Сравни первый и второй товары из списка по цене и остатку',
    });

    expect(result).toMatchObject({
      type: 'TOOL',
      name: 'get_product',
      input: { productId: 'product-1', clientType: 'BUSINESS' },
      followUp: 'COMPARE_PRODUCTS',
      followUpInput: { productId: 'product-2', clientType: 'BUSINESS' },
    });
    expect(context.resolveResultItem).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ resultSetId: 'set-1', position: 0 }),
    );
    expect(context.resolveResultItem).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ resultSetId: 'set-1', position: 1 }),
    );
  });

  it('opens the selected order when asked for its line items', async () => {
    const context = {
      getSelectedReference: vi.fn().mockResolvedValue({
        entityId: 'order-uuid',
      }),
    };
    const router = new AiIntentRouterService(context as never);

    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Какие товары входят в этот заказ? Покажи название, артикул, количество и цену каждой позиции.',
    });

    expect(result).toEqual({
      type: 'TOOL',
      name: 'get_order',
      input: { orderId: 'order-uuid' },
    });
    expect(context.getSelectedReference).toHaveBeenCalledWith(
      'u',
      'c',
      'Order',
    );
  });

  it('uses the selected client for a referential details request', async () => {
    const context = {
      getSelectedReference: vi.fn().mockResolvedValue({
        entityId: 'client-uuid',
      }),
    };
    const router = new AiIntentRouterService(context as never);

    const result = await router.route({
      ownerUserId: 'u',
      conversationId: 'c',
      text: 'Покажи подробности этого клиента и контактные данные, которые мне доступны.',
    });

    expect(result).toEqual({
      type: 'TOOL',
      name: 'get_client',
      input: { clientId: 'client-uuid' },
    });
    expect(context.getSelectedReference).toHaveBeenCalledWith(
      'u',
      'c',
      'Client',
    );
  });
});
