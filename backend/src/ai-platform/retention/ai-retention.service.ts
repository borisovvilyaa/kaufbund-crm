import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

const BATCH_SIZE = 100;
const MAX_SCHEDULED_BATCHES = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_TERMINAL = ['COMPLETED', 'FAILED', 'CANCELLED'] as const;
const TASK_PENDING = ['QUEUED', 'RETRY_WAIT', 'RECOVERY_PENDING'] as const;

type RetentionCounts = {
  staleTasksTerminated: number;
  runEventsRedacted: number;
  toolSnapshotsRedacted: number;
  sdkSessionsPurged: number;
  tasksPurged: number;
  runsPurged: number;
  conversationsPurged: number;
  evaluationRunsPurged: number;
  retentionEventsPurged: number;
  budgetReservationsSettled: number;
  budgetReservationsPurged: number;
  protectedConversations: number;
  hasMore: boolean;
};

@Injectable()
export class AiRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiRetentionService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    if (
      !this.config.get<boolean>('aiPlatformV2.retentionWorkerEnabled', false) ||
      !this.config.get<boolean>('aiPlatformV2.retentionApproved', false)
    ) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runScheduledCleanup();
    }, 5 * 60 * 1000);
    this.timer.unref?.();
    void this.runScheduledCleanup();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runCleanup(dryRun: boolean, automatic = false) {
    if (this.running) {
      return { busy: true, counts: this.emptyCounts() };
    }
    if (
      !dryRun &&
      (!this.config.get<boolean>('aiPlatformV2.retentionApproved', false) ||
        (automatic && !this.config.get<boolean>('aiPlatformV2.retentionWorkerEnabled', false)))
    ) {
      throw new ServiceUnavailableException('AI_RETENTION_CLEANUP_DISABLED');
    }

    this.running = true;
    try {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
      const ninetyDaysAgo = new Date(now.getTime() - 90 * DAY_MS);
      const oneDayAgo = new Date(now.getTime() - DAY_MS);
      const counts = this.emptyCounts();

      const staleTasks = await this.prisma.aiV2Task.findMany({
        where: {
          createdAt: { lte: sevenDaysAgo },
          OR: [
            {
              status: { in: [...TASK_PENDING] },
              OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
            },
            // A running task older than the approved seven-day maximum is cancelled
            // even if a buggy worker keeps renewing its lease. The worker's
            // cancellation poll aborts provider work; unknown billing stays held.
            { status: 'RUNNING' },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true, runId: true, status: true, version: true },
      });
      counts.staleTasksTerminated = staleTasks.length;
      if (!dryRun) {
        for (const task of staleTasks) {
          const result = await this.prisma.aiV2Task.updateMany({
            where: {
              id: task.id,
              version: task.version,
              status: task.status,
              createdAt: { lte: sevenDaysAgo },
              ...(task.status === 'RUNNING'
                ? {}
                : { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] }),
            },
            data: {
              status: 'FAILED',
              currentStage: 'RETENTION_EXPIRED',
              cancelRequestedAt: now,
              finishedAt: now,
              leaseOwner: null,
              leaseUntil: null,
              heartbeatAt: null,
              version: { increment: 1 },
            },
          });
          if (result.count) {
            await this.prisma.aiV2Run.updateMany({
              where: { id: task.runId, status: { in: ['QUEUED', 'RUNNING', 'RETRY_WAIT'] } },
              data: { status: 'FAILED', finishedAt: now, errorCode: 'AI_TASK_MAX_AGE' },
            });
            await this.prisma.aiV2Conversation.updateMany({
              where: { activeRunId: task.runId },
              data: { activeRunId: null, status: 'ACTIVE', version: { increment: 1 } },
            });
          }
        }
      }

      const expiredSessions = await this.prisma.aiV2SdkSession.findMany({
        where: { expiresAt: { lte: now }, conversation: { activeRunId: null } },
        orderBy: { expiresAt: 'asc' },
        take: BATCH_SIZE,
        select: { conversationId: true },
      });
      counts.sdkSessionsPurged = dryRun ? expiredSessions.length : (await this.prisma.aiV2SdkSession.deleteMany({
        where: {
          conversationId: { in: expiredSessions.map(({ conversationId }) => conversationId) },
          expiresAt: { lte: now }, conversation: { activeRunId: null },
        },
      })).count;

      const oldEvents = await this.prisma.aiV2RunEvent.findMany({
        where: { contentRedacted: false, createdAt: { lte: sevenDaysAgo }, run: { status: { in: [...RUN_TERMINAL] } } },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.runEventsRedacted = oldEvents.length;
      if (!dryRun && oldEvents.length) {
        const redacted = await this.prisma.aiV2RunEvent.updateMany({
          where: { id: { in: oldEvents.map(({ id }) => id) }, contentRedacted: false, createdAt: { lte: sevenDaysAgo } },
          data: { safePayload: { retentionRedacted: true }, contentRedacted: true },
        });
        counts.runEventsRedacted = redacted.count;
      }

      const oldExecutions = await this.prisma.aiV2ToolExecution.findMany({
        where: { contentRedacted: false, createdAt: { lte: sevenDaysAgo }, run: { status: { in: [...RUN_TERMINAL] } } },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.toolSnapshotsRedacted = oldExecutions.length;
      if (!dryRun && oldExecutions.length) {
        const redacted = await this.prisma.aiV2ToolExecution.updateMany({
          where: { id: { in: oldExecutions.map(({ id }) => id) }, contentRedacted: false, createdAt: { lte: sevenDaysAgo } },
          data: {
            inputSafe: { retentionRedacted: true },
            outputSafe: Prisma.DbNull,
            errorCode: null,
            contentRedacted: true,
          },
        });
        counts.toolSnapshotsRedacted = redacted.count;
      }

      const oldTasks = await this.prisma.aiV2Task.findMany({
        where: { status: { in: [...RUN_TERMINAL] }, finishedAt: { lte: thirtyDaysAgo } },
        orderBy: { finishedAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.tasksPurged = oldTasks.length;
      if (!dryRun && oldTasks.length) {
        const deleted = await this.prisma.aiV2Task.deleteMany({
          where: { id: { in: oldTasks.map(({ id }) => id) }, finishedAt: { lte: thirtyDaysAgo } },
        });
        counts.tasksPurged = deleted.count;
      }

      const oldRuns = await this.prisma.aiV2Run.findMany({
        where: {
          status: { in: [...RUN_TERMINAL] },
          finishedAt: { lte: thirtyDaysAgo },
          approvals: {
            none: {
              OR: [
                { status: 'OUTCOME_UNKNOWN' },
                { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              ],
            },
          },
        },
        orderBy: { finishedAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.runsPurged = oldRuns.length;
      if (!dryRun && oldRuns.length) {
        const deleted = await this.prisma.aiV2Run.deleteMany({
          where: { id: { in: oldRuns.map(({ id }) => id) }, status: { in: [...RUN_TERMINAL] }, finishedAt: { lte: thirtyDaysAgo } },
        });
        counts.runsPurged = deleted.count;
      }

      const conversations = await this.prisma.aiV2Conversation.findMany({
        where: {
          OR: [
            { deletedAt: { lte: oneDayAgo } },
            { expiresAt: { lte: now } },
            { lastMessageAt: { lte: thirtyDaysAgo } },
          ],
          activeRunId: null,
          retentionHolds: {
            none: {
              isActive: true,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
          },
        },
        orderBy: [{ deletedAt: 'asc' }, { lastMessageAt: 'asc' }],
        take: BATCH_SIZE,
        select: { id: true, deletedAt: true },
      });
      counts.protectedConversations = 0;
      for (const candidate of conversations) {
        const deletedByRequest = candidate.deletedAt !== null && candidate.deletedAt <= oneDayAgo;
        if (dryRun) {
          const protectedTask = await this.prisma.aiV2Task.findFirst({
            where: {
              run: { conversationId: candidate.id },
              OR: [
                { status: { in: [...TASK_PENDING, 'RUNNING'] }, leaseUntil: null },
                { status: { in: [...TASK_PENDING, 'RUNNING'] }, leaseUntil: { gt: now } },
              ],
            },
            select: { id: true },
          });
          const protectedApproval = await this.prisma.aiV2Approval.findFirst({
            where: {
              run: { conversationId: candidate.id },
              OR: [
                { status: 'OUTCOME_UNKNOWN' },
                { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              ],
            },
            select: { id: true },
          });
          const protectedHold = await this.prisma.aiV2RetentionHold.findFirst({
            where: {
              conversationId: candidate.id,
              isActive: true,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { id: true },
          });
          if (protectedTask || protectedApproval || protectedHold) {
            counts.protectedConversations += 1;
            continue;
          }
          counts.conversationsPurged += 1;
          continue;
        }
        const result = await this.prisma.$transaction(async (tx) => {
          const protectedTask = await tx.aiV2Task.findFirst({
            where: {
              run: { conversationId: candidate.id },
              OR: [
                { status: { in: [...TASK_PENDING, 'RUNNING'] }, leaseUntil: null },
                { status: { in: [...TASK_PENDING, 'RUNNING'] }, leaseUntil: { gt: now } },
              ],
            },
            select: { id: true },
          });
          const protectedApproval = await tx.aiV2Approval.findFirst({
            where: {
              run: { conversationId: candidate.id },
              OR: [
                { status: 'OUTCOME_UNKNOWN' },
                { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              ],
            },
            select: { id: true },
          });
          const activeHold = await tx.aiV2RetentionHold.findFirst({
            where: {
              conversationId: candidate.id,
              isActive: true,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { id: true },
          });
          if (protectedTask || protectedApproval || activeHold) return 'PROTECTED';
          const deleted = await tx.aiV2Conversation.deleteMany({
            where: {
              id: candidate.id,
              activeRunId: null,
              ...(deletedByRequest
                ? { deletedAt: { lte: oneDayAgo } }
                : { deletedAt: null, OR: [{ expiresAt: { lte: now } }, { lastMessageAt: { lte: thirtyDaysAgo } }] }),
              retentionHolds: {
                none: {
                  isActive: true,
                  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                },
              },
            },
          });
          return deleted.count ? 'DELETED' : 'SKIPPED';
        });
        if (result === 'DELETED') counts.conversationsPurged += 1;
        else if (result === 'PROTECTED') counts.protectedConversations += 1;
      }

      const oldEvaluationRuns = await this.prisma.aiV2EvaluationRun.findMany({
        where: {
          createdAt: { lte: ninetyDaysAgo },
          results: {
            some: { evaluationCase: { synthetic: true } },
            none: { evaluationCase: { synthetic: false } },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.evaluationRunsPurged = oldEvaluationRuns.length;
      if (!dryRun && oldEvaluationRuns.length) {
        const deleted = await this.prisma.aiV2EvaluationRun.deleteMany({
          where: { id: { in: oldEvaluationRuns.map(({ id }) => id) }, createdAt: { lte: ninetyDaysAgo } },
        });
        counts.evaluationRunsPurged = deleted.count;
      }

      const oldRetentionEvents = await this.prisma.aiV2RetentionEvent.findMany({
        where: { expiresAt: { lte: now } },
        orderBy: { expiresAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.retentionEventsPurged = oldRetentionEvents.length;
      if (!dryRun && oldRetentionEvents.length) {
        await this.prisma.aiV2RetentionEvent.deleteMany({ where: { id: { in: oldRetentionEvents.map(({ id }) => id) }, expiresAt: { lte: now } } });
      }

      const staleReservations = await this.prisma.aiV2BudgetReservation.findMany({
        where: { status: 'RESERVED', updatedAt: { lte: thirtyDaysAgo } },
        orderBy: { updatedAt: 'asc' },
        take: BATCH_SIZE,
        select: {
          id: true, runId: true, reservedUsd: true, dailyWindowId: true,
          monthlyWindowId: true, userWindowId: true,
          run: { select: { status: true, finishedAt: true } },
        },
      });
      const releasableReservations = staleReservations.filter((reservation) =>
        reservation.runId === null || (
          reservation.run && reservation.run.finishedAt &&
          RUN_TERMINAL.includes(reservation.run.status as (typeof RUN_TERMINAL)[number]) &&
          reservation.run.finishedAt <= thirtyDaysAgo
        ),
      );
      counts.budgetReservationsSettled = releasableReservations.length;
      if (!dryRun) {
        for (const reservation of releasableReservations) {
          await this.prisma.$transaction(async (tx) => {
            const settled = await tx.aiV2BudgetReservation.updateMany({
              where: { id: reservation.id, status: 'RESERVED', updatedAt: { lte: thirtyDaysAgo } },
              data: { status: 'SETTLED', reservedUsd: 0, settledAt: now },
            });
            if (!settled.count) return;
            const release = reservation.reservedUsd;
            for (const windowId of [reservation.dailyWindowId, reservation.monthlyWindowId, reservation.userWindowId].filter((id): id is string => Boolean(id))) {
              await tx.aiV2BudgetWindow.update({ where: { id: windowId }, data: { reservedUsd: { decrement: release } } });
            }
          });
        }
      }

      const oldDetachedReservations = await this.prisma.aiV2BudgetReservation.findMany({
        where: { runId: null, status: 'SETTLED', updatedAt: { lte: thirtyDaysAgo } },
        orderBy: { updatedAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });
      counts.budgetReservationsPurged = oldDetachedReservations.length;
      if (!dryRun && oldDetachedReservations.length) {
        await this.prisma.aiV2BudgetReservation.deleteMany({
          where: { id: { in: oldDetachedReservations.map(({ id }) => id) }, runId: null, status: 'SETTLED', updatedAt: { lte: thirtyDaysAgo } },
        });
      }

      counts.hasMore =
        staleTasks.length === BATCH_SIZE ||
        expiredSessions.length === BATCH_SIZE ||
        oldEvents.length === BATCH_SIZE ||
        oldExecutions.length === BATCH_SIZE ||
        oldTasks.length === BATCH_SIZE ||
        oldRuns.length === BATCH_SIZE ||
        conversations.length === BATCH_SIZE ||
        oldEvaluationRuns.length === BATCH_SIZE ||
        oldRetentionEvents.length === BATCH_SIZE;
      counts.hasMore ||= staleReservations.length === BATCH_SIZE || oldDetachedReservations.length === BATCH_SIZE;

      if (!dryRun) {
        await this.prisma.aiV2RetentionEvent.create({
          data: {
            action: 'RETENTION_CLEANUP',
            counts: counts as unknown as Prisma.InputJsonValue,
            dryRun: false,
            expiresAt: new Date(now.getTime() + 30 * DAY_MS),
          },
        });
      }
      return { busy: false, dryRun, counts };
    } finally {
      this.running = false;
    }
  }

  private async runScheduledCleanup() {
    for (let batch = 0; batch < MAX_SCHEDULED_BATCHES; batch += 1) {
      try {
        const result = await this.runCleanup(false, true);
        if (!result.counts.hasMore) return;
      } catch {
        // Do not log record IDs, user text, or database/provider payloads.
        this.logger.error('AI retention cleanup failed; next scheduled pass will retry');
        return;
      }
    }
    this.logger.warn('AI retention cleanup reached its bounded pass limit; more records remain for the next pass');
  }

  async dryRun() {
    const result = await this.runCleanup(true);
    await this.prisma.aiV2RetentionEvent.create({
      data: {
        action: 'RETENTION_DRY_RUN',
        counts: result.counts as unknown as Prisma.InputJsonValue,
        dryRun: true,
        expiresAt: new Date(Date.now() + 30 * DAY_MS),
      },
    });
    return result;
  }

  async recentEvents() {
    return this.prisma.aiV2RetentionEvent.findMany({
      where: { expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, action: true, counts: true, dryRun: true, createdAt: true },
    });
  }

  private emptyCounts(): RetentionCounts {
    return {
      staleTasksTerminated: 0,
      runEventsRedacted: 0,
      toolSnapshotsRedacted: 0,
      sdkSessionsPurged: 0,
      tasksPurged: 0,
      runsPurged: 0,
      conversationsPurged: 0,
      evaluationRunsPurged: 0,
      retentionEventsPurged: 0,
      budgetReservationsSettled: 0,
      budgetReservationsPurged: 0,
      protectedConversations: 0,
      hasMore: false,
    };
  }
}
