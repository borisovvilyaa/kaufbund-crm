import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AiToolOutput } from '../tools/ai-tool.types.js';

export type ResolvedEntity = {
  entityType: string;
  entityId: string;
  snapshot: Record<string, unknown>;
  resultSetId: string;
  resultSetItemId: string;
};

@Injectable()
export class AiContextService {
  constructor(private readonly prisma: PrismaService) {}

  async saveToolResult(args: {
    ownerUserId: string;
    conversationId: string;
    runId: string;
    sourceExecutionId?: string;
    output: AiToolOutput;
    activateSearch?: boolean;
    includeOrderLineReferences?: boolean;
  }) {
    if (!args.output.entityType || !args.output.items.length) return null;
    const conversation = await this.prisma.aiV2Conversation.findFirst({
      where: {
        id: args.conversationId,
        ownerUserId: args.ownerUserId,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    const existing = args.sourceExecutionId
      ? await this.prisma.aiV2ResultSet.findUnique({
          where: { sourceExecutionId: args.sourceExecutionId },
          include: { items: { orderBy: { position: 'asc' } } },
        })
      : null;
    if (
      existing &&
      (existing.conversationId !== args.conversationId ||
        existing.runId !== args.runId)
    ) {
      throw new NotFoundException(
        'Tool result is not owned by this conversation',
      );
    }
    const productLines = new Map<string, { id: string; name: unknown; sku: unknown }>();
    if (args.includeOrderLineReferences && args.output.entityType === 'Order' && args.output.resultSetRole === 'DETAIL') {
      for (const order of args.output.items) {
        if (!Array.isArray(order.items)) continue;
        for (const line of order.items) {
          if (line && typeof line.productId === 'string') {
            productLines.set(line.productId, { id: line.productId, name: line.productName, sku: line.sku });
          }
        }
      }
    }
    const result =
      existing ??
      (await this.prisma.aiV2ResultSet.create({
        data: {
          conversationId: args.conversationId,
          runId: args.runId,
          sourceExecutionId: args.sourceExecutionId,
          querySummary: args.output.summary.slice(0, 500),
          entityType: args.output.entityType,
          items: {
            create: [...args.output.items.flatMap((snapshot, index) => {
              const entityId = this.entityId(args.output.entityType!, snapshot);
              return entityId
                ? [
                    {
                      position: index,
                      entityType: args.output.entityType!,
                      entityId,
                      safeSnapshot: snapshot as Prisma.InputJsonValue,
                    },
                  ]
                : [];
            }), ...Array.from(productLines.values(), (line, index) => ({
              position: args.output.items.length + index,
              entityType: 'Product',
              entityId: line.id,
              safeSnapshot: line as Prisma.InputJsonValue,
            }))],
          },
        },
        include: { items: { orderBy: { position: 'asc' } } },
      }));

    if (args.activateSearch === false || args.output.resultSetRole !== 'SEARCH') return result;

    const context = await this.prisma.aiV2ConversationContext.findUnique({
      where: { conversationId: args.conversationId },
      select: {
        activeResultSetIds: true,
        activeEntityReferenceIds: true,
      },
    });
    const previous = Array.isArray(context?.activeResultSetIds)
      ? context.activeResultSetIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    const activeResultSetIds = [
      result.id,
      ...previous.filter((id) => id !== result.id),
    ].slice(0, 10);
    const previousReferenceIds = Array.isArray(
      context?.activeEntityReferenceIds,
    )
      ? context.activeEntityReferenceIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    let activeEntityReferenceIds = previousReferenceIds;
    if (previousReferenceIds.length) {
      const previousReferences = await this.prisma.aiV2EntityReference.findMany({
        where: {
          id: { in: previousReferenceIds },
          conversationId: args.conversationId,
        },
        select: { id: true, entityType: true },
      });
      const replacedReferences = new Set(
        previousReferences
          .filter(({ entityType }) => entityType === result.entityType)
          .map(({ id }) => id),
      );
      activeEntityReferenceIds = previousReferenceIds.filter(
        (id) => !replacedReferences.has(id),
      );
    }
    await this.prisma.aiV2ConversationContext.upsert({
      where: { conversationId: args.conversationId },
      create: {
        conversationId: args.conversationId,
        activeResultSetIds: activeResultSetIds as Prisma.InputJsonValue,
        activeEntityReferenceIds:
          activeEntityReferenceIds as Prisma.InputJsonValue,
        summary: JSON.stringify({
          latestResultSetId: result.id,
          latestEntityType: result.entityType,
        }),
      },
      update: {
        activeResultSetIds: activeResultSetIds as Prisma.InputJsonValue,
        activeEntityReferenceIds:
          activeEntityReferenceIds as Prisma.InputJsonValue,
        summary: JSON.stringify({
          latestResultSetId: result.id,
          latestEntityType: result.entityType,
        }),
        version: { increment: 1 },
      },
    });
    return result;
  }

  async resolveOrdinal(args: {
    ownerUserId: string;
    conversationId: string;
    text: string;
    entityType?: string;
  }): Promise<
    ResolvedEntity | { ambiguous: true; entityTypes: string[] } | null
  > {
    const ordinal = this.ordinal(args.text);
    if (ordinal === null) return null;
    let requestedEntityType = args.entityType;
    if (!requestedEntityType) {
      const activeSets = await this.activeResultSets(
        args.ownerUserId,
        args.conversationId,
      );
      const entityTypes = [
        ...new Set(activeSets.map(({ entityType }) => entityType)),
      ];
      if (entityTypes.length > 1) return { ambiguous: true, entityTypes };
      requestedEntityType = entityTypes[0];
    }
    const previousList = /\b(previous|earlier|original)\b|предыдущ|прошл(?:ый|ой|ую)/iu.test(
      args.text,
    );
    const resultSet = previousList
      ? (await this.activeResultSets(args.ownerUserId, args.conversationId))
          .filter(({ entityType }) =>
            !requestedEntityType || entityType === requestedEntityType,
          )[1] ?? null
      : await this.activeResultSet(
          args.ownerUserId,
          args.conversationId,
          requestedEntityType,
        );
    if (!resultSet) return null;
    const index = ordinal === -1 ? resultSet.items.length - 1 : ordinal;
    const item = resultSet.items[index];
    if (!item) return null;
    const reference = await this.persistReference(
      args.conversationId,
      resultSet.id,
      item.id,
      item.entityType,
      item.entityId,
      `selected:${item.entityType.toLowerCase()}`,
    );
    return {
      entityType: item.entityType,
      entityId: item.entityId,
      snapshot: item.safeSnapshot as Record<string, unknown>,
      resultSetId: resultSet.id,
      resultSetItemId: reference.id,
    };
  }

  async resolveCheapest(args: {
    ownerUserId: string;
    conversationId: string;
    entityType?: string;
  }): Promise<ResolvedEntity | { ambiguous: true; price: string } | null> {
    const resultSet = await this.activeResultSet(
      args.ownerUserId,
      args.conversationId,
      args.entityType ?? 'Product',
    );
    if (!resultSet?.items.length) return null;
    const priced = resultSet.items.flatMap((item) => {
      const snapshot = item.safeSnapshot as Record<string, unknown>;
      const price = Number(snapshot.price);
      return Number.isFinite(price) ? [{ item, snapshot, price }] : [];
    });
    if (!priced.length) return null;
    const cheapestPrice = Math.min(...priced.map(({ price }) => price));
    const cheapest = priced.filter(({ price }) => price === cheapestPrice);
    if (cheapest.length !== 1)
      return { ambiguous: true, price: cheapestPrice.toFixed(2) };
    const selected = cheapest[0]!;
    const reference = await this.persistReference(
      args.conversationId,
      resultSet.id,
      selected.item.id,
      selected.item.entityType,
      selected.item.entityId,
      `selected:${selected.item.entityType.toLowerCase()}`,
    );
    return {
      entityType: selected.item.entityType,
      entityId: selected.item.entityId,
      snapshot: selected.snapshot,
      resultSetId: resultSet.id,
      resultSetItemId: reference.id,
    };
  }

  async resolveResultItem(args: {
    ownerUserId: string;
    conversationId: string;
    resultSetId: string;
    position: number;
  }): Promise<ResolvedEntity | null> {
    let item = await this.prisma.aiV2ResultSetItem.findFirst({
      where: {
        resultSetId: args.resultSetId,
        position: args.position,
        resultSet: {
          conversationId: args.conversationId,
          conversation: { ownerUserId: args.ownerUserId, deletedAt: null },
        },
      },
      include: { resultSet: { select: { id: true } } },
    });
    if (!item) return null;
    const reference = await this.persistReference(
      args.conversationId,
      item.resultSet.id,
      item.id,
      item.entityType,
      item.entityId,
      `selected:${item.entityType.toLowerCase()}`,
    );
    return {
      entityType: item.entityType,
      entityId: item.entityId,
      snapshot: item.safeSnapshot as Record<string, unknown>,
      resultSetId: item.resultSet.id,
      resultSetItemId: reference.id,
    };
  }

  async latestResultSet(
    ownerUserId: string,
    conversationId: string,
    entityType?: string,
  ) {
    const resultSet = await this.activeResultSet(
      ownerUserId,
      conversationId,
      entityType,
    );
    return resultSet
      ? {
          id: resultSet.id,
          entityType: resultSet.entityType,
          items: resultSet.items.map(({ id }) => ({ id })),
        }
      : null;
  }

  async resolveUniqueResultEntity(args: {
    ownerUserId: string;
    conversationId: string;
    entityType: string;
  }): Promise<ResolvedEntity | { ambiguous: true } | null> {
    const resultSet = await this.activeResultSet(
      args.ownerUserId,
      args.conversationId,
      args.entityType,
    );
    if (!resultSet?.items.length) return null;
    if (resultSet.items.length !== 1) return { ambiguous: true };
    return this.resolveResultItem({
      ownerUserId: args.ownerUserId,
      conversationId: args.conversationId,
      resultSetId: resultSet.id,
      position: resultSet.items[0]!.position,
    });
  }

  async resolveAgentReference(args: {
    ownerUserId: string;
    conversationId: string;
    entityType: 'Product' | 'Client' | 'Order';
    reference: string;
    rememberSelection?: boolean;
  }): Promise<string | null> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.reference)) return null;
    // A detail result may issue a fresh opaque ref without replacing the
    // active search set. Accept persisted refs from this owner-scoped chat,
    // including detail refs, while rejecting expired sets and foreign chats.
    let item = await this.prisma.aiV2ResultSetItem.findFirst({
      where: {
        id: args.reference,
        entityType: args.entityType,
        resultSet: {
          conversationId: args.conversationId,
          conversation: { ownerUserId: args.ownerUserId, deletedAt: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      },
      select: { id: true, resultSetId: true, entityId: true },
    });
    if (!item) {
      const selectedReference = await this.prisma.aiV2EntityReference.findFirst({
        where: {
          id: args.reference,
          conversationId: args.conversationId,
          entityType: args.entityType,
          conversation: { ownerUserId: args.ownerUserId, deletedAt: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          resultSetItem: {
            is: {
              resultSet: {
                is: {
                  conversationId: args.conversationId,
                  conversation: { ownerUserId: args.ownerUserId, deletedAt: null },
                  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
              },
            },
          },
        },
        include: { resultSetItem: { select: { id: true, resultSetId: true } } },
      });
      if (selectedReference?.resultSetItem) {
        item = await this.prisma.aiV2ResultSetItem.findFirst({
          where: {
            id: selectedReference.resultSetItem.id,
            resultSetId: selectedReference.resultSetItem.resultSetId,
          },
          select: { id: true, resultSetId: true, entityId: true },
        });
      }
    }
    if (!item) return null;
    if (args.rememberSelection === false) return item.entityId;
    // Remember the model's valid opaque selection so later pronouns resolve
    // to the entity the user just selected, rather than a newer result list.
    await this.persistReference(
      args.conversationId,
      item.resultSetId,
      item.id,
      args.entityType,
      item.entityId,
      `selected:${args.entityType.toLowerCase()}`,
    );
    return item.entityId;
  }

  private async activeResultSet(
    ownerUserId: string,
    conversationId: string,
    entityType?: string,
  ) {
    const context = await this.prisma.aiV2ConversationContext.findFirst({
      where: {
        conversationId,
        conversation: { ownerUserId, deletedAt: null },
      },
      select: { activeResultSetIds: true, summary: true },
    });
    const ids = Array.isArray(context?.activeResultSetIds)
      ? context.activeResultSetIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    const summarizedId = this.summaryResultSetId(context?.summary);
    const orderedIds =
      summarizedId && ids.includes(summarizedId)
        ? [summarizedId, ...ids.filter((id) => id !== summarizedId)]
        : ids;
    for (const id of orderedIds) {
      const resultSet = await this.prisma.aiV2ResultSet.findFirst({
        where: {
          id,
          conversationId,
          conversation: { ownerUserId, deletedAt: null },
          ...(entityType ? { entityType } : {}),
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        include: { items: { orderBy: { position: 'asc' } } },
      });
      if (resultSet) return resultSet;
    }
    return null;
  }

  private async activeResultSets(ownerUserId: string, conversationId: string) {
    const context = await this.prisma.aiV2ConversationContext.findFirst({
      where: {
        conversationId,
        conversation: { ownerUserId, deletedAt: null },
      },
      select: { activeResultSetIds: true },
    });
    const ids = Array.isArray(context?.activeResultSetIds)
      ? context.activeResultSetIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    const sets = [];
    for (const id of ids) {
      const resultSet = await this.prisma.aiV2ResultSet.findFirst({
        where: {
          id,
          conversationId,
          conversation: { ownerUserId, deletedAt: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        include: { items: { orderBy: { position: 'asc' } } },
      });
      if (resultSet) sets.push(resultSet);
    }
    return sets;
  }

  private summaryResultSetId(summary: string | null | undefined) {
    if (!summary) return null;
    try {
      const value = JSON.parse(summary) as { latestResultSetId?: unknown };
      return typeof value.latestResultSetId === 'string'
        ? value.latestResultSetId
        : null;
    } catch {
      return null;
    }
  }

  async getSelectedReference(
    ownerUserId: string,
    conversationId: string,
    entityType: string,
  ) {
    const context = await this.prisma.aiV2ConversationContext.findFirst({
      where: {
        conversationId,
        conversation: { ownerUserId, deletedAt: null },
      },
      select: { activeEntityReferenceIds: true },
    });
    const activeIds = Array.isArray(context?.activeEntityReferenceIds)
      ? context.activeEntityReferenceIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    // An empty active set means references were evicted or never selected.
    // Do not fall back to every historical reference in the conversation.
    if (!activeIds.length) return null;
    const references = await this.prisma.aiV2EntityReference.findMany({
      where: {
        conversationId,
        entityType,
        referenceKey: `selected:${entityType.toLowerCase()}`,
        id: { in: activeIds },
        conversation: { ownerUserId, deletedAt: null },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { resultSetItem: true },
    });
    const referencesById = new Map(references.map((reference) => [reference.id, reference]));
    const reference = activeIds
      .map((id) => referencesById.get(id))
      .find((item) => item !== undefined);
    return reference
      ? {
          entityId: reference.entityId,
          snapshot: reference.resultSetItem?.safeSnapshot as
            Record<string, unknown> | undefined,
        }
      : null;
  }

  private async persistReference(
    conversationId: string,
    resultSetId: string,
    itemId: string,
    entityType: string,
    entityId: string,
    referenceKey: string,
  ) {
    // Reuse the canonical reference for repeated selection of the same item.
    // This keeps retries and repeated follow-ups from growing duplicate rows.
    // The result-set predicate also prevents linking an item from another chat.
    const now = new Date();
    const existing = await this.prisma.aiV2EntityReference.findFirst({
      where: {
        conversationId,
        resultSetItemId: itemId,
        entityType,
        entityId,
        referenceKey,
        resultSetItem: {
          resultSetId,
          resultSet: { conversationId },
        },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    const reference = existing ?? await this.prisma.aiV2EntityReference.create({
      data: {
        conversationId,
        resultSetItemId: itemId,
        entityType,
        entityId,
        referenceKey,
      },
    });
    const context = await this.prisma.aiV2ConversationContext.findUnique({
      where: { conversationId },
      select: { activeEntityReferenceIds: true },
    });
    const previous = Array.isArray(context?.activeEntityReferenceIds)
      ? context.activeEntityReferenceIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [];
    const activeEntityReferenceIds = [
      reference.id,
      ...previous.filter((id) => id !== reference.id),
    ].slice(0, 20);
    await this.prisma.aiV2ConversationContext.upsert({
      where: { conversationId },
      create: {
        conversationId,
        activeEntityReferenceIds:
          activeEntityReferenceIds as Prisma.InputJsonValue,
      },
      update: {
        activeEntityReferenceIds:
          activeEntityReferenceIds as Prisma.InputJsonValue,
        version: { increment: 1 },
      },
    });
    return reference;
  }

  private ordinal(text: string): number | null {
    const normalized = text.toLowerCase();
    const wordEnd = '(?=$|[^\\p{L}\\p{N}])';
    if (
      new RegExp(
        `\\b(third|3rd)\\b|трет(ий|ью|ьего|ьему|ьим|ьем)${wordEnd}`,
        'u',
      ).test(normalized)
    )
      return 2;
    if (
      new RegExp(
        `\\b(second|2nd)\\b|втор(ой|ую|ое|ого|ому|ым|ом)${wordEnd}`,
        'u',
      ).test(normalized)
    )
      return 1;
    if (
      new RegExp(
        `\\b(first|1st)\\b|перв(ый|ую|ое|ого|ому|ым|ом)${wordEnd}`,
        'u',
      ).test(normalized)
    )
      return 0;
    if (
      new RegExp(
        `\\b(last|final)\\b|последн(ий|юю|ее|его|ему|им|ем)${wordEnd}`,
        'u',
      ).test(normalized)
    )
      return -1;
    const numeric = normalized.match(/\b(\d{1,2})(st|nd|rd|th)?\b/);
    if (numeric) {
      const oneBased = Number(numeric[1]);
      return oneBased > 0 ? oneBased - 1 : null;
    }
    return null;
  }

  private entityId(entityType: string, snapshot: Record<string, unknown>) {
    const value =
      entityType === 'Product'
        ? (snapshot.id ?? snapshot.productId)
        : entityType === 'Client'
          ? (snapshot.id ?? snapshot.clientId)
          : entityType === 'Order'
            ? (snapshot.id ?? snapshot.orderId)
            : undefined;
    return typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
      ? value
      : null;
  }
}
