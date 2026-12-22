import { ServiceUnavailableException } from '@nestjs/common';
import type { AgentInputItem, Session } from '@openai/agents';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service.js';

type Scope = {
  conversationId: string;
  ownerUserId: string;
  runId: string;
  taskId: string;
  lease: { owner: string; version: number };
  accessHash: string;
};

function trim(items: AgentInputItem[]) {
  const marker = items.findLastIndex((item) => item.type === 'compaction');
  return marker < 0 ? items : items.slice(marker);
}

function decode(items: unknown): AgentInputItem[] {
  return Array.isArray(items) ? items as AgentInputItem[] : [];
}

export class AiPostgresAgentSession implements Session {
  constructor(private readonly prisma: PrismaService, private readonly scope: Scope) {}

  async getSessionId() {
    return this.scope.conversationId;
  }

  preserveReasoningItemIdsForPersistence() {
    return true;
  }

  async getItems(limit?: number) {
    const row = await this.prisma.aiV2SdkSession.findFirst({
      where: {
        conversationId: this.scope.conversationId,
        scope: this.scope.accessHash, expiresAt: { gt: new Date() },
        conversation: { ownerUserId: this.scope.ownerUserId, deletedAt: null, activeRunId: this.scope.runId },
      },
      select: { items: true },
    });
    const items = decode(row?.items);
    return limit === undefined ? items : items.slice(Math.max(0, items.length - limit));
  }

  async loadCheckpoint() {
    const row = await this.prisma.aiV2SdkSession.findFirst({
      where: {
        conversationId: this.scope.conversationId, scope: this.scope.accessHash, expiresAt: { gt: new Date() }, checkpointRunId: this.scope.runId,
        conversation: { ownerUserId: this.scope.ownerUserId, deletedAt: null, activeRunId: this.scope.runId },
      },
      select: { checkpoint: true },
    });
    return decode(row?.checkpoint);
  }

  async loadPriorIncompleteTurn() {
    const row = await this.prisma.aiV2SdkSession.findFirst({
      where: {
        conversationId: this.scope.conversationId, scope: this.scope.accessHash, expiresAt: { gt: new Date() },
        checkpointRunId: { not: this.scope.runId },
        conversation: { ownerUserId: this.scope.ownerUserId, deletedAt: null, activeRunId: this.scope.runId },
        checkpointRun: {
          status: 'FAILED',
          errorCode: { in: ['TASK_FAILED', 'AI_PROVIDER_OUTPUT_LIMIT', 'AI_PROVIDER_INCOMPLETE', 'AI_CONTEXT_LIMIT'] },
          budgetReservation: { status: 'SETTLED' },
        },
      },
      select: { checkpoint: true, checkpointRunId: true },
    });
    if (!row) return [];
    const previous = await this.prisma.aiV2Run.findFirst({
      where: { conversationId: this.scope.conversationId, id: { not: this.scope.runId } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true },
    });
    return previous?.id === row.checkpointRunId ? decode(row.checkpoint) : [];
  }

  async saveCheckpoint(items: AgentInputItem[]) {
    await this.change((history) => ({
      items: history, checkpoint: this.json(trim(items)), checkpointRunId: this.scope.runId,
    }));
  }

  async retainPartialTurn() {
    const checkpoint = await this.loadCheckpoint();
    if (checkpoint.length) {
      await this.change(() => ({ items: trim(checkpoint), checkpoint: Prisma.DbNull, checkpointRunId: null }));
    }
  }

  async addItems(items: AgentInputItem[]) {
    await this.change((history) => ({ items: trim([...history, ...items]), checkpoint: Prisma.DbNull, checkpointRunId: null }));
  }

  async replaceHistoryWithCompaction(items: AgentInputItem[]) {
    await this.change(() => ({ items: trim(items), checkpoint: Prisma.DbNull, checkpointRunId: null }));
  }

  async popItem() {
    let last: AgentInputItem | undefined;
    await this.change((items) => {
      last = items.pop();
      return { items };
    });
    return last;
  }

  async clearSession() {
    await this.change(() => ({ items: [], checkpoint: Prisma.DbNull, checkpointRunId: null }));
  }

  private json(items: AgentInputItem[]): Prisma.InputJsonArray {
    if (Buffer.byteLength(JSON.stringify(items), 'utf8') > 1_000_000) {
      throw new ServiceUnavailableException('AI_SESSION_STORAGE_LIMIT');
    }
    return items as unknown as Prisma.InputJsonArray;
  }

  private async change(change: (items: AgentInputItem[]) => {
    items: AgentInputItem[];
    checkpoint?: Prisma.InputJsonArray | typeof Prisma.DbNull;
    checkpointRunId?: string | null;
  }) {
    const { conversationId, ownerUserId, runId, taskId, lease, accessHash } = this.scope;
    await this.prisma.$transaction(async (tx) => {
      const locks = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT c.id FROM "AiV2Conversation" c JOIN "AiV2Task" t ON t."runId" = c."activeRunId"
        WHERE c.id = ${conversationId}::uuid AND c."ownerUserId" = ${ownerUserId}::uuid
          AND c."deletedAt" IS NULL AND c."activeRunId" = ${runId}::uuid AND t.id = ${taskId}::uuid
          AND t.status = 'RUNNING' AND t."leaseOwner" = ${lease.owner} AND t.version = ${lease.version}
          AND t."leaseUntil" > NOW() AND t."cancelRequestedAt" IS NULL
        FOR UPDATE OF c, t
      `;
      if (!locks.length) throw new ServiceUnavailableException('AI_TASK_LEASE_LOST');
      const current = await tx.aiV2SdkSession.findUnique({ where: { conversationId } });
      const now = new Date();
      const reusable = current?.scope === accessHash && current.expiresAt > now;
      const { items, ...rest } = change(reusable ? decode(current.items) : []);
      const data = {
        scope: accessHash, items: this.json(items),
        expiresAt: reusable ? current.expiresAt : new Date(now.getTime() + 7 * 86_400_000),
        ...(!reusable ? { checkpoint: Prisma.DbNull, checkpointRunId: null } : {}),
        ...rest,
      };
      await tx.aiV2SdkSession.upsert({ where: { conversationId }, create: { conversationId, ...data }, update: data });
    });
  }
}
