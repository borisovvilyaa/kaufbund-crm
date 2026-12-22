import { describe, expect, it, vi } from 'vitest';
import { AiContextService } from './ai-context.service.js';

describe('AiContextService result references', () => {
  it('does not expose another user’s conversation result set', async () => {
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      aiV2ResultSet: { findFirst: vi.fn() },
      aiV2ResultSetItem: { findFirst: vi.fn() },
    };
    const service = new AiContextService(prisma as never);

    await expect(
      service.resolveUniqueResultEntity({
        ownerUserId: 'different-user',
        conversationId: 'foreign-conversation',
        entityType: 'Client',
      }),
    ).resolves.toBeNull();
    expect(prisma.aiV2ConversationContext.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversationId: 'foreign-conversation',
          conversation: {
            ownerUserId: 'different-user',
            deletedAt: null,
          },
        },
      }),
    );
    expect(prisma.aiV2ResultSet.findFirst).not.toHaveBeenCalled();
  });

  it('does not replace a search result list with a detail lookup', async () => {
    const resultSet = { id: 'detail-set' };
    const prisma = {
      aiV2Conversation: { findFirst: vi.fn().mockResolvedValue({ id: 'c1' }) },
      aiV2ResultSet: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(resultSet),
      },
      aiV2ConversationContext: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
    };
    const service = new AiContextService(prisma as never);

    await service.saveToolResult({
      ownerUserId: 'u1',
      conversationId: 'c1',
      runId: 'r2',
      sourceExecutionId: 'exec-detail',
      output: {
        kind: 'product',
        entityType: 'Product',
        resultSetRole: 'DETAIL',
        items: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Item' }],
        summary: 'Product details',
      },
    });

    expect(prisma.aiV2ConversationContext.findUnique).not.toHaveBeenCalled();
    expect(prisma.aiV2ConversationContext.upsert).not.toHaveBeenCalled();
  });

  it('clears only the selected reference matching a newly active search entity type', async () => {
    const prisma = {
      aiV2Conversation: { findFirst: vi.fn().mockResolvedValue({ id: 'c1' }) },
      aiV2ResultSet: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'new-products', entityType: 'Product' }),
      },
      aiV2ConversationContext: {
        findUnique: vi.fn().mockResolvedValue({
          activeResultSetIds: ['old-products', 'old-clients'],
          activeEntityReferenceIds: ['product-ref', 'client-ref'],
        }),
        upsert: vi.fn(),
      },
      aiV2EntityReference: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'product-ref', entityType: 'Product' },
          { id: 'client-ref', entityType: 'Client' },
        ]),
      },
    };
    const service = new AiContextService(prisma as never);

    await service.saveToolResult({
      ownerUserId: 'u1',
      conversationId: 'c1',
      runId: 'r1',
      sourceExecutionId: 'exec-new-product-search',
      output: {
        kind: 'product',
        entityType: 'Product',
        resultSetRole: 'SEARCH',
        items: [{ id: '00000000-0000-4000-8000-000000000001', name: 'New product' }],
        summary: 'One product',
      },
    });

    expect(prisma.aiV2EntityReference.findMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['product-ref', 'client-ref'] },
        conversationId: 'c1',
      },
      select: { id: true, entityType: true },
    });
    expect(prisma.aiV2ConversationContext.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          activeEntityReferenceIds: ['client-ref'],
        }),
      }),
    );
  });

  it('resolves ordinals from the active search list, not a newer detail result', async () => {
    const secondItem = {
      id: 'item-2',
      entityType: 'Product',
      entityId: '00000000-0000-4000-8000-000000000002',
      safeSnapshot: { id: '00000000-0000-4000-8000-000000000002', price: 25 },
    };
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ activeResultSetIds: ['search-1'] }),
        findUnique: vi.fn().mockResolvedValue({ activeEntityReferenceIds: [] }),
        upsert: vi.fn(),
      },
      aiV2ResultSet: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'search-1',
          entityType: 'Product',
          items: [
            {
              id: 'item-1',
              entityType: 'Product',
              entityId: 'p1',
              safeSnapshot: {},
            },
            secondItem,
          ],
        }),
      },
      aiV2EntityReference: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'reference-1' }),
      },
    };
    const service = new AiContextService(prisma as never);

    const resolved = await service.resolveOrdinal({
      ownerUserId: 'u1',
      conversationId: 'c1',
      text: 'Tell me about the second product',
      entityType: 'Product',
    });

    expect(prisma.aiV2ResultSet.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'search-1' }),
      }),
    );
    expect(resolved).toMatchObject({
      entityId: secondItem.entityId,
      snapshot: secondItem.safeSnapshot,
      resultSetId: 'search-1',
    });
  });

  it('resolves Russian ordinal references such as “третьего товара”', async () => {
    const thirdItem = {
      id: 'item-3',
      entityType: 'Product',
      entityId: '00000000-0000-4000-8000-000000000003',
      safeSnapshot: {
        id: '00000000-0000-4000-8000-000000000003',
        name: 'Third',
      },
    };
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ activeResultSetIds: ['search-1'] }),
        findUnique: vi.fn().mockResolvedValue({ activeEntityReferenceIds: [] }),
        upsert: vi.fn(),
      },
      aiV2ResultSet: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'search-1',
          entityType: 'Product',
          items: [
            {
              id: 'item-1',
              entityType: 'Product',
              entityId: 'p1',
              safeSnapshot: {},
            },
            {
              id: 'item-2',
              entityType: 'Product',
              entityId: 'p2',
              safeSnapshot: {},
            },
            thirdItem,
          ],
        }),
      },
      aiV2EntityReference: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'reference-3' }),
      },
    };
    const service = new AiContextService(prisma as never);

    const resolved = await service.resolveOrdinal({
      ownerUserId: 'u1',
      conversationId: 'c1',
      text: 'Покажи подробную информацию о третьем товаре из этого списка',
      entityType: 'Product',
    });

    expect(resolved).toMatchObject({
      entityId: thirdItem.entityId,
      snapshot: thirdItem.safeSnapshot,
      resultSetId: 'search-1',
    });
  });

  it('does not resolve an untyped ordinal when active result lists have different entity types', async () => {
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue({
          activeResultSetIds: ['clients', 'products'],
          summary: null,
        }),
      },
      aiV2ResultSet: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          entityType: where.id === 'clients' ? 'Client' : 'Product',
          items: [],
        })),
      },
    };
    const service = new AiContextService(prisma as never);

    await expect(
      service.resolveOrdinal({
        ownerUserId: 'u1',
        conversationId: 'c1',
        text: 'Show the second one',
      }),
    ).resolves.toEqual({ ambiguous: true, entityTypes: ['Client', 'Product'] });
  });

  it('selects the product result set for an explicit product ordinal despite a newer client list', async () => {
    const product = {
      id: 'product-set',
      entityType: 'Product',
      items: [
        {
          id: 'p1',
          entityType: 'Product',
          entityId: 'p1',
          safeSnapshot: {},
          position: 0,
        },
        {
          id: 'p2',
          entityType: 'Product',
          entityId: 'p2',
          safeSnapshot: {},
          position: 1,
        },
      ],
    };
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue({
          activeResultSetIds: ['client-set', 'product-set'],
          summary: JSON.stringify({ latestResultSetId: 'client-set' }),
        }),
        findUnique: vi.fn().mockResolvedValue({ activeEntityReferenceIds: [] }),
        upsert: vi.fn(),
      },
      aiV2ResultSet: {
        findFirst: vi.fn(
          async ({ where }: { where: { id: string; entityType?: string } }) => {
            if (where.id === 'client-set' && where.entityType === 'Product')
              return null;
            return where.id === 'product-set'
              ? product
              : { id: 'client-set', entityType: 'Client', items: [] };
          },
        ),
      },
      aiV2ResultSetItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'p2',
          entityType: 'Product',
          entityId: 'p2',
          safeSnapshot: { id: 'p2' },
          resultSet: { id: 'product-set' },
        }),
      },
      aiV2EntityReference: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'ref-p2' }),
      },
    };
    const service = new AiContextService(prisma as never);

    const resolved = await service.resolveOrdinal({
      ownerUserId: 'u1',
      conversationId: 'c1',
      text: 'Show the second product',
      entityType: 'Product',
    });

    expect(resolved).toMatchObject({ entityType: 'Product', entityId: 'p2' });
    expect(prisma.aiV2ResultSet.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ entityType: 'Product' }),
      }),
    );
  });

  it('does not resurrect a historical selected entity when active references are empty', async () => {
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue({ activeEntityReferenceIds: [] }),
      },
      aiV2EntityReference: { findMany: vi.fn() },
    };
    const service = new AiContextService(prisma as never);

    await expect(
      service.getSelectedReference('u1', 'c1', 'Product'),
    ).resolves.toBeNull();
    expect(prisma.aiV2EntityReference.findMany).not.toHaveBeenCalled();
  });

  it('reuses the persisted reference for a repeated selection of the same result item', async () => {
    const item = {
      id: 'item-2',
      entityType: 'Product',
      entityId: '00000000-0000-4000-8000-000000000002',
      safeSnapshot: { id: '00000000-0000-4000-8000-000000000002' },
    };
    const existing = { id: 'existing-ref', resultSetItem: item };
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue({ activeResultSetIds: ['search-1'] }),
        findUnique: vi.fn().mockResolvedValue({ activeEntityReferenceIds: ['existing-ref'] }),
        upsert: vi.fn(),
      },
      aiV2ResultSet: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'search-1',
          entityType: 'Product',
          items: [{ ...item, position: 0 }],
        }),
      },
      aiV2EntityReference: {
        findFirst: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
      },
    };
    const service = new AiContextService(prisma as never);

    const first = await service.resolveOrdinal({
      ownerUserId: 'u1', conversationId: 'c1', text: 'first product', entityType: 'Product',
    });
    const second = await service.resolveOrdinal({
      ownerUserId: 'u1', conversationId: 'c1', text: 'first product', entityType: 'Product',
    });

    expect(first).toMatchObject({ resultSetItemId: 'existing-ref' });
    expect(second).toMatchObject({ resultSetItemId: 'existing-ref' });
    expect(prisma.aiV2EntityReference.create).not.toHaveBeenCalled();
    expect(prisma.aiV2ConversationContext.upsert).toHaveBeenCalledTimes(2);
  });

  it('resolves an explicit previous-list ordinal against the preceding search set', async () => {
    const previousItem = {
      id: 'previous-item',
      entityType: 'Product',
      entityId: '00000000-0000-4000-8000-000000000001',
      safeSnapshot: { id: '00000000-0000-4000-8000-000000000001' },
      position: 0,
    };
    const currentItem = {
      id: 'current-item',
      entityType: 'Product',
      entityId: '00000000-0000-4000-8000-000000000002',
      safeSnapshot: { id: '00000000-0000-4000-8000-000000000002' },
      position: 0,
    };
    const prisma = {
      aiV2ConversationContext: {
        findFirst: vi.fn().mockResolvedValue({
          activeResultSetIds: ['current-set', 'previous-set'],
        }),
        findUnique: vi.fn().mockResolvedValue({ activeEntityReferenceIds: [] }),
        upsert: vi.fn(),
      },
      aiV2ResultSet: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          entityType: 'Product',
          items: [where.id === 'current-set' ? currentItem : previousItem],
        })),
      },
      aiV2EntityReference: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'previous-ref' }),
      },
    };
    const service = new AiContextService(prisma as never);

    const resolved = await service.resolveOrdinal({
      ownerUserId: 'u1',
      conversationId: 'c1',
      text: 'Show the first product from the previous list',
      entityType: 'Product',
    });

    expect(resolved).toMatchObject({
      entityId: previousItem.entityId,
      resultSetId: 'previous-set',
    });
  });
});
