import { packageGrams } from '../../products/product-weight.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { PermissionCode } from '../../common/constants/permissions.js';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { AiRunEventService } from '../observability/ai-run-event.service.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';
import { AiToolRegistryService } from './ai-tool-registry.service.js';
import { canonicalJson } from './ai-canonical-json.js';
import type { AiToolInput, AiToolOutput } from './ai-tool.types.js';
import {
  AI_PAGINATED_TOOL_NAMES,
  AiToolContractError,
  assertJsonSchema,
  assertToolOutput,
} from './ai-json-schema.js';

const MAX_EXECUTION_STEPS = 40;
const MAX_DELEGATED_SEQUENCE = 100000;

export type AiDelegatedToolScope = {
  toolNames: readonly string[];
  grants: readonly string[];
  workingObjectKeys: readonly string[];
};

@Injectable()
export class AiToolExecutorService {
  constructor(
    private readonly registry: AiToolRegistryService,
    private readonly authorization: AiAuthorizationService,
    private readonly events: AiRunEventService,
    private readonly prisma: PrismaService,
    @Optional() private readonly availability?: AiPlatformAvailabilityService,
    @Optional() private readonly runtimeSettings?: AiRuntimeSettingsService,
  ) {}

  async execute(args: {
    runId: string;
    taskId: string;
    userId: string;
    name: string;
    input: unknown;
    sequence: number;
    delegation?: AiDelegatedToolScope;
  }): Promise<{ output: AiToolOutput; executionId: string }> {
    if (
      !Number.isInteger(args.sequence) ||
      args.sequence < 1 ||
      args.sequence > (args.delegation ? MAX_DELEGATED_SEQUENCE : MAX_EXECUTION_STEPS)
    ) {
      throw new BadRequestException('AI tool execution step limit exceeded');
    }
    const { definition, handler } = await this.registry.getEnabled(args.name);
    const confirmedWrite = handler.executionMode === 'CONFIRMED_WRITE';
    const writes = definition.risk !== 'READ' &&
      !(definition.risk === 'STATE' && handler.executionMode === 'CONVERSATION_STATE');
    if (writes && (
      (args.name !== 'prepare_draft_order' && !(definition.risk === 'WRITE' &&
        (handler.executionMode === 'DIRECT_WRITE' || confirmedWrite))) ||
      !this.availability?.gateBEnabled() ||
      (await this.runtimeSettings?.get())?.confirmationPolicy === 'writes_disabled'
    )) throw new ServiceUnavailableException('AI_WRITE_TOOL_DISABLED');
    if (args.delegation && (
      args.name === 'read_attachment' || !args.delegation.toolNames.includes(args.name) ||
      (definition.risk !== 'READ' && !(args.name === 'working_objects' && handler.executionMode === 'CONVERSATION_STATE'))
    )) throw new ForbiddenException('AI delegated tool is outside its scope');
    if (!args.name.startsWith('crm_')) assertJsonSchema(args.input, handler.inputSchema, 'Tool input');
    const input: AiToolInput = handler.validate(args.input);
    const previewItems = confirmedWrite
      ? (Array.isArray(input.items) ? input.items as AiToolInput[] : [input])
      : [];
    if (args.name === 'crm_create_products') {
      for (const row of previewItems) {
        if (row.weightGrams != null || typeof row.name !== 'string') continue;
        const grams = packageGrams(row.name);
        if (grams) row.weightGrams = grams;
      }
    }
    const required = new Set<PermissionCode>([
      ...definition.permissions.map(
        ({ permission }) => permission.code as PermissionCode,
      ),
      ...handler.requiredPermissions,
      ...(handler.additionalPermissions?.(input) ?? []),
    ]);

    // A fresh DB read, including explicit role/user grants, is required at the
    // tool boundary. It intentionally ignores global OWNER/CTO bypass.
    const currentGrants = await this.authorization.assertPermissions(args.userId, [
      ...required,
    ]);
    if (args.delegation && (
      [...required].some((grant) => !args.delegation!.grants.includes(grant)) ||
      (args.name === 'working_objects' && (
        input.action === 'list' || typeof input.key !== 'string' || !args.delegation.workingObjectKeys.includes(input.key)
      ))
    )) throw new ForbiddenException('AI delegated input is outside its scope');
    const grants = args.delegation
      ? currentGrants.filter((grant) => args.delegation!.grants.includes(grant))
      : currentGrants;
    await this.authorization.recordRunPermissions(args.runId, grants);
    const normalizedInput = canonicalJson(
      (handler.executionMode === 'CONVERSATION_STATE' && input.action !== 'write') || (args.delegation && definition.risk === 'READ')
        ? { input, sequence: args.sequence }
        : input,
    );
    const inputHash = createHash('sha256')
      .update(normalizedInput)
      .digest('hex');
    const idempotencyKey = `${args.runId}:${definition.id}:${definition.version}:${inputHash}`;
    if (idempotencyKey.length > 180)
      throw new BadRequestException('Tool idempotency key is too long');

    let step = await this.findStep(args.taskId, idempotencyKey);
    if (!step) {
      step = await this.createStep(
        args,
        definition.id,
        definition.version,
        idempotencyKey,
      );
    }

    let execution = await this.findExecution(args.runId, idempotencyKey);
    if (
      execution?.status === 'SUCCEEDED' &&
      (handler.executionMode !== 'CONVERSATION_STATE' || input.action === 'write') &&
      execution.outputSafe &&
      !(
        AI_PAGINATED_TOOL_NAMES.has(args.name) &&
        !(execution.outputSafe as { completeness?: unknown }).completeness
      )
    ) {
      try {
        assertToolOutput(execution.outputSafe, args.name);
        return {
          output: execution.outputSafe as unknown as AiToolOutput,
          executionId: execution.id,
        };
      } catch (error) {
        // A deployed contract can become stricter while a read execution is
        // cached. Re-run the same idempotent read and replace its safe output.
        if (!(error instanceof AiToolContractError)) throw error;
      }
    }
    if (!execution) {
      execution = await this.createExecution(
        args.runId,
        step.id,
        definition.id,
        definition.version,
        confirmedWrite ? JSON.stringify({ itemCount: previewItems.length }) : normalizedInput,
        idempotencyKey,
      );
    } else {
      await this.events.append(args.runId, 'tool.recovered', {
        tool: args.name,
        status: 'RETRYING_READ',
      });
    }

    const startedAt = Date.now();
    await this.events.append(args.runId, 'tool.started', {
      tool: args.name,
      ...(confirmedWrite ? { itemCount: previewItems.length } : { input }),
    });

    try {
      let output: AiToolOutput = confirmedWrite
        ? { kind: args.name === 'append_draft_order_note' ? 'orders' : 'help', items: [], summary: 'CRM changes are pending requester approval.' }
        : handler.executionMode || args.name === 'read_attachment'
          ? await handler.execute(input, args.userId, grants, { runId: args.runId, executionId: execution.id })
          : await handler.execute(input, args.userId, grants);
      assertToolOutput(output, args.name);
      const finishedAt = new Date();
      const proposal = output.analysis?.draftProposal as { blockedReason?: string | null } | undefined;
      if (confirmedWrite) {
        const calculated = await handler.previewConfirmed?.(input, { role: '', permissions: grants });
        output = await this.persistApproval({
          executionId: execution.id, taskStepId: step.id, runId: args.runId, userId: args.userId,
          output, startedAt, finishedAt,
        }, args.name, { input, ...(calculated ? { calculated } : {}) }, { tool: args.name, items: calculated ?? previewItems });
      } else if (args.name === 'prepare_draft_order' && !proposal?.blockedReason) {
        output = await this.persistDraftApproval({
          executionId: execution.id,
          taskStepId: step.id,
          runId: args.runId,
          userId: args.userId,
          input,
          output,
          startedAt,
          finishedAt,
        });
      } else {
        await this.updateExecution(execution.id, step.id, output, startedAt, finishedAt);
      }
      assertToolOutput(output, args.name);
      await this.events.append(args.runId, 'tool.completed', {
        tool: args.name,
        output: confirmedWrite || args.name === 'read_attachment' ? { kind: output.kind, summary: output.summary }
          : args.name === 'get_order'
            ? { ...output, items: output.items.map(({ internalNotes: _note, ...fields }) => fields) }
            : output,
      });
      return { output, executionId: execution.id };
    } catch (error) {
      const errorCode = this.errorCode(error);
      await this.failExecution(execution.id, step.id, errorCode);
      await this.events.append(args.runId, 'tool.failed', {
        tool: args.name,
        errorCode,
      });
      if (
        error instanceof ForbiddenException ||
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      throw new Error(`AI tool failed: ${errorCode}`);
    }
  }

  private async persistDraftApproval(args: {
    executionId: string;
    taskStepId: string;
    runId: string;
    userId: string;
    input: AiToolInput;
    output: AiToolOutput;
    startedAt: number;
    finishedAt: Date;
  }): Promise<AiToolOutput> {
    if (!this.availability?.gateBEnabled()) {
      throw new ServiceUnavailableException('AI_WRITE_TOOL_DISABLED');
    }
    const requestedItems = args.input.items;
    if (!Array.isArray(requestedItems) || !requestedItems.length || !args.input.clientId) {
      throw new BadRequestException('Draft-order approval facts are incomplete');
    }
    const proposalItems = args.output.items.map((item) => {
      if (
        typeof item.id !== 'string' ||
        typeof item.unitPrice !== 'string' ||
        typeof item.availableQuantity !== 'number'
      ) {
        throw new BadRequestException('Draft-order proposal facts are incomplete');
      }
      return {
        id: item.id, unitPrice: item.unitPrice, availableQuantity: item.availableQuantity,
        ...(typeof item.currency === 'string' ? { currency: item.currency } : {}),
      };
    });
    if (proposalItems.length !== requestedItems.length) {
      throw new BadRequestException('Draft-order proposal does not match requested lines');
    }
    const payloadSnapshot = {
      clientId: String(args.input.clientId),
      items: requestedItems.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          throw new BadRequestException('Draft-order request line is invalid');
        }
        const line = item as Record<string, unknown>;
        if (typeof line.productId !== 'string' || !Number.isInteger(line.quantity)) {
          throw new BadRequestException('Draft-order request line is invalid');
        }
        return { productId: line.productId, quantity: Number(line.quantity) };
      }),
      proposalItems,
      ...(typeof args.input.internalNotes === 'string' ? { internalNotes: args.input.internalNotes } : {}),
      ...(typeof args.input.budgetAmount === 'number' ? {
        budgetAmount: args.input.budgetAmount,
        budgetCurrency: args.input.budgetCurrency,
      } : {}),
    };
    return this.persistApproval(args, 'prepare_draft_order', payloadSnapshot);
  }

  private async persistApproval(
    args: { executionId: string; taskStepId: string; runId: string; userId: string;
      output: AiToolOutput; startedAt: number; finishedAt: Date },
    toolName: string,
    payloadSnapshot: Record<string, unknown>,
    preview?: NonNullable<AiToolOutput['approval']>['preview'],
  ): Promise<AiToolOutput> {
    const payloadHash = createHash('sha256')
      .update(canonicalJson(payloadSnapshot))
      .digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const approvalId = randomUUID();
    const output: AiToolOutput = {
      ...args.output,
      approval: {
        id: approvalId,
        status: 'PENDING',
        version: 0,
        payloadHash,
        expiresAt: expiresAt.toISOString(),
        ...(preview ? { preview } : {}),
      },
    };
    assertToolOutput(output, toolName);
    return this.prisma.$transaction(async (tx) => {
      const create = {

          id: approvalId,
          runId: args.runId,
          toolExecutionId: args.executionId,
          requestedByUserId: args.userId,
          status: 'PENDING',
          payloadHash,
          payloadSnapshot: payloadSnapshot as unknown as Prisma.InputJsonValue,
          expiresAt,
      };
      const select = { id: true, status: true, version: true, payloadHash: true, expiresAt: true } as const;
      const approval = preview
        ? await tx.aiV2Approval.upsert({
          where: { toolExecutionId: args.executionId }, create, update: {}, select,
        })
        : await tx.aiV2Approval.create({ data: create, select });
      if (preview && approval.id !== approvalId) {
        const previous = await tx.aiV2ToolExecution.findUnique({ where: { id: args.executionId } });
        assertToolOutput(previous?.outputSafe, toolName);
        return previous!.outputSafe as unknown as AiToolOutput;
      }
      if (approval.id !== approvalId || approval.version !== 0) {
        throw new ServiceUnavailableException('AI_APPROVAL_PERSISTENCE_CONFLICT');
      }
      await tx.aiV2ToolExecution.update({
        where: { id: args.executionId },
        data: {
          status: 'SUCCEEDED',
          outputSafe: output as unknown as Prisma.InputJsonValue,
          durationMs: Math.max(0, args.finishedAt.getTime() - args.startedAt),
          finishedAt: args.finishedAt,
        },
      });
      await tx.aiV2TaskStep.update({
        where: { id: args.taskStepId },
        data: { status: 'SUCCEEDED', finishedAt: args.finishedAt },
      });
      return output;
    });
  }

  private async findStep(taskId: string, idempotencyKey: string) {
    return this.prisma.aiV2TaskStep.findFirst({
      where: { taskId, idempotencyKey },
    });
  }

  private async createStep(
    args: { taskId: string; name: string; sequence: number },
    plannedToolId: string,
    plannedToolVersion: number,
    idempotencyKey: string,
  ) {
    const prisma = this.prisma;
    try {
      return await prisma.aiV2TaskStep.create({
        data: {
          taskId: args.taskId,
          stepKey: `tool:${args.name}:${idempotencyKey.slice(-16)}`,
          sequence: args.sequence,
          plannedToolId,
          plannedToolVersion,
          idempotencyKey,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.findStep(args.taskId, idempotencyKey);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async findExecution(runId: string, idempotencyKey: string) {
    return this.prisma.aiV2ToolExecution.findUnique({
      where: { runId_idempotencyKey: { runId, idempotencyKey } },
    });
  }

  private async createExecution(
    runId: string,
    taskStepId: string,
    toolId: string,
    toolVersion: number,
    inputSafe: string,
    idempotencyKey: string,
  ) {
    const prisma = this.prisma;
    try {
      return await prisma.aiV2ToolExecution.create({
        data: {
          runId,
          taskStepId,
          toolId,
          toolVersion,
          inputSafe: JSON.parse(inputSafe) as object,
          idempotencyKey,
          status: 'RUNNING',
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.findExecution(runId, idempotencyKey);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async updateExecution(
    executionId: string,
    taskStepId: string,
    output: AiToolOutput,
    startedAt: number,
    finishedAt: Date,
  ) {
    const prisma = this.prisma;
    await prisma.$transaction([
      prisma.aiV2ToolExecution.update({
        where: { id: executionId },
        data: {
          status: 'SUCCEEDED',
          outputSafe: output as unknown as Prisma.InputJsonValue,
          durationMs: Math.max(0, finishedAt.getTime() - startedAt),
          finishedAt,
        },
      }),
      prisma.aiV2TaskStep.update({
        where: { id: taskStepId },
        data: { status: 'SUCCEEDED', finishedAt },
      }),
    ]);
  }

  private async failExecution(
    executionId: string,
    taskStepId: string,
    errorCode: string,
  ) {
    const prisma = this.prisma;
    await prisma.$transaction([
      prisma.aiV2ToolExecution.update({
        where: { id: executionId },
        data: { status: 'FAILED', errorCode, finishedAt: new Date() },
      }),
      prisma.aiV2TaskStep.update({
        where: { id: taskStepId },
        data: { status: 'FAILED', finishedAt: new Date() },
      }),
    ]);
  }

  private errorCode(error: unknown) {
    if (error instanceof AiToolContractError) return 'INVALID_OUTPUT';
    if (error instanceof ForbiddenException) return 'PERMISSION_DENIED';
    if (error instanceof BadRequestException) return 'INVALID_INPUT';
    if (error instanceof NotFoundException) return 'NOT_FOUND';
    return 'DOMAIN_UNAVAILABLE';
  }

}
