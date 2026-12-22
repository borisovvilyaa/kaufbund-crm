import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuthService } from '../../auth/auth.service.js';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { AiRunEventService } from '../observability/ai-run-event.service.js';
import { AiOrchestratorService } from '../orchestration/ai-orchestrator.service.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';

const LEASE_MS = 30_000;
const HEARTBEAT_MS = 8_000;

@Injectable()
export class AiTaskWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiTaskWorkerService.name);
  private readonly workerId = `${process.pid}:${randomUUID()}`;
  private timer?: NodeJS.Timeout;
  private busy = false;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly authorization: AiAuthorizationService,
    private readonly orchestrator: AiOrchestratorService,
    private readonly events: AiRunEventService,
    private readonly availability: AiPlatformAvailabilityService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.poll(), 500);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
  }

  async poll() {
    if (this.busy || this.stopping) return;
    if (!this.availability.isEnabled()) return;
    this.busy = true;
    try {
      await this.recoverExpiredLease();
      const claimed = await this.claimOne();
      if (claimed) await this.processClaimed(claimed);
    } catch (error) {
      this.logger.error({
        event: 'ai_worker_poll_failed',
        category: error instanceof Error ? error.name : 'Unknown',
      });
    } finally {
      this.busy = false;
    }
  }

  private async claimOne() {
    const candidate = await this.prisma.aiV2Task.findFirst({
      where: {
        status: { in: ['QUEUED', 'RETRY_WAIT', 'RECOVERY_PENDING'] },
        availableAt: { lte: new Date() },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
      },
      orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, runId: true, version: true, attempt: true },
    });
    if (!candidate) return null;

    const now = new Date();
    const leaseUntil = new Date(now.getTime() + LEASE_MS);
    const update = await this.prisma.aiV2Task.updateMany({
      where: {
        id: candidate.id,
        version: candidate.version,
        status: { in: ['QUEUED', 'RETRY_WAIT', 'RECOVERY_PENDING'] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      },
      data: {
        status: 'RUNNING',
        leaseOwner: this.workerId,
        leaseUntil,
        heartbeatAt: now,
        attempt: { increment: 1 },
        version: { increment: 1 },
      },
    });
    if (!update.count) return null;

    const task = await this.prisma.aiV2Task.findUnique({
      where: { id: candidate.id },
      select: { id: true, runId: true, version: true, attempt: true },
    });
    if (!task) return null;
    return { ...task, leaseOwner: this.workerId };
  }

  private async processClaimed(task: {
    id: string;
    runId: string;
    version: number;
    attempt: number;
    leaseOwner: string;
  }) {
    const run = await this.prisma.aiV2Run.findUnique({
      where: { id: task.runId },
      select: { actorUserId: true, conversationId: true, status: true },
    });
    if (!run) return;

    const freshUser = await this.auth.validateUserById(run.actorUserId);
    if (!freshUser?.isActive || freshUser.accountType === 'BUSINESS') {
      await this.failWithoutExecution(task, 'ACTOR_INACTIVE');
      return;
    }
    try {
      await this.authorization.assertPermissions(run.actorUserId, [
        PERMISSIONS.AI_USE,
      ]);
    } catch {
      await this.failWithoutExecution(task, 'AI_PERMISSION_REVOKED');
      return;
    }

    const heartbeat = setInterval(
      () => void this.heartbeat(task.id, task.leaseOwner),
      HEARTBEAT_MS,
    );
    heartbeat.unref?.();
    try {
      if (run.status === 'QUEUED' || run.status === 'RETRY_WAIT') {
        const started = await this.prisma.aiV2Run.updateMany({
          where: { id: task.runId, status: { in: ['QUEUED', 'RETRY_WAIT'] } },
          data: {
            status: 'RUNNING',
            startedAt: new Date(),
            version: { increment: 1 },
          },
        });
        if (started.count) {
          await this.events.append(task.runId, 'task.updated', {
            taskId: task.id,
            status: 'RUNNING',
            stage: 'UNDERSTAND',
          });
        }
      }
      await this.orchestrator.processTask(
        task.id,
        task.leaseOwner,
        task.version,
      );
    } catch (error) {
      await this.orchestrator.failOrRetry({
        taskId: task.id,
        runId: task.runId,
        conversationId: run.conversationId,
        leaseOwner: task.leaseOwner,
        leaseVersion: task.version,
        error,
        attempt: task.attempt,
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async heartbeat(taskId: string, leaseOwner: string) {
    const now = new Date();
    await this.prisma.aiV2Task.updateMany({
      where: { id: taskId, status: 'RUNNING', leaseOwner },
      data: {
        heartbeatAt: now,
        leaseUntil: new Date(now.getTime() + LEASE_MS),
      },
    });
  }

  private async recoverExpiredLease() {
    const now = new Date();
    const expired = await this.prisma.aiV2Task.findMany({
      where: {
        status: 'RUNNING',
        leaseUntil: { lt: now },
      },
      select: { id: true, runId: true, version: true },
      take: 20,
    });
    for (const task of expired) {
      const recovered = await this.prisma.aiV2Task.updateMany({
        where: {
          id: task.id,
          status: 'RUNNING',
          version: task.version,
          leaseUntil: { lt: now },
        },
        data: {
          status: 'RECOVERY_PENDING',
          leaseOwner: null,
          leaseUntil: null,
          heartbeatAt: null,
          availableAt: now,
          version: { increment: 1 },
        },
      });
      if (recovered.count) {
        await this.events.append(task.runId, 'task.updated', {
          taskId: task.id,
          status: 'RECOVERY_PENDING',
        });
      }
    }
  }

  private async failWithoutExecution(
    task: {
      id: string;
      runId: string;
      version: number;
      leaseOwner: string;
    },
    code: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.aiV2Task.updateMany({
        where: {
          id: task.id,
          status: 'RUNNING',
          leaseOwner: task.leaseOwner,
          version: task.version,
        },
        data: {
          status: 'FAILED',
          leaseOwner: null,
          leaseUntil: null,
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!changed.count) return;
      await tx.aiV2Run.update({
        where: { id: task.runId },
        data: {
          status: 'FAILED',
          errorCode: code,
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      const conversation = await tx.aiV2Conversation.findFirst({
        where: { activeRunId: task.runId },
        select: { id: true },
      });
      if (conversation) {
        await tx.aiV2Conversation.updateMany({
          where: { id: conversation.id, activeRunId: task.runId },
          data: { activeRunId: null, version: { increment: 1 } },
        });
      }
      const run = await tx.aiV2Run.findUniqueOrThrow({
        where: { id: task.runId },
        select: { nextEventSequence: true },
      });
      await tx.aiV2Run.update({
        where: { id: task.runId },
        data: { nextEventSequence: { increment: 1 } },
      });
      await tx.aiV2RunEvent.create({
        data: {
          runId: task.runId,
          sequence: run.nextEventSequence,
          eventType: 'error',
          safePayload: { taskId: task.id, code },
        },
      });
    });
  }
}
