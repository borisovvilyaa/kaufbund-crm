import { describe, expect, it, vi } from 'vitest';
import { AiIntentRouterService } from '../orchestration/ai-intent-router.service.js';
import { AI_V2_RELIABILITY_FIXTURES } from './ai-v2-reliability.fixtures.js';

describe('synthetic AI V2 reliability evaluation fixtures', () => {
  for (const fixture of AI_V2_RELIABILITY_FIXTURES.filter(
    ({ id }) => id !== 'incomplete-pagination',
  )) {
    it(`${fixture.id}: ${fixture.scenario}`, async () => {
      const context = {
        resolveOrdinal: vi.fn(async () =>
          fixture.id === 'ambiguous-ordinal'
            ? { ambiguous: true as const, entityTypes: ['Client', 'Product'] }
            : {
                entityType: 'Product',
                entityId:
                  fixture.syntheticEntityIds[
                    fixture.id === 'multi-step-client-product-inventory' ? 2 : 1
                  ]!,
                snapshot: {},
                resultSetId: 'synthetic-result-set',
                resultSetItemId: 'synthetic-item',
              },
        ),
        resolveUniqueResultEntity: vi.fn().mockResolvedValue(
          fixture.id === 'this-client'
            ? {
                entityType: 'Client',
                entityId: fixture.syntheticEntityIds[0],
                snapshot: {},
                resultSetId: 'synthetic-client-set',
                resultSetItemId: 'synthetic-client-item',
              }
            : fixture.id === 'ambiguous-client-history-reference'
              ? { ambiguous: true as const, entityTypes: ['Client'] }
            : null,
        ),
        getSelectedReference: vi.fn().mockResolvedValue(null),
        latestResultSet: vi.fn(),
        resolveResultItem: vi.fn(),
        resolveCheapest: vi.fn(),
      };
      const router = new AiIntentRouterService(context as never);
      const intent = await router.route({
        ownerUserId: 'synthetic-user',
        conversationId: 'synthetic-conversation',
        text: fixture.input,
      });

      if (!fixture.expectedTool) {
        expect(intent).toMatchObject({ type: 'ANSWER' });
        if (intent.type === 'ANSWER') {
          const expected = fixture.expectedAnswerContains ?? 'different record types';
          expect(intent.text.toLowerCase()).toContain(expected.toLowerCase());
        }
        return;
      }

      expect(intent).toMatchObject({
        type: 'TOOL',
        name: fixture.expectedTool,
        ...(fixture.expectedInput ? { input: fixture.expectedInput } : {}),
        ...(fixture.expectedFollowUp
          ? { followUp: fixture.expectedFollowUp }
          : {}),
      });
      if (fixture.id === 'second-product')
        expect(context.resolveOrdinal).toHaveBeenCalledWith(
          expect.objectContaining({ entityType: 'Product' }),
        );
      if (fixture.id === 'this-client')
        expect(context.resolveUniqueResultEntity).toHaveBeenCalledWith(
          expect.objectContaining({ entityType: 'Client' }),
        );
    });
  }

  it('runs the multi-turn client, product and inventory selection sequence', async () => {
    const context = {
      resolveOrdinal: vi.fn().mockResolvedValue({
        entityType: 'Product',
        entityId: '10000000-0000-4000-8000-000000000002',
        snapshot: {},
        resultSetId: 'synthetic-products',
        resultSetItemId: 'synthetic-product-2',
      }),
      getSelectedReference: vi.fn().mockResolvedValue(null),
      resolveUniqueResultEntity: vi.fn(
        async ({ entityType }: { entityType: string }) =>
          entityType === 'Client'
            ? {
                entityType: 'Client',
                entityId: '20000000-0000-4000-8000-000000000001',
                snapshot: {},
                resultSetId: 'synthetic-client-set',
                resultSetItemId: 'synthetic-client-item',
              }
            : null,
      ),
      latestResultSet: vi.fn(),
      resolveResultItem: vi.fn(),
      resolveCheapest: vi.fn(),
    };
    const turns = [
      'Найди клиента MKS',
      'Найди товары Black Burn',
      'Покажи остаток второго товара из списка',
      'Найди товары WOOKAH',
      'Покажи подробно третий товар из списка',
      'Покажи остаток второго товара из списка',
      'Какие заказы сделал MKS?',
      'Покажи подробности этого клиента',
      'Покажи заказы этого клиента',
      'Какие позиции обычно заказывает MKS?',
      'Сравни последние завершённые заказы клиента MKS',
      'Покажи 10 товаров с наименьшим остатком на складе',
    ];
    const results = [];
    for (const text of turns)
      results.push(
        await new AiIntentRouterService(context as never).route({
          ownerUserId: 'synthetic-user',
          conversationId: 'synthetic-conversation',
          text,
        }),
      );

    expect(results).toHaveLength(12);
    expect(
      results.map((result) =>
        result.type === 'TOOL' ? result.name : 'ANSWER',
      ),
    ).toEqual([
      'search_clients',
      'search_products',
      'get_inventory',
      'search_products',
      'get_product',
      'get_inventory',
      'search_clients',
      'get_client',
      'get_client_orders',
      'search_clients',
      'search_clients',
      'search_products',
    ]);
    expect(results[2]).toMatchObject({
      type: 'TOOL',
      input: { productId: '10000000-0000-4000-8000-000000000002' },
    });
  });

  it('records a truthful synthetic pagination fixture without requiring a database', () => {
    const fixture = AI_V2_RELIABILITY_FIXTURES.find(
      ({ id }) => id === 'incomplete-pagination',
    )!;
    expect(fixture.syntheticEntityIds).toHaveLength(1);
    expect(fixture.expectedBusinessFacts).toContain(
      'One synthetic row returned; 45 total database matches.',
    );
  });
});
