import {readBatch,type ReversePatch} from './ai-reverse-patch.js';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ClientType, Prisma } from '@prisma/client';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { AuthService } from '../../auth/auth.service.js';
import { PERMISSIONS, type PermissionCode } from '../../common/constants/permissions.js';
import { OrdersService } from '../../orders/orders.service.js';
import { PricingService } from '../../pricing/pricing.service.js';
import { ProductsService } from '../../products/products.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import type { ApproveDraftOrderDto } from '../dto/approve-draft-order.dto.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';
import { AiFinancialControlService } from '../finance/ai-financial-control.service.js';
import { AiToolRegistryService } from '../tools/ai-tool-registry.service.js';
import { assertToolOutput } from '../tools/ai-json-schema.js';
import { canonicalJson } from '../tools/ai-canonical-json.js';

const REQUIRED = [
  PERMISSIONS.ORDERS_CREATE,
  PERMISSIONS.CLIENTS_READ,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.PRODUCTS_READ,
  PERMISSIONS.PRICING_READ,
  PERMISSIONS.INVENTORY_READ,
] as const;

@Injectable()
export class AiApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly authorization: AiAuthorizationService,
    private readonly orders: OrdersService,
    private readonly products: ProductsService,
    private readonly pricing: PricingService,
    private readonly availability: AiPlatformAvailabilityService,
    @Optional() private readonly registry?: AiToolRegistryService,
    @Optional() private readonly runtimeSettings?: AiRuntimeSettingsService,
    @Optional() private readonly finance?: AiFinancialControlService,
  ) {}

  async approve(
    approvalId: string,
    userId: string,
    decision: ApproveDraftOrderDto,
  ) {
    const approval = await this.prisma.aiV2Approval.findFirst({
      where: { id: approvalId, requestedByUserId: userId },
      include: { execution: { include: { tool: true } } },
    });
    if (!approval) throw new NotFoundException('Approval not found');
    if (approval.execution.tool.name.startsWith('crm_') || approval.execution.tool.name === 'append_draft_order_note') {
      return this.approveCrm(approvalId, userId, decision);
    }
    const retryingDecision =
      approval.decidedByUserId === userId &&
      ['APPROVED', 'OUTCOME_UNKNOWN'].includes(approval.status) &&
      decision.version === approval.version - 1;
    if (
      (decision.version !== approval.version && !retryingDecision) ||
      decision.payloadHash !== approval.payloadHash
    ) {
      throw new ConflictException(
        'This approval card is stale; reload the proposal',
      );
    }
    if (approval.decidedByUserId && approval.decidedByUserId !== userId) {
      throw new ForbiddenException('Only the requester can approve this draft');
    }
    if (!['PENDING', 'APPROVED', 'OUTCOME_UNKNOWN'].includes(approval.status)) {
      throw new ConflictException(`Approval is ${approval.status}`);
    }
    if (
      approval.status === 'PENDING' &&
      approval.expiresAt &&
      approval.expiresAt <= new Date()
    ) {
      await this.prisma.aiV2Approval.updateMany({
        where: {
          id: approval.id,
          status: 'PENDING',
          version: approval.version,
        },
        data: { status: 'EXPIRED', version: { increment: 1 } },
      });
      throw new ConflictException('Approval has expired');
    }

    const snapshot = approval.payloadSnapshot as Record<string, unknown>;
    const hash = createHash('sha256')
      .update(canonicalJson(snapshot))
      .digest('hex');
    if (
      hash !== approval.payloadHash &&
      createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') !==
        approval.payloadHash
    ) {
      throw new ConflictException('Proposal changed after it was presented');
    }
    const actor = await this.auth.validateUserById(userId);
    if (!actor?.isActive || actor.accountType === 'BUSINESS') {
      throw new ForbiddenException('Active admin user is required');
    }
    await this.authorization.assertPermissions(userId, [...REQUIRED]);

    const idempotencyKey = `ai-v2-approval:${approval.id}`;
    if (
      approval.status === 'APPROVED' ||
      approval.status === 'OUTCOME_UNKNOWN'
    ) {
      const existing = await this.orders.findAssistantOrder(
        idempotencyKey,
        userId,
      );
      if (existing) {
        await this.prisma.$transaction([
          this.prisma.aiV2Approval.updateMany({
            where: { id: approval.id, status: 'OUTCOME_UNKNOWN' },
            data: { status: 'APPROVED' },
          }),
          this.prisma.aiV2ToolExecution.update({
            where: { id: approval.toolExecutionId },
            data: {
              status: 'SUCCEEDED',
              outputSafe: this.orderResult(
                existing,
                approval.id,
              ) as unknown as Prisma.InputJsonValue,
              errorCode: null,
              finishedAt: new Date(),
            },
          }),
        ]);
        return this.orderResult(existing, approval.id);
      }
    }
    if (
      !this.availability.gateBEnabled() ||
      (await this.runtimeSettings?.get())?.confirmationPolicy === 'writes_disabled' ||
      approval.execution.tool.name !== 'prepare_draft_order' ||
      !approval.execution.tool.enabled
    ) {
      throw new ConflictException(
        'Draft-order approval or tool execution is disabled by deployment policy',
      );
    }
    try {
      await this.assertFactsUnchanged(snapshot);
    } catch (error) {
      if (error instanceof ConflictException) {
        await this.prisma.aiV2Approval.updateMany({
          where: { id: approval.id, status: 'PENDING', version: approval.version },
          data: { status: 'FAILED', version: { increment: 1 } },
        });
      }
      throw error;
    }

    if (approval.status === 'PENDING') {
      const claimed = await this.prisma.$transaction(async (tx) => {
        const result = await tx.aiV2Approval.updateMany({
          where: {
            id: approval.id,
            requestedByUserId: userId,
            status: 'PENDING',
            version: approval.version,
            ...(approval.expiresAt ? { expiresAt: { gt: new Date() } } : {}),
          },
          data: {
            status: 'APPROVED',
            decidedByUserId: userId,
            decidedAt: new Date(),
            version: { increment: 1 },
          },
        });
        if (result.count) {
          await tx.auditLog.create({
            data: {
              userId,
              action: 'ai.draft_order.approve',
              entityType: 'AiV2Approval',
              entityId: approval.id,
              metadata: {
                version: decision.version,
                payloadHash: decision.payloadHash,
              },
            },
          });
        }
        return result;
      });
      if (!claimed.count)
        throw new ConflictException('Approval was already handled');
    }

    const existing = await this.orders.findAssistantOrder(
      idempotencyKey,
      userId,
    );
    if (existing) return this.orderResult(existing, approval.id);

    const dto = {
      clientId: String(snapshot.clientId),
      ...(typeof snapshot.internalNotes === 'string' ? { internalNotes: snapshot.internalNotes } : {}),
      items: (
        snapshot.items as Array<{ productId: string; quantity: number }>
      ).map(({ productId, quantity }) => ({ productId, quantity })),
    };
    try {
      const order = await this.orders.createFromAssistant(
        dto,
        actor as AuthUser,
        idempotencyKey,
      );
      await this.prisma.aiV2ToolExecution.update({
        where: { id: approval.toolExecutionId },
        data: {
          status: 'SUCCEEDED',
          outputSafe: this.orderResult(
            order,
            approval.id,
          ) as unknown as Prisma.InputJsonValue,
          finishedAt: new Date(),
        },
      });
      return this.orderResult(order, approval.id);
    } catch (error) {
      const reconciled = await this.orders.findAssistantOrder(
        idempotencyKey,
        userId,
      );
      if (reconciled) return this.orderResult(reconciled, approval.id);
      await this.prisma.aiV2Approval.updateMany({
        where: { id: approval.id, status: 'APPROVED' },
        data: { status: 'OUTCOME_UNKNOWN' },
      });
      await this.prisma.aiV2ToolExecution.update({
        where: { id: approval.toolExecutionId },
        data: { status: 'OUTCOME_UNKNOWN', errorCode: 'ORDER_WRITE_UNKNOWN' },
      });
      throw new ServiceUnavailableException(
        'Order result is being reconciled. Retry this approval to check the same idempotent operation.',
        { cause: error },
      );
    }
  }

  undo(id:string,userId:string,decision:ApproveDraftOrderDto){
    return this.approveCrm(id,userId,decision,true);
  }

  private async approveCrm(
    approvalId: string,
    userId: string,
    decision: ApproveDraftOrderDto,
    undo = false,
  ) {
    try {
      return await this.prisma.runBusinessTransaction(async (tx) => {
        const approval = await tx.aiV2Approval.findFirst({
          where: { id: approvalId, requestedByUserId: userId },
          include: {
            execution: { include: { tool: true } },
            run: { select: { conversationId: true, status: true, conversation: { select: { deletedAt: true } } } },
          },
        });
        if (!approval) throw new NotFoundException('Approval not found');
        const toolName = approval.execution.tool.name;
        const snapshot = approval.payloadSnapshot as Record<string, unknown> | null;
        if (!snapshot?.input || decision.payloadHash !== approval.payloadHash ||
            createHash('sha256').update(canonicalJson(snapshot)).digest('hex') !== approval.payloadHash) {
          throw new ConflictException('This approval card is stale. Reload the proposal.');
        }
        if(approval.revertedAt) {
          if(undo) return {approvalId,reverted:true};
          throw new ConflictException('This batch was undone.');
        }
        const patch=approval.reversePatch as unknown as ReversePatch|null;
        if(undo){
          if(!patch || approval.status!=='APPROVED'||approval.execution.status!=='SUCCEEDED'||approval.decidedByUserId!==userId||
             approval.version!==decision.version||approval.run.conversation.deletedAt)throw new ConflictException('This change cannot be undone.');
          await this.authorization.assertPermissions(userId,[],approval.run.conversationId,approval.runId);
        }
        if (!undo && approval.status === 'APPROVED' && approval.decidedByUserId === userId &&
            [approval.version, approval.version - 1].includes(decision.version)) {
          if (approval.run.conversation.deletedAt) throw new NotFoundException('Conversation not found');
          await this.authorization.assertPermissions(userId, [], approval.run.conversationId, approval.runId);
          assertToolOutput(approval.execution.outputSafe, toolName);
          return { ...approval.execution.outputSafe, approvalId, status: 'APPROVED' };
        }
        if (!undo && (approval.status !== 'PENDING' || decision.version !== approval.version ||
            !approval.expiresAt || approval.expiresAt <= new Date() ||
            approval.run.status !== 'COMPLETED' || approval.run.conversation.deletedAt)) {
          throw new ConflictException('This CRM proposal is expired, stale or unavailable.');
        }
        const policy = await this.runtimeSettings?.get();
        if (!this.registry || !this.availability.gateBEnabled() ||
            policy?.emergencyShutdown || policy?.confirmationPolicy === 'writes_disabled' ||
            (this.finance && !(await this.finance.isEnabled()))) {
          throw new ServiceUnavailableException('AI_WRITE_TOOL_DISABLED');
        }
        const { definition, handler } = await this.registry.getEnabled(toolName);
        if (definition.id !== approval.execution.toolId || definition.version !== approval.execution.toolVersion ||
            handler.executionMode !== 'CONFIRMED_WRITE' || !handler.executeConfirmed) {
          throw new ConflictException('Tool changed since this proposal. Request a new proposal.');
        }

        const input = handler.validate(undo?{items:patch!.items}:snapshot.input);
        const actor = await this.auth.validateUserById(userId);
        if (!actor?.isActive || actor.accountType === 'BUSINESS') {
          throw new ForbiddenException('Active admin user is required');
        }
        const grants = await this.authorization.assertPermissions(userId, [
          ...definition.permissions.map(({ permission }) => permission.code as PermissionCode),
          ...handler.requiredPermissions,
          ...(handler.additionalPermissions?.(input) ?? []),
        ]);
        await this.authorization.recordRunPermissions(approval.runId, grants);
        if (!undo && snapshot.calculated !== undefined) {
          const latest = await handler.previewConfirmed?.(input, { ...actor, permissions: grants });
          if (!latest || canonicalJson(latest) !== canonicalJson(snapshot.calculated)) {
            throw new ConflictException(toolName === 'crm_delete_products'
              ? 'The product details changed since this proposal. Request a new proposal.'
              : 'Order or pricing changed since this proposal. Request a new proposal.');
          }
        }
        const before=await readBatch(tx,toolName,input);
        if(undo){
          if(!before||before.fingerprint!==patch!.fingerprint)throw new ConflictException('Records changed after approval. No changes were undone.');
          const claimed=await tx.aiV2Approval.updateMany({
            where:{id:approvalId,status:'APPROVED',version:decision.version,revertedAt:null},
            data:{revertedAt:new Date(),reversePatch:Prisma.DbNull,version:{increment:1}},
          });
          if(!claimed.count)throw new ConflictException('This change has already been handled.');
          const reversed=await handler.executeConfirmed(input,{...actor,permissions:grants},approval.toolExecutionId);
          assertToolOutput(reversed,toolName);
          await tx.auditLog.create({data:{userId,action:'ai.crm.undo',entityType:'AiV2Approval',entityId:approvalId,metadata:{tool:toolName,count:reversed.items.length}}});
          return {approvalId,reverted:true};
        }
        const claimed = await tx.aiV2Approval.updateMany({
          where: { id: approvalId, status: 'PENDING', version: decision.version, expiresAt: { gt: new Date() } },
          data: { status: 'APPROVED', decidedAt: new Date(), decidedByUserId: userId, version: { increment: 1 } },
        });
        if (!claimed.count) throw new ConflictException('Approval was already handled');
        const output = await handler.executeConfirmed(input, { ...actor, permissions: grants }, approval.toolExecutionId);
        assertToolOutput(output, toolName);
        if(before){
          const after=await readBatch(tx,toolName,input);
          if(after)await tx.aiV2Approval.update({where:{id:approvalId},data:{reversePatch:{items:before.items,fingerprint:after.fingerprint} as unknown as Prisma.InputJsonValue}});
        }
        await tx.auditLog.create({
          data: {
            userId, action: 'ai.crm.approve', entityType: 'AiV2Approval', entityId: approvalId,
            metadata: { tool: toolName, payloadHash: decision.payloadHash, applied: output.items.map(({ internalNotes: _note, ...fields }) => fields) as unknown as Prisma.InputJsonArray },
          },
        });
        await tx.aiV2ToolExecution.update({
          where: { id: approval.toolExecutionId },
          data: { outputSafe: output as unknown as Prisma.InputJsonValue, status: 'SUCCEEDED', finishedAt: new Date() },
        });
        return { ...output, approvalId, status: 'APPROVED' };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Concurrent CRM change detected. Retry approval to reconcile the same proposal.');
      }
      if (error instanceof ConflictException && /changed since this proposal|Tool changed since this proposal/.test(error.message)) {
        await this.prisma.aiV2Approval.updateMany({
          where: { id: approvalId, requestedByUserId: userId, status: 'PENDING' },
          data: { status: 'FAILED', version: { increment: 1 } },
        });
      }
      throw error;
    }
  }

  async reject(
    approvalId: string,
    userId: string,
    decision: ApproveDraftOrderDto,
  ) {
    const approval = await this.prisma.aiV2Approval.findFirst({
      where: { id: approvalId, requestedByUserId: userId },
    });
    if (!approval) throw new NotFoundException('Approval not found');
    if (
      approval.status !== 'PENDING' ||
      approval.version !== decision.version ||
      approval.payloadHash !== decision.payloadHash
    ) {
      throw new ConflictException('Approval card is stale or already handled');
    }
    if (approval.expiresAt && approval.expiresAt <= new Date()) {
      await this.prisma.aiV2Approval.updateMany({
        where: {
          id: approval.id,
          status: 'PENDING',
          version: approval.version,
        },
        data: { status: 'EXPIRED', version: { increment: 1 } },
      });
      throw new ConflictException('Approval has expired');
    }
    const updated = await this.prisma.aiV2Approval.updateMany({
      where: {
        id: approval.id,
        requestedByUserId: userId,
        status: 'PENDING',
        version: decision.version,
        payloadHash: decision.payloadHash,
      },
      data: {
        status: 'REJECTED',
        decidedByUserId: userId,
        decidedAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (!updated.count)
      throw new ConflictException('Approval was already handled');
    await this.prisma.auditLog.create({
      data: {
        userId,
        action: 'ai.draft_order.reject',
        entityType: 'AiV2Approval',
        entityId: approval.id,
        metadata: {
          version: decision.version,
          payloadHash: decision.payloadHash,
        },
      },
    });
    return { approvalId: approval.id, status: 'REJECTED' };
  }

  private async assertFactsUnchanged(snapshot: Record<string, unknown>) {
    if (
      typeof snapshot.clientId !== 'string' ||
      !Array.isArray(snapshot.items)
    ) {
      throw new ConflictException('Invalid proposal snapshot');
    }
    const proposalItems = snapshot.proposalItems as Array<
      Record<string, unknown>
    >;
    if (
      !Array.isArray(proposalItems) ||
      proposalItems.length !== snapshot.items.length
    ) {
      throw new ConflictException('Invalid proposal line snapshot');
    }
    for (const item of proposalItems) {
      const product = await this.products.findAiReadableOne(String(item.id));
      if (!product.isActive || !product.inventory) {
        throw new ConflictException(
          'Product or inventory facts changed; prepare a new proposal',
        );
      }
      const currentPrice = this.pricing
        .resolveUnitPrice(product as never, ClientType.BUSINESS)
        .toFixed(2);
      if (
        currentPrice !== String(item.unitPrice) ||
        (typeof item.currency === 'string' && item.currency !== product.currency) ||
        product.inventory.quantity !== Number(item.availableQuantity)
      ) {
        throw new ConflictException(
          'Price or stock changed since the proposal; prepare and approve a fresh proposal',
        );
      }
    }
  }

  private orderResult(order: Record<string, unknown>, approvalId: string) {
    const items = Array.isArray(order.items)
      ? (order.items as Array<Record<string, unknown>>)
      : [];
    return {
      approvalId,
      orderId: String(order.id),
      orderNumber: String(order.orderNumber),
      status: String(order.status),
      totalAmount: String(order.totalAmount),
      currency: String(order.currency),
      items: items.map((item) => ({
        productName: String(item.productName),
        sku: String(item.sku),
        quantity: Number(item.quantity),
        unitPrice: String(item.unitPrice),
      })),
    };
  }
}
