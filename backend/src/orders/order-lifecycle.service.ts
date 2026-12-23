import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementType, OrderStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { hasFullAdminAccess, PERMISSIONS } from '../common/constants/permissions.js';
import type { UpdateOrderOperationsDto } from './dto/update-order-operations.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ALLOWED_TRANSITIONS, ORDER_CLIENT, ORDER_CREATOR } from './order-service.shared.js';

export class OrderLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async findOne(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        client: ORDER_CLIENT,
        items: true,
        createdBy: ORDER_CREATOR,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  async updateStatus(id: string, status: OrderStatus, actor: AuthUser) {
    const order = await this.findOne(id);
    const allowed = ALLOWED_TRANSITIONS[order.status];
    if (!allowed.includes(status)) {
      throw new BadRequestException({
        code: 'INVALID_ORDER_TRANSITION',
        message: `Cannot transition from ${order.status} to ${status}`,
      });
    }

    if (status === OrderStatus.CONFIRMED) {
      this.requireConfirmPermission(actor);
      return this.confirmOrder(order.id, actor.id);
    }

    if (status === OrderStatus.CANCELLED) {
      if (
        !actor.permissions.includes(PERMISSIONS.ORDERS_CANCEL) &&
        !hasFullAdminAccess(actor.role)
      ) {
        throw new ForbiddenException('Missing orders.cancel permission');
      }
      return this.cancelOrder(order.id, actor.id);
    }

    if (status === OrderStatus.COMPLETED) {
      return this.completeOrder(id, actor, false);
    }

    throw new BadRequestException('Unsupported status transition');
  }

  async completeOrder(id: string, actor: AuthUser, allowDraft = true) {
    const order = await this.findOne(id);
    if (allowDraft && order.status === OrderStatus.DRAFT) {
      this.requireConfirmPermission(actor);
      return this.confirmOrder(id, actor.id, OrderStatus.COMPLETED);
    }
    if (order.status === OrderStatus.COMPLETED) return order;
    if (!ALLOWED_TRANSITIONS[order.status].includes(OrderStatus.COMPLETED)) {
      throw new BadRequestException(`Cannot transition from ${order.status} to COMPLETED`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id, status: OrderStatus.CONFIRMED },
        data: { status: OrderStatus.COMPLETED, updatedById: actor.id },
      });
      const result = await tx.order.findUnique({
        where: { id },
        include: { items: true, client: ORDER_CLIENT },
      });
      if (!result || result.status !== OrderStatus.COMPLETED) {
        throw new ConflictException('Order changed during this operation');
      }
      if (updated.count) {
        await this.audit.log({
          userId: actor.id, action: 'order.complete', entityType: 'Order', entityId: id,
        }, tx);
      }
      return result;
    });
  }

  private requireConfirmPermission(actor: AuthUser) {
    if (
      !actor.permissions.includes(PERMISSIONS.ORDERS_CONFIRM) &&
      !hasFullAdminAccess(actor.role)
    ) {
      throw new ForbiddenException('Missing orders.confirm permission');
    }
  }

  async appendDraftNote(orderId: string, note: string, actorId: string, executionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: { id: true, orderNumber: true, status: true, internalNotes: true, updatedAt: true },
      });
      if (!order) throw new NotFoundException('Order not found');
      const action = 'order.operations.note.append';
      const previous = await tx.auditLog.findFirst({
        where: { userId: actorId, action, entityId: orderId, metadata: { path: ['executionId'], equals: executionId } },
        select: { id: true },
      });
      if (previous) return { id: order.id, orderNumber: order.orderNumber, status: order.status, noteAdded: true };
      if (order.status !== OrderStatus.DRAFT) throw new BadRequestException('Only draft orders can receive notes through AI');
      const internalNotes = [order.internalNotes, note].filter(Boolean).join('\n');
      if (internalNotes.length > 4000) throw new BadRequestException('Combined internal notes would exceed 4000 characters');
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: OrderStatus.DRAFT, updatedAt: order.updatedAt, internalNotes: order.internalNotes },
        data: { internalNotes, updatedById: actorId },
      });
      if (!updated.count) throw new ConflictException('Order changed during this operation');
      await this.audit.log({
        userId: actorId, action, entityType: 'Order', entityId: orderId,
        metadata: { fields: ['internalNotes'], executionId },
      }, tx);
      return { id: order.id, orderNumber: order.orderNumber, status: order.status, noteAdded: true };
    });
  }

  async updateOperations(
    id: string,
    dto: UpdateOrderOperationsDto,
    actor: AuthUser,
  ) {
    const order = await this.findOne(id);
    if (dto.expectedUpdatedAt && Date.parse(dto.expectedUpdatedAt) !== order.updatedAt.getTime()) {
      throw new ConflictException('This order changed since you opened it. Reload before saving.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id, updatedAt: order.updatedAt },
        data: {
          customerPoNumber:
            dto.customerPoNumber === undefined
              ? undefined
              : dto.customerPoNumber?.trim() || null,
          paymentTerms:
            dto.paymentTerms === undefined
              ? undefined
              : dto.paymentTerms?.trim() || null,
          requestedDeliveryDate:
            dto.requestedDeliveryDate === undefined
              ? undefined
              : dto.requestedDeliveryDate
                ? new Date(
                    `${dto.requestedDeliveryDate.slice(0, 10)}T00:00:00.000Z`,
                  )
                : null,
          internalNotes:
            dto.internalNotes === undefined
              ? undefined
              : dto.internalNotes?.trim() || null,
          updatedById: actor.id,
        },
      });
      if (!updated.count) throw new ConflictException('Order changed during this operation');
      await this.audit.log({
        userId: actor.id,
        action: 'order.operations.update',
        entityType: 'Order',
        entityId: id,
        metadata: { fields: Object.keys(dto).filter(field => field !== 'expectedUpdatedAt') },
      }, tx);
      return tx.order.findUniqueOrThrow({
        where: { id },
        include: { client: ORDER_CLIENT, items: true, createdBy: ORDER_CREATOR },
      });
    });
  }

  private async confirmOrder(
    orderId: string,
    actorId: string,
    target: OrderStatus = OrderStatus.CONFIRMED,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, client: { select: { type: true } } },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (target === OrderStatus.COMPLETED && order.status === OrderStatus.COMPLETED) {
        return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, client: ORDER_CLIENT } });
      }
      if (order.status !== OrderStatus.DRAFT) {
        throw new BadRequestException('Only DRAFT orders can be confirmed');
      }
      if (order.client.type !== 'BUSINESS') {
        throw new BadRequestException(
          'Retail orders are disabled and cannot be confirmed.',
        );
      }
      if (order.inventoryDeducted) {
        throw new BadRequestException(
          'Inventory already deducted for this order',
        );
      }

      for (const item of [...order.items].sort((a, b) => (a.productId ?? '').localeCompare(b.productId ?? ''))) {
        if (!item.productId) {
          throw new BadRequestException(
            `Product ${item.sku} was deleted from the catalog. Remove it from this draft before confirming the order.`,
          );
        }
        const inventory = await tx.inventory.findUnique({
          where: { productId: item.productId },
        });
        if (!inventory) {
          throw new BadRequestException(
            `No inventory record for product ${item.sku}`,
          );
        }
        if (inventory.quantity < item.quantity) {
          throw new BadRequestException({
            code: 'INSUFFICIENT_STOCK',
            message: `Insufficient stock for ${item.sku}: available ${inventory.quantity}, required ${item.quantity}`,
          });
        }

        const quantityBefore = inventory.quantity;
        const quantityAfter = quantityBefore - item.quantity;
        const updated = await tx.inventory.updateMany({
          where: { productId: item.productId, quantity: quantityBefore },
          data: { quantity: quantityAfter },
        });
        if (updated.count !== 1) {
          throw new ConflictException('Concurrent stock update detected, please retry');
        }

        await tx.inventoryMovement.create({
          data: {
            productId: item.productId,
            type: InventoryMovementType.ORDER_DEDUCT,
            quantityChange: -item.quantity,
            quantityBefore,
            quantityAfter,
            reason: `Order ${order.orderNumber} confirmed`,
            referenceType: 'ORDER',
            referenceId: order.id,
            createdById: actorId,
          },
        });
      }

      const updated = await tx.order.updateMany({
        where: { id: orderId, status: order.status, updatedAt: order.updatedAt },
        data: {
          status: target,
          inventoryDeducted: true,
          updatedById: actorId,
        },
      });
      if (!updated.count) throw new ConflictException('Order changed during this operation');
      await this.audit.log({
        userId: actorId,
        action: 'order.confirm',
        entityType: 'Order',
        entityId: orderId,
        metadata: { orderNumber: order.orderNumber },
      }, tx);
      if (target === OrderStatus.COMPLETED) {
        await this.audit.log({
          userId: actorId, action: 'order.complete', entityType: 'Order', entityId: orderId,
        }, tx);
      }
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, client: ORDER_CLIENT } });
    });
  }

  private async cancelOrder(orderId: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (
        order.status !== OrderStatus.DRAFT &&
        order.status !== OrderStatus.CONFIRMED
      ) {
        throw new BadRequestException(
          `Cannot cancel order in status ${order.status}`,
        );
      }

      // Return stock only once for previously confirmed (deducted) orders.
      if (order.inventoryDeducted && !order.inventoryReturned) {
        for (const item of [...order.items].sort((a, b) => (a.productId ?? '').localeCompare(b.productId ?? ''))) {
          // A deleted catalog product has no inventory to restore to.
          if (!item.productId) continue;
          const inventory = await tx.inventory.findUnique({
            where: { productId: item.productId },
          });
          if (!inventory) {
            throw new BadRequestException(
              `No inventory record for product ${item.sku}`,
            );
          }

          const quantityBefore = inventory.quantity;
          const quantityAfter = quantityBefore + item.quantity;
          const updated = await tx.inventory.updateMany({
            where: { productId: item.productId, quantity: quantityBefore },
            data: { quantity: quantityAfter },
          });
          if (updated.count !== 1) {
            throw new ConflictException('Concurrent stock update detected, please retry');
          }

          await tx.inventoryMovement.create({
            data: {
              productId: item.productId,
              type: InventoryMovementType.ORDER_RETURN,
              quantityChange: item.quantity,
              quantityBefore,
              quantityAfter,
              reason: `Order ${order.orderNumber} cancelled`,
              referenceType: 'ORDER',
              referenceId: order.id,
              createdById: actorId,
            },
          });
        }
      }

      const updated = await tx.order.updateMany({
        where: { id: orderId, status: order.status, updatedAt: order.updatedAt },
        data: {
          status: OrderStatus.CANCELLED,
          inventoryReturned:
            order.inventoryDeducted && !order.inventoryReturned
              ? true
              : order.inventoryReturned,
          updatedById: actorId,
        },
      });
      if (!updated.count) throw new ConflictException('Order changed during this operation');
      const result = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true, client: ORDER_CLIENT },
      });
      await this.audit.log({
        userId: actorId,
        action: 'order.cancel',
        entityType: 'Order',
        entityId: orderId,
        metadata: {
          orderNumber: result.orderNumber,
          stockReturned: result.inventoryReturned,
        },
      }, tx);
      return result;
    });
  }

}
