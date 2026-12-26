import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { CreateConversationDto } from '../dto/create-conversation.dto.js';
import type { ListConversationsDto } from '../dto/list-conversations.dto.js';
import type { RenameConversationDto } from '../dto/rename-conversation.dto.js';
import type { SendMessageDto } from '../dto/send-message.dto.js';

import { fileInfo, extractPages, FILE_LIMIT } from './ai-file.js';

const MAX_PAGE = 50;
const DEFAULT_TITLE = 'New conversation';

function titleFromMessage(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) return DEFAULT_TITLE;
  if (compact.length <= 72) return compact;
  return `${compact.slice(0, 69).trimEnd()}…`;
}

@Injectable()
export class AiConversationService {
  constructor(private readonly prisma: PrismaService, private readonly authorization: AiAuthorizationService) {}

  async rename(
    ownerUserId: string,
    conversationId: string,
    dto: RenameConversationDto,
  ) {
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Title cannot be blank');
    const result = await this.prisma.aiV2Conversation.updateMany({
      where: { id: conversationId, ownerUserId, deletedAt: null },
      data: { title, version: { increment: 1 } },
    });
    if (!result.count) throw new NotFoundException('Conversation not found');
    return this.prisma.aiV2Conversation.findFirstOrThrow({
      where: { id: conversationId, ownerUserId },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async create(ownerUserId: string, dto: CreateConversationDto) {
    const title = dto.title?.trim() || DEFAULT_TITLE;
    const conversation = await this.prisma.aiV2Conversation.create({
      data: {
        ownerUserId,
        title,
        context: { create: {} },
      },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return conversation;
  }

  async list(ownerUserId: string, query: ListConversationsDto) {
    const limit = Math.min(MAX_PAGE, Math.max(1, query.limit ?? 20));
    const cursor = query.cursor
      ? await this.prisma.aiV2Conversation.findFirst({
          where: { id: query.cursor, ownerUserId, deletedAt: null },
          select: { id: true, lastMessageAt: true },
        })
      : null;
    if (query.cursor && !cursor)
      throw new BadRequestException('Invalid cursor');

    const rows = await this.prisma.aiV2Conversation.findMany({
      where: {
        ownerUserId,
        deletedAt: null,
        ...(cursor
          ? {
              OR: [
                { lastMessageAt: { lt: cursor.lastMessageAt } },
                { lastMessageAt: cursor.lastMessageAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        title: true,
        status: true,
        lastMessageAt: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return {
      items,
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async get(ownerUserId: string, conversationId: string, before?: number) {
    const conversation = await this.prisma.aiV2Conversation.findFirst({
      where: { id: conversationId, ownerUserId, deletedAt: null },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastMessageAt: true,
      },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    await this.authorization.assertPermissions(ownerUserId, [], conversationId);
    const messages = await this.prisma.aiV2Message.findMany({
      where: {
        conversationId,
        ...(before !== undefined ? { sequence: { lt: before } } : {}),
      },
      orderBy: { sequence: 'desc' },
      take: MAX_PAGE,
      select: {
        id: true,
        conversationId: true,
        runId: true,
        clientMessageId: true,
        sequence: true,
        role: true,
        content: true,
        status: true,
        createdAt: true,
      },
    });
    const approvalIds = messages.flatMap(({ content }) => {
      const approval = (content as Record<string, unknown> | null)?.approval as { id?: unknown } | undefined;
      return typeof approval?.id === 'string' ? [approval.id] : [];
    });
    const approvals = approvalIds.length ? await this.prisma.aiV2Approval.findMany({
      where: { id: { in: approvalIds }, requestedByUserId: ownerUserId,
        run: { conversationId } },
      select: { id: true, status: true, version: true, expiresAt: true, reversePatch:true,revertedAt:true,
        execution: { select: { status: true, outputSafe: true } } },
    }) : [];
    const current = new Map(approvals.map(approval => [approval.id, approval]));
    const synchronized = messages.reverse().map(message => {
      const content = message.content as Record<string, unknown>;
      const proposal = content.approval as Record<string, unknown> | undefined;
      const approval = proposal && current.get(String(proposal.id));
      if (!approval) return message;
      const expired = approval.status === 'PENDING' && approval.expiresAt && approval.expiresAt <= new Date();
      const output = approval.execution.outputSafe as Record<string, unknown> | null;
      const completed = approval.status === 'APPROVED' && approval.execution.status === 'SUCCEEDED' &&
        (output?.approval as { status?: string } | undefined)?.status !== 'PENDING';
      return { ...message, content: { ...content, approval: {
        ...proposal, status: expired ? 'EXPIRED' : approval.status,
        version: approval.version, completed, ...(approval.revertedAt?{reverted:true}:approval.reversePatch&&completed?{canUndo:true}:{}),
        ...(completed ? { result: approval.execution.outputSafe } : {}),
      } } };
    });
    return { ...conversation, messages: synchronized };
  }

  async requestDelete(ownerUserId: string, conversationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const conversation = await tx.aiV2Conversation.findFirst({
        where: { id: conversationId, ownerUserId, deletedAt: null },
        select: { id: true, activeRunId: true, version: true },
      });
      if (!conversation) throw new NotFoundException('Conversation not found');
      const result = await tx.aiV2Conversation.updateMany({
        where: {
          id: conversation.id,
          ownerUserId,
          deletedAt: null,
          version: conversation.version,
        },
        data: {
          status: 'DELETE_REQUESTED',
          deletedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!result.count)
        throw new ConflictException('Conversation changed; retry deletion');
      let cancellationPending = false;
      if (conversation.activeRunId) {
        const running = await tx.aiV2Task.updateMany({
          where: { runId: conversation.activeRunId, status: 'RUNNING' },
          data: { cancelRequestedAt: new Date() },
        });
        cancellationPending = running.count > 0;
        if (!cancellationPending) {
          const cancelled = await tx.aiV2Task.updateMany({
            where: { runId: conversation.activeRunId, status: { in: ['QUEUED', 'RETRY_WAIT', 'RECOVERY_PENDING'] } },
            data: { status: 'CANCELLED', currentStage: 'USER_DELETED_CONVERSATION', finishedAt: new Date(), version: { increment: 1 } },
          });
          if (cancelled.count) {
            await tx.aiV2Run.updateMany({
              where: { id: conversation.activeRunId, status: { in: ['QUEUED', 'RETRY_WAIT'] } },
              data: { status: 'CANCELLED', finishedAt: new Date(), errorCode: 'CONVERSATION_DELETED', version: { increment: 1 } },
            });
            await tx.aiV2Conversation.updateMany({
              where: { id: conversation.id, activeRunId: conversation.activeRunId },
              data: { activeRunId: null, status: 'DELETE_REQUESTED', version: { increment: 1 } },
            });
          }
        }
      }
      return { deleted: true, cancellationPending };
    });
  }

  async acceptMessage(
    ownerUserId: string,
    conversationId: string,
    dto: SendMessageDto,
    files: Express.Multer.File[] = [],
  ) {
    const text = dto.text.normalize('NFKC').trim();
    if (!text) throw new BadRequestException('Message cannot be blank');
    const historyPermissions = await this.authorization.assertPermissions(ownerUserId);
    const {entityType, entityIds, noteIds} = dto;
    if (Boolean(entityType) !== Boolean(entityIds?.length)) throw new BadRequestException('Select a record');
    const permission = entityType && ({Product:'products.read',Client:'clients.read',Order:'orders.read'} as const)[entityType];
    if (permission) await this.authorization.assertPermissions(ownerUserId, [permission]);
    const uploads = files.map(file => ({
      info: fileInfo(file), digest: createHash('sha256').update(file.buffer).digest('hex'),
    }));
    const signature = uploads.length === 1 ? uploads[0] : uploads.length ? {uploads} : {};
    const normalizedRequestHash = createHash('sha256')
      .update(files.length || entityType || noteIds?.length ? JSON.stringify({text,entityType,entityIds,noteIds,...signature}) : text)
      .digest('hex');

    const existing = await this.findDuplicate(
      ownerUserId,
      conversationId,
      dto.clientMessageId,
      normalizedRequestHash,
    );
    if (existing) return existing;
    const pages: string[] = [];
    const manifest = [];
    let bytes = 0;
    for (const [index,file] of files.entries()) {
      const {info} = uploads[index];
      const chunks = await extractPages(file.buffer,info.format);
      bytes += chunks.reduce((sum,body) => sum + Buffer.byteLength(body),0);
      if (bytes > FILE_LIMIT) throw new BadRequestException('Extracted text exceeds 100 MB in total');
      manifest.push({...info,firstPage:pages.length+1,pages:chunks.length,size:file.size});
      pages.push(...chunks);
    }
    const attachment = manifest.length ? {files:manifest} : {};

    try {
      return await this.prisma.$transaction(async (tx) => {
        const conversation = await tx.aiV2Conversation.findFirst({
          where: {
            id: conversationId,
            ownerUserId,
            deletedAt: null,
            status: 'ACTIVE',
          },
          select: { id: true, version: true, activeRunId: true, title: true },
        });
        if (!conversation)
          throw new NotFoundException('Conversation not found');

        // Idempotency lookup comes before active-run rejection, including after
        // a run has completed. A same-key/different-content replay is a conflict.
        const duplicate = await tx.aiV2Message.findUnique({
          where: {
            conversationId_clientMessageId: {
              conversationId,
              clientMessageId: dto.clientMessageId,
            },
          },
          include: { triggeredRun: { include: { task: true } } },
        });
        if (duplicate) {
          if (duplicate.normalizedRequestHash !== normalizedRequestHash) {
            throw new ConflictException(
              'clientMessageId was used with different content',
            );
          }
          if (!duplicate.triggeredRun?.task) {
            throw new ConflictException('Message run is not available');
          }
          return {
            runId: duplicate.triggeredRun.id,
            taskId: duplicate.triggeredRun.task.id,
            status: duplicate.triggeredRun.status,
            duplicate: true,
          };
        }

        if (conversation.activeRunId) {
          throw new ConflictException('Conversation already has an active run');
        }

        const locked = await tx.aiV2Conversation.updateMany({
          where: {
            id: conversationId,
            ownerUserId,
            status: 'ACTIVE',
            version: conversation.version,
            activeRunId: null,
          },
          data: { version: { increment: 1 } },
        });
        if (!locked.count)
          throw new ConflictException(
            'Conversation changed; retry the message',
          );

        const last = await tx.aiV2Message.findFirst({
          where: { conversationId },
          orderBy: { sequence: 'desc' },
          select: { sequence: true },
        });
        const messageId = randomUUID();
        const runId = randomUUID();
        const taskId = randomUUID();
        const correlationId = randomUUID();
        const sequence = (last?.sequence ?? 0) + 1;
        const idempotencyKey = `message:${conversationId}:${dto.clientMessageId}`;

        await tx.aiV2Message.create({
          data: {
            id: messageId,
            conversationId,
            clientMessageId: dto.clientMessageId,
            normalizedRequestHash,
            sequence,
            role: 'USER',
            content: { text, ...attachment },
            status: 'ACCEPTED',
          },
        });
        for (let start = 0; start < pages.length; start += 250) {
          await tx.aiV2FilePage.createMany({data:pages.slice(start,start+250).map((body,i)=>({
            messageId,page:start+i+1,pages:pages.length,body,
          }))});
        }
        await tx.aiV2Run.create({
          data: {
            id: runId,
            conversationId,
            actorUserId: ownerUserId,
            historyPermissions,
            triggerMessageId: messageId,
            correlationId,
            idempotencyKey,
          },
        });
        const context: Prisma.InputJsonObject[] = [];
        if (entityType && entityIds?.length) {
          const where = { id: { in: entityIds } };
          const select = {id:true};
          const rows = entityType === 'Order' ? await tx.order.findMany({where,select})
            : entityType === 'Client' ? await tx.client.findMany({where,select})
            : await tx.product.findMany({where,select});
          if (rows.length !== entityIds.length) throw new NotFoundException('Selected records unavailable');
          const set = await tx.aiV2ResultSet.create({
            data: { conversationId, runId, entityType, querySummary:'Selected in Kaufbund',
              items:{create:entityIds.map((entityId,position) => ({entityId,position,entityType,safeSnapshot:{}}))} },
            include:{items:{orderBy:{position:'asc'}}},
          });
          context.push({entityType,items:set.items.map(item => ({entityRef:item.id}))});
        }
        // AiV2Message.runId is nullable to break the message/run FK cycle.
        // Create the trigger message first, then its run, then link them.
        await tx.aiV2Message.update({
          where: { id: messageId },
          data: { runId, ...(context.length || noteIds?.length ? {content:{text,...attachment,context,noteIds:noteIds ?? []}} : {}) },
        });
        await tx.aiV2Task.create({ data: { id: taskId, runId } });
        await tx.aiV2RunEvent.create({
          data: {
            runId,
            sequence: 1,
            eventType: 'run.accepted',
            safePayload: { runId, taskId, status: 'QUEUED' },
          },
        });
        await tx.aiV2Run.update({
          where: { id: runId },
          data: { nextEventSequence: 2 },
        });
        const shouldAutoTitle =
          sequence === 1 && conversation.title === DEFAULT_TITLE;
        await tx.aiV2Conversation.update({
          where: { id: conversationId },
          data: {
            activeRunId: runId,
            lastMessageAt: new Date(),
            version: { increment: 1 },
            ...(shouldAutoTitle ? { title: titleFromMessage(text) } : {}),
          },
        });

        return { runId, taskId, status: 'QUEUED', duplicate: false };
      }, files.length ? {timeout:60000} : undefined);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.findDuplicate(
          ownerUserId,
          conversationId,
          dto.clientMessageId,
          normalizedRequestHash,
        );
        if (raced) return raced;
      }
      if (error instanceof ConflictException) {
        const raced = await this.findDuplicate(
          ownerUserId,
          conversationId,
          dto.clientMessageId,
          normalizedRequestHash,
        );
        if (raced) return raced;
      }
      throw error;
    }
  }

  private async findDuplicate(
    ownerUserId: string,
    conversationId: string,
    clientMessageId: string,
    requestHash: string,
  ) {
    const row = await this.prisma.aiV2Message.findFirst({
      where: {
        conversationId,
        clientMessageId,
        conversation: { ownerUserId, deletedAt: null },
      },
      include: { triggeredRun: { include: { task: true } } },
    });
    if (!row) return null;
    if (row.normalizedRequestHash !== requestHash) {
      throw new ConflictException(
        'clientMessageId was used with different content',
      );
    }
    if (!row.triggeredRun?.task) {
      throw new ConflictException('Message run is not available');
    }
    return {
      runId: row.triggeredRun.id,
      taskId: row.triggeredRun.task.id,
      status: row.triggeredRun.status,
      duplicate: true,
    };
  }
}
