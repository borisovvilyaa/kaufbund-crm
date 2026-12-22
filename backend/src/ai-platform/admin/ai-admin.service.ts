import { summarizeRunDiagnostics } from './ai-run-diagnostics.js';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiToolRegistryService } from '../tools/ai-tool-registry.service.js';
import { AiBusinessToolsService } from '../tools/ai-business-tools.service.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';

@Injectable()
export class AiAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly businessTools: AiBusinessToolsService,
    private readonly availability: AiPlatformAvailabilityService,
    @Optional() private readonly registry?: AiToolRegistryService,
  ) {}

  async overview(ownerUserId: string) {
    // This endpoint is restricted to OWNER/CTO + explicit ai.manage by the
    // API guard. It exposes aggregate operational counts only, in accordance
    // with D-04; it does not expose employee or conversation identifiers.
    void ownerUserId;
    const [runs, tasks, tools, evaluations, errorCategories] = await Promise.all([
      this.prisma.aiV2Run.count(),
      this.prisma.aiV2Task.count(),
      this.prisma.aiV2ToolDefinition.count({ where: { enabled: true } }),
      this.prisma.aiV2EvaluationRun.count({
        where: { results: { some: { evaluationCase: { synthetic: true } } } },
      }),
      this.prisma.aiV2Run.groupBy({
        by: ['errorCode'],
        where: { errorCode: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const byStatus = await this.prisma.aiV2Task.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return {
      runs,
      tasks,
      enabledTools: tools,
      evaluationRuns: evaluations,
      taskStatuses: Object.fromEntries(
        byStatus.map((item) => [item.status, item._count._all]),
      ),
      providerErrors: Object.fromEntries(errorCategories.map((item) => [item.errorCode ?? 'UNKNOWN', item._count._all])),
      provider: {
        externalEnabled: this.availability.externalProviderPayloadsAllowed(),
        note: 'Real business-data egress remains blocked until provider project, DPA/terms, model, region, account retention and runtime switches are verified.',
      },
      dataScope: 'company-aggregate-no-identifiers',
    };
  }

  async tools() {
    const definitions = await this.prisma.aiV2ToolDefinition.findMany({
      orderBy: [{ name: 'asc' }, { version: 'desc' }],
      distinct: ['name'],
      include: {
        permissions: { include: { permission: { select: { code: true } } } },
      },
    });
    const handlers = new Map(
      this.businessTools
        .createHandlers()
        .map((handler) => [handler.key, handler]),
    );
    return {
      items: definitions.map((tool) => {
        const handler = this.registry?.registeredHandler(tool.handlerKey) ?? handlers.get(tool.handlerKey);
        const requiredPermissions = new Set([
          ...tool.permissions.map(({ permission }) => permission.code),
          ...(handler?.requiredPermissions ?? []),
        ]);
        return {
          id: tool.id,
          version: tool.version,
          name: tool.name,
          description: handler?.description,
          inputSchema: handler?.inputSchema ?? tool.inputSchema,
          outputSchema: tool.outputSchema,
          risk: tool.risk,
          outputFields: tool.outputFields,
          enabled: tool.enabled,
          requiredPermissions: [...requiredPermissions],
          conditionalPermissions: handler?.conditionalPermissions ?? [],
        };
      }),
    };
  }

  async setToolEnabled(actorUserId: string, name: string, enabled: boolean) {
    const current = await this.prisma.aiV2ToolDefinition.findFirst({
      where: { name },
      orderBy: { version: 'desc' },
      include: { permissions: { select: { permissionId: true } } },
    });
    if (!current) throw new NotFoundException('AI tool not found');
    if (current.enabled === enabled)
      return { name, version: current.version, enabled };

    const version = current.version + 1;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.aiV2ToolDefinition.updateMany({
          where: {
            id: current.id,
            version: current.version,
            enabled: current.enabled,
          },
          data: { enabled: false },
        });
        await tx.aiV2ToolDefinition.create({
          data: {
            id: current.id,
            version,
            name: current.name,
            inputSchema: current.inputSchema as Prisma.InputJsonValue,
            outputSchema: current.outputSchema as Prisma.InputJsonValue,
            risk: current.risk,
            outputFields: current.outputFields as Prisma.InputJsonValue,
            handlerKey: current.handlerKey,
            enabled,
            createdById: actorUserId,
            permissions: {
              create: current.permissions.map(({ permissionId }) => ({
                permissionId,
              })),
            },
          },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: enabled ? 'ai.tool.enable' : 'ai.tool.disable',
            entityType: 'AiV2ToolDefinition',
            entityId: current.id,
            metadata: { name: current.name, version, enabled },
          },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Tool configuration changed; refresh and retry',
        );
      }
      throw error;
    }
    return { name: current.name, version, enabled };
  }

  async instructionVersions() {
    return this.prisma.aiV2InstructionVersion.findMany({
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        content: true,
        status: true,
        createdById: true,
        createdAt: true,
        publishedAt: true,
      },
    });
  }

  async createInstructionDraft(actorUserId: string, content: string) {
    const latest = await this.prisma.aiV2InstructionVersion.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const draft = await tx.aiV2InstructionVersion.create({
          data: {
            version,
            content: content.trim(),
            status: 'DRAFT',
            createdById: actorUserId,
          },
          select: { id: true, version: true, status: true, createdAt: true },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'ai.instruction.draft.create',
            entityType: 'AiV2InstructionVersion',
            entityId: draft.id,
            metadata: { version },
          },
        });
        return draft;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Instruction version changed; refresh and retry',
        );
      }
      throw error;
    }
  }

  async policyVersions() {
    return this.prisma.aiV2PolicyVersion.findMany({
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        config: true,
        status: true,
        createdById: true,
        createdAt: true,
        activeAt: true,
        retiredAt: true,
      },
    });
  }

  async createPolicyDraft(
    actorUserId: string,
    config: Record<string, unknown>,
  ) {
    this.assertSafePolicyConfig(config);
    const latest = await this.prisma.aiV2PolicyVersion.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const draft = await tx.aiV2PolicyVersion.create({
          data: {
            version,
            config: config as Prisma.InputJsonValue,
            status: 'DRAFT',
            createdById: actorUserId,
          },
          select: { id: true, version: true, status: true, createdAt: true },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'ai.policy.draft.create',
            entityType: 'AiV2PolicyVersion',
            entityId: draft.id,
            metadata: { version },
          },
        });
        return draft;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Policy version changed; refresh and retry',
        );
      }
      throw error;
    }
  }

  async providers() {
    return {
      externalEnabled: this.availability.externalProviderPayloadsAllowed(),
      payloadsPermitted: this.availability.externalProviderPayloadsAllowed(),
      items: await this.prisma.aiV2ProviderConfig.findMany({
        orderBy: [
          { providerType: 'asc' },
          { modelAlias: 'asc' },
          { version: 'desc' },
        ],
        select: {
          id: true,
          providerType: true,
          modelAlias: true,
          enabled: true,
          version: true,
          updatedAt: true,
        },
      }),
      note: 'V2 uses the backend OpenAI Responses adapter when configured. Real business-data egress remains fail-closed pending retention approval; credentials are not exposed here.',
    };
  }

  async approvals(ownerUserId: string) {
    const [tool, items] = await Promise.all([
      this.prisma.aiV2ToolDefinition.findFirst({
        where: { name: 'prepare_draft_order', enabled: true },
        select: { id: true },
      }),
      this.prisma.aiV2Approval.findMany({
        where: { requestedByUserId: ownerUserId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          runId: true,
          status: true,
          payloadHash: true,
          version: true,
          expiresAt: true,
          decidedAt: true,
          createdAt: true,
        },
      }),
    ]);
    return {
      gateBEnabled: this.availability.gateBEnabled() && Boolean(tool),
      items,
    };
  }

  private assertSafePolicyConfig(config: Record<string, unknown>) {
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(config);
    } catch {
      throw new ConflictException('Policy config must be JSON serializable');
    }
    if (typeof serialized !== 'string')
      throw new ConflictException('Policy config must be JSON serializable');
    if (serialized.length > 16_384)
      throw new ConflictException('Policy config is too large');
    const visit = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (
          /secret|credential|token|password|api[_-]?key|authorization|endpoint|baseurl/i.test(
            key,
          )
        ) {
          throw new ConflictException(
            `Policy config cannot contain sensitive key: ${key}`,
          );
        }
        visit(child);
      }
    };
    visit(config);
  }

  async tasks(ownerUserId: string, limit = 50) {
    const rows = await this.prisma.aiV2Task.findMany({
      where: { run: { actorUserId: ownerUserId } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
      select: {
        id: true,
        runId: true,
        status: true,
        currentStage: true,
        attempt: true,
        availableAt: true,
        leaseUntil: true,
        createdAt: true,
        finishedAt: true,
      },
    });
    return { items: rows };
  }

  async runs(ownerUserId: string, limit = 50) {
    const rows = await this.prisma.aiV2Run.findMany({
      where: { actorUserId: ownerUserId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
      select: {
        id: true,
        conversationId: true,
        status: true,
        correlationId: true,
        providerAlias: true,
        modelAlias: true,
        createdAt: true,
        finishedAt: true,
        errorCode: true,
        task: {
          select: { id: true, status: true, currentStage: true, attempt: true },
        },
      },
    });
    return { items: rows };
  }

  async trace(ownerUserId: string, runId: string) {
    const run = await this.prisma.aiV2Run.findFirst({
      where: { id: runId, actorUserId: ownerUserId },
      select: {
        id: true,
        status: true,
        correlationId: true,
        providerAlias: true,
        modelAlias: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        events: { orderBy: { sequence: 'asc' } },
        toolExecutions: {
          orderBy: { createdAt: 'asc' },
          include: { tool: { select: { name: true, version: true } } },
        },
      },
    });
    if (!run) throw new NotFoundException('Run not found');
    return { ...run, diagnostics: summarizeRunDiagnostics(run.events, run.startedAt, run.finishedAt) };
  }

  async evaluations(ownerUserId: string) {
    void ownerUserId;
    const [cases, runs] = await Promise.all([
      this.prisma.aiV2EvaluationCase.findMany({
        where: { synthetic: true },
        orderBy: [{ suite: 'asc' }, { version: 'desc' }],
        select: {
          id: true,
          suite: true,
          version: true,
          synthetic: true,
          createdAt: true,
        },
      }),
      this.prisma.aiV2EvaluationRun.findMany({
        where: { results: { some: { evaluationCase: { synthetic: true } } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          suite: true,
          providerAlias: true,
          modelAlias: true,
          status: true,
          createdAt: true,
          finishedAt: true,
          _count: {
            select: {
              results: { where: { evaluationCase: { synthetic: true } } },
            },
          },
        },
      }),
    ]);
    return { cases, runs };
  }

  async createRetentionHold(
    ownerUserId: string,
    input: { conversationId: string; reasonCode: string; expiresAt?: string },
  ) {
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) {
      throw new BadRequestException('Retention hold expiry must be in the future');
    }
    const conversation = await this.prisma.aiV2Conversation.findUnique({
      where: { id: input.conversationId },
      select: { id: true },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.aiV2RetentionHold.create({
          data: {
            conversationId: input.conversationId,
            reasonCode: input.reasonCode,
            expiresAt,
            createdByUserId: ownerUserId,
          },
        });
        await tx.aiV2RetentionEvent.create({
          data: {
            action: 'RETENTION_HOLD_CREATED',
            counts: { holdsCreated: 1 },
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An active retention hold already exists');
      }
      throw error;
    }
    return { held: true };
  }

  async releaseRetentionHold(ownerUserId: string, conversationId: string) {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const released = await tx.aiV2RetentionHold.updateMany({
        where: {
          conversationId,
          isActive: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: {
          isActive: false,
          releasedByUserId: ownerUserId,
          releasedAt: now,
        },
      });
      if (released.count) {
        await tx.aiV2RetentionEvent.create({
          data: {
            action: 'RETENTION_HOLD_RELEASED',
            counts: { holdsReleased: released.count },
            expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          },
        });
      }
      return released.count;
    });
    return { released: result > 0 };
  }
}
