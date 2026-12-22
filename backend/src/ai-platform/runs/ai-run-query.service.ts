import {previews} from './ai-live-text.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiRunEventService } from '../observability/ai-run-event.service.js';
import { AiFinancialControlService } from '../finance/ai-financial-control.service.js';

@Injectable()
export class AiRunQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runEvents: AiRunEventService,
    private readonly authorization: AiAuthorizationService,
    @Optional() private readonly finance?: AiFinancialControlService,
  ) {}

  async cancel(ownerUserId: string, runId: string) {
    const pending = ['QUEUED', 'RETRY_WAIT', 'RECOVERY_PENDING'];
    const terminal = ['COMPLETED', 'FAILED', 'CANCELLED', 'OUTCOME_UNKNOWN'];
    const findOwnedRun = () => this.prisma.aiV2Run.findFirst({
      where: { id: runId, conversation: { ownerUserId, deletedAt: null } },
      select: { status: true, conversationId: true, triggerMessageId: true, task: { select: { id: true, status: true, cancelRequestedAt: true } } },
    });
    let run = await findOwnedRun();
    if (!run) throw new NotFoundException('Run not found');
    const now = new Date();
    for (let attempt = 0; attempt < 3 && run.task && !terminal.includes(run.status); attempt++) {
      const current = run;
      const task = run.task;
      const cancelled = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.aiV2Task.updateMany({
          where: { id: task.id, status: { in: pending } },
          data: {
            status: 'CANCELLED', cancelRequestedAt: now, finishedAt: now,
            leaseOwner: null, leaseUntil: null, heartbeatAt: null, version: { increment: 1 },
          },
        });
        if (!changed.count) return false;
        await this.finance?.settle(runId, tx);
        await tx.aiV2Run.updateMany({
          where: { id: runId, status: { notIn: terminal } },
          data: { status: 'CANCELLED', finishedAt: now, errorCode: 'AI_CANCELLED', version: { increment: 1 } },
        });
        await tx.aiV2Conversation.updateMany({
          where: { id: current.conversationId, ownerUserId, activeRunId: runId },
          data: { activeRunId: null, version: { increment: 1 } },
        });
        await tx.aiV2Message.updateMany({
          where: { id: current.triggerMessageId, status: 'ACCEPTED' },
          data: { status: 'CANCELLED' },
        });
        return true;
      });
      if (cancelled) {
        await this.runEvents.append(runId, 'agent.failed', { category: 'CANCELLED', status: 'CANCELLED' });
        return { runId, status: 'CANCELLED', cancellationRequested: true };
      }
      const requested = await this.prisma.aiV2Task.updateMany({
        where: { id: task.id, status: 'RUNNING', cancelRequestedAt: null },
        data: { cancelRequestedAt: now },
      });
      if (requested.count) {
        await this.runEvents.append(runId, 'agent.status', { status: 'CANCEL_REQUESTED' });
        return { runId, status: 'RUNNING', cancellationRequested: true };
      }
      run = await findOwnedRun();
      if (!run) throw new NotFoundException('Run not found');
      if (run.task?.status === 'RUNNING' && run.task.cancelRequestedAt) {
        return { runId, status: 'RUNNING', cancellationRequested: true };
      }
    }
    return { runId, status: run.status, cancellationRequested: false };
  }

  async get(ownerUserId: string, runId: string) {
    const run = await this.prisma.aiV2Run.findFirst({
      where: { id: runId, conversation: { ownerUserId, deletedAt: null } },
      select: {
        id: true,
        status: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        errorCode: true,
        budgetReservation: {select: {actualUsd:true,modelCalls:true,status:true}},
        correlationId: true,
        conversationId: true,
        task: {
          select: { id: true, status: true, currentStage: true, attempt: true },
        },
        messages: {
          where: { role: 'ASSISTANT' },
          orderBy: { sequence: 'desc' },
          take: 1,
          select: { content: true, status: true, createdAt: true },
        },
      },
    });
    if (!run) throw new NotFoundException('Run not found');
    if (run.messages.length) await this.authorization.assertPermissions(ownerUserId, [], run.conversationId, runId);
    return {
      id: run.id,
      status: run.status,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      errorCode: run.errorCode,
      ...(run.budgetReservation ? {meter: {calls: run.budgetReservation.modelCalls,
        cost: run.budgetReservation.status === 'SETTLED' ? run.budgetReservation.actualUsd.toString() : null}} : {}),
      correlationId: run.correlationId,
      task: run.task,
      response: run.messages[0]?.content ?? null,
    };
  }

  async events(
    ownerUserId: string,
    runId: string,
    lastEventId?: string,
  ): Promise<Observable<MessageEvent>> {
    const run = await this.prisma.aiV2Run.findFirst({
      where: { id: runId, conversation: { ownerUserId, deletedAt: null } },
      select: { id: true, conversationId: true },
    });
    if (!run) throw new NotFoundException('Run not found');

    const initialCursor = lastEventId ? Number(lastEventId) : 0;
    if (!Number.isSafeInteger(initialCursor) || initialCursor < 0) {
      throw new BadRequestException('Invalid Last-Event-ID');
    }

    return new Observable<MessageEvent>((subscriber) => {
      let cursor = initialCursor;
      let previous = '';
      let authorizedUntil = 0;
      const sendPreview = () => {
        if (stopped || subscriber.closed || Date.now() >= authorizedUntil) return;
        const text = previews.get(runId) ?? '';
        if (previous !== text) {
          subscriber.next({type:'answer.preview',data:{runId,text}});
          previous = text;
        }
      };
      let polling = false;
      let stopped = false;

      const poll = async () => {
        if (polling || stopped || subscriber.closed) return;
        polling = true;
        try {
          await this.authorization.assertPermissions(ownerUserId, [], run.conversationId, runId);
          const events = await this.prisma.aiV2RunEvent.findMany({
            where: { runId, run: { conversation: { ownerUserId, deletedAt: null } },
              sequence: { gt: cursor }, eventType: { not: 'agent.model_usage' } },
            orderBy: { sequence: 'asc' },
            take: 100,
          });
          authorizedUntil = Date.now()+500;
          sendPreview();
          for (const event of events) {
            cursor = event.sequence;
            subscriber.next({
              id: String(event.sequence),
              type: event.eventType,
              data: {
                runId,
                sequence: event.sequence,
                type: event.eventType,
                timestamp: event.createdAt.toISOString(),
                data: event.safePayload,
              },
            });
          }
        } catch {
          subscriber.error(new Error('AI event stream unavailable'));
        } finally {
          polling = false;
        }
      };

      const previewTimer = setInterval(sendPreview, 80);
      const timer = setInterval(() => void poll(), 500);
      void poll();
      return () => {
        stopped = true;
        clearInterval(previewTimer);
        clearInterval(timer);
      };
    });
  }
}
