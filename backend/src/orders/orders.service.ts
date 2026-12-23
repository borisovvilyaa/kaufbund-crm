import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DiscountType,
  InventoryMovementType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { readDatasetPage, type DatasetQuery } from '../common/dto/dataset-page.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import {
  hasFullAdminAccess,
  PERMISSIONS,
} from '../common/constants/permissions.js';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import { PricingService } from '../pricing/pricing.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateOrderDto,
  OrderItemInputDto,
} from './dto/create-order.dto.js';
import type { OrderQueryDto } from './dto/order-query.dto.js';
import type { UpdateOrderDto } from './dto/update-order.dto.js';
import type { UpdateOrderOperationsDto } from './dto/update-order-operations.dto.js';
import type { BusinessCheckoutDto } from './dto/business-checkout.dto.js';
import { OrderCalculationService } from './order-calculation.service.js';
import { analyzeOrderDataset } from './order-dataset-analytics.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';

import { ORDER_CLIENT, ORDER_CREATOR } from './order-service.shared.js';

@Injectable()
export class OrdersService {
  private readonly lifecycle: OrderLifecycleService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly calc: OrderCalculationService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.lifecycle = new OrderLifecycleService(prisma, audit);
  }

  async create(dto: CreateOrderDto, actor: AuthUser, idempotencyKey?: string) {
    if (!idempotencyKey) return this.createInternal(dto, actor);
    const digest = createHash('sha256').update(JSON.stringify([actor.id, idempotencyKey])).digest('hex');
    const canonical = JSON.stringify(dto, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value,
    );
    const fingerprint = createHash('sha256').update(canonical).digest('hex');
    return this.createWithKey(dto, actor, `admin:${digest}`, fingerprint);
  }

  async createFromAssistant(
    dto: CreateOrderDto,
    actor: AuthUser,
    idempotencyKey: string,
  ) {
    return this.createWithKey(dto, actor, idempotencyKey);
  }

  private async createWithKey(dto: CreateOrderDto, actor: AuthUser, idempotencyKey: string, fingerprint?: string) {
    const existing = await this.prisma.order.findUnique({
      where: { assistantIdempotencyKey: idempotencyKey },
      include: { items: true, client: ORDER_CLIENT },
    });
    if (existing) {
      if (existing.createdById !== actor.id)
        throw new ForbiddenException(
          'The idempotency key belongs to a different order creator.',
        );
      await this.assertRequestFingerprint(existing.id, fingerprint);
      return existing;
    }
    return this.createInternal(dto, actor, idempotencyKey, fingerprint);
  }

  private async assertRequestFingerprint(orderId: string, fingerprint?: string) {
    if (!fingerprint) return;
    const record = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { adminRequestFingerprint: true },
    });
    if (record?.adminRequestFingerprint && record.adminRequestFingerprint !== fingerprint) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
        message: 'This idempotency key was already used with a different order request.',
      });
    }
  }

  async findAssistantOrder(idempotencyKey: string, actorId: string) {
    return this.prisma.order.findFirst({
      where: { assistantIdempotencyKey: idempotencyKey, createdById: actorId },
      include: { items: true, client: ORDER_CLIENT },
    });
  }

  private async createInternal(
    dto: CreateOrderDto,
    actor: AuthUser,
    assistantIdempotencyKey?: string,
    adminRequestFingerprint?: string,
  ) {
    this.assertDiscountPermission(dto, actor);
    if (!dto.items?.length) {
      throw new BadRequestException('Order must contain at least one item');
    }

    const client = await this.prisma.client.findUnique({
      where: { id: dto.clientId },
    });
    if (!client) {
      throw new NotFoundException('Client not found');
    }
    if (!client.isActive) {
      throw new BadRequestException('Cannot create order for inactive client');
    }
    if (client.type !== 'BUSINESS') {
      throw new BadRequestException(
        'Retail orders are disabled. Orders can only be created for business clients.',
      );
    }

    const storeCurrency = this.config
      .getOrThrow<string>('defaultCurrency')
      .toUpperCase();
    const built = await this.buildItems(dto.items, client.type, storeCurrency, client.id);
    const totals = this.calc.calculateOrderTotals(
      built.map((i) => i.lineTotal),
      dto.orderDiscountType,
      dto.orderDiscountValue,
    );

    const hasDiscount =
      !!dto.orderDiscountType || built.some((i) => i.discountType);

    let createdNew = true;
    const order = await this.createWithUniqueOrderNumber(async (orderNumber) => {
      try {
        return await this.prisma.order.create({
          data: {
            orderNumber,
            clientId: client.id,
            status: OrderStatus.DRAFT,
            subtotal: totals.subtotal.toFixed(2),
            orderDiscountType: dto.orderDiscountType ?? null,
            orderDiscountValue: dto.orderDiscountValue
              ? dto.orderDiscountValue
              : null,
            discountAmount: totals.orderDiscountAmount.toFixed(2),
            totalAmount: totals.totalAmount.toFixed(2),
            currency: storeCurrency,
            notes: dto.notes ?? null,
            customerPoNumber: dto.customerPoNumber?.trim() || null,
            paymentTerms: dto.paymentTerms?.trim() || null,
            requestedDeliveryDate: dto.requestedDeliveryDate
              ? new Date(
                  `${dto.requestedDeliveryDate.slice(0, 10)}T00:00:00.000Z`,
                )
              : null,
            internalNotes: dto.internalNotes?.trim() || null,
            discountReason: dto.discountReason ?? null,
            discountAppliedById: hasDiscount ? actor.id : null,
            assistantIdempotencyKey: assistantIdempotencyKey ?? null,
            adminRequestFingerprint,
            createdById: actor.id,
            updatedById: actor.id,
            items: {
              create: built.map((item) => ({
                productId: item.productId,
                productName: item.productName,
                sku: item.sku,
                weightGrams: item.weightGrams,
                quantity: item.quantity,
                unitPrice: item.unitPrice.toFixed(2),
                discountType: item.discountType,
                discountValue: item.discountValue,
                discountAmount: item.discountAmount.toFixed(2),
                lineTotal: item.lineTotal.toFixed(2),
              })),
            },
          },
          include: { items: true, client: ORDER_CLIENT },
        });
      } catch (error) {
        if (
          assistantIdempotencyKey &&
          this.isUniqueConstraintError(error, 'assistantIdempotencyKey')
        ) {
          const existing = await this.prisma.order.findUnique({
            where: { assistantIdempotencyKey },
            include: { items: true, client: ORDER_CLIENT },
          });
          if (existing?.createdById === actor.id) {
            await this.assertRequestFingerprint(existing.id, adminRequestFingerprint);
            createdNew = false;
            return existing;
          }
        }
        throw error;
      }
    });

    if (!createdNew) {
      return order;
    }

    await this.audit.log({
      userId: actor.id,
      action: 'order.create',
      entityType: 'Order',
      entityId: order.id,
      metadata: {
        orderNumber: order.orderNumber,
        totalAmount: order.totalAmount.toString(),
        hasDiscount,
      },
    });

    if (hasDiscount) {
      await this.audit.log({
        userId: actor.id,
        action: 'discount.apply',
        entityType: 'Order',
        entityId: order.id,
        metadata: {
          orderDiscountType: dto.orderDiscountType,
          orderDiscountValue: dto.orderDiscountValue,
          reason: dto.discountReason,
        },
      });
    }

    return order;
  }

  async createBusinessCheckout(clientId: string, dto: BusinessCheckoutDto) {
    if (!dto.items?.length) {
      throw new BadRequestException('Order must contain at least one item');
    }

    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });
    if (!client || client.type !== 'BUSINESS' || !client.isActive) {
      throw new NotFoundException('Active business account not found');
    }

    const storeCurrency = this.config
      .getOrThrow<string>('defaultCurrency')
      .toUpperCase();
    const built = await this.buildItems(dto.items, client.type, storeCurrency, client.id);
    const totals = this.calc.calculateOrderTotals(
      built.map((item) => item.lineTotal),
    );
    const order = await this.createWithUniqueOrderNumber((orderNumber) =>
      this.prisma.order.create({
        data: {
          orderNumber,
          clientId: client.id,
          status: OrderStatus.DRAFT,
          subtotal: totals.subtotal.toFixed(2),
          discountAmount: '0.00',
          totalAmount: totals.totalAmount.toFixed(2),
          currency: storeCurrency,
          paymentMethod: dto.paymentMethod,
          customerPoNumber: dto.customerPoNumber?.trim() || null,
          notes: dto.notes?.trim() || null,
          items: {
            create: built.map((item) => ({
              productId: item.productId,
              productName: item.productName,
              sku: item.sku,
              weightGrams: item.weightGrams,
              quantity: item.quantity,
              unitPrice: item.unitPrice.toFixed(2),
              discountType: null,
              discountValue: null,
              discountAmount: '0.00',
              lineTotal: item.lineTotal.toFixed(2),
            })),
          },
        },
        include: { items: true },
      }),
    );

    await this.audit.log({
      action: 'order.create',
      entityType: 'Order',
      entityId: order.id,
      metadata: {
        orderNumber: order.orderNumber,
        totalAmount: order.totalAmount.toString(),
        clientId: client.id,
        source: 'storefront',
        paymentMethod: dto.paymentMethod,
      },
    });

    return order;
  }

  async findAll(query: OrderQueryDto & { dataset?: DatasetQuery; analyzeDataset?: boolean }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.OrderWhereInput = {};

    if (query.clientId) where.clientId = query.clientId;
    if (query.status) where.status = query.status;
    if (query.createdById) where.createdById = query.createdById;
    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customerPoNumber: { contains: search, mode: 'insensitive' } },
        {
          client: {
            is: {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { companyName: { contains: search, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {};
      if (query.dateFrom) where.createdAt.gte = new Date(query.dateFrom);
      if (query.dateTo) where.createdAt.lte = new Date(query.dateTo);
    }

    const sortBy =
      query.sortBy === 'totalAmount' || query.sortBy === 'createdAt'
        ? query.sortBy
        : 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const recordQuery = {
      where,
      // A unique tie-breaker keeps list ordering deterministic.
      orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
      include: {
        client: {
          select: { id: true, name: true, type: true, companyName: true },
        },
        items: true,
      },
    } satisfies Prisma.OrderFindManyArgs;
    if (query.dataset) {
      const result = await readDatasetPage(
        this.prisma,
        query.dataset,
        ['Order', 'OrderItem', 'Client'],
        (tx) => tx.order.count({ where }),
        (tx, pagination) => tx.order.findMany({ ...recordQuery, ...pagination }),
        query.analyzeDataset && !search && !query.createdById
          ? (tx) => analyzeOrderDataset(tx, query, where, Math.min(query.dataset!.limit, 12))
          : undefined,
      );
      return { ...result, ...buildPaginatedResponse(result.data, result.meta.total, page, query.dataset.limit) };
    }
    const [total, data] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({ ...recordQuery, skip: (page - 1) * limit, take: limit }),
    ]);

    const groups=query.summary ? await this.prisma.order.groupBy({by:['status'],where:{...where,status:undefined},_count:true}) : [];
    return { ...buildPaginatedResponse(data, total, page, limit), analysis: undefined,
      summary:query.summary?Object.fromEntries(groups.map(g=>[g.status,g._count])):undefined };
  }

  async findOne(id: string) {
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

  async findByOrderNumber(orderNumber: string) {
    return this.prisma.order.findUnique({
      where: { orderNumber },
      select: {
        id: true,
        clientId: true,
        orderNumber: true,
        createdAt: true,
        status: true,
        totalAmount: true,
        internalNotes: true,
        currency: true,
        items: {
          select: {
            productId: true,
            productName: true,
            sku: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
          },
        },
      },
    });
  }

  async findProductsForAssistant(skus: string[]) {
    const normalized = [
      ...new Set(skus.map((sku) => sku.trim()).filter(Boolean)),
    ];
    if (!normalized.length) return [];
    return this.prisma.product.findMany({
      where: { sku: { in: normalized }, isActive: true },
      select: {
        id: true,
        name: true,
        sku: true,
        businessPrice: true,
        inventory: { select: { quantity: true } },
      },
    });
  }

  async findByClientName(search: string) {
    return this.prisma.order.findMany({
      where: {
        client: {
          is: {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { companyName: { contains: search, mode: 'insensitive' } },
            ],
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
        client: { select: { name: true, companyName: true } },
        items: {
          select: {
            productId: true,
            productName: true,
            sku: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
          },
        },
      },
    });
  }

  private readonly deletableStatuses: OrderStatus[] = [OrderStatus.DRAFT, OrderStatus.CONFIRMED, OrderStatus.CANCELLED];

  private async orderForDeletion(id: string) {
    const order = await this.findOne(id);
    if (!this.deletableStatuses.includes(order.status)) {
      throw new BadRequestException(
        'Completed orders cannot be deleted and are retained for stock and sales history.',
      );
    }
    return order;
  }

  async previewDelete(id: string, includeOrderDetails: boolean) {
    const order = await this.orderForDeletion(id);
    return {
      orderNumber: order.orderNumber, status: order.status,
      ...(includeOrderDetails ? { currency: order.currency, totalAmount: order.totalAmount.toFixed(2), lineCount: order.items.length } : {}),
    };
  }

  async remove(id: string, actorId: string): Promise<void> {
    const order = await this.orderForDeletion(id);
    const deleted = await this.prisma.order.deleteMany({
      where: { id, status: order.status, updatedAt: order.updatedAt },
    });
    if (deleted.count !== 1) {
      throw new ConflictException(
        'The order changed before it could be deleted. Reload the order and try again.',
      );
    }

    await this.audit.log({
      userId: actorId,
      action: 'order.delete',
      entityType: 'Order',
      entityId: id,
      metadata: {
        orderNumber: order.orderNumber,
        status: order.status,
        clientName: order.client?.companyName || order.client?.name,
        totalAmount: order.totalAmount.toString(),
        itemCount: order.items.length,
      },
    });
  }

  private async prepareUpdate(id: string, dto: UpdateOrderDto, actor: Pick<AuthUser, 'role' | 'permissions'>) {
    const order = await this.findOne(id);
    if (dto.expectedUpdatedAt && Date.parse(dto.expectedUpdatedAt) !== order.updatedAt.getTime()) {
      throw new ConflictException('This order changed since you opened it. Reload before saving.');
    }
    const editableStatuses: OrderStatus[] = [
      OrderStatus.DRAFT,
      OrderStatus.CONFIRMED,
    ];
    if (!editableStatuses.includes(order.status)) {
      throw new BadRequestException(
        'Only draft or confirmed orders can be edited. Completed and cancelled orders are locked.',
      );
    }

    this.assertDiscountPermission(dto, actor);

    const clientId = dto.clientId ?? order.clientId;
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });
    if (!client || !client.isActive) {
      throw new BadRequestException('Client is inactive or not found');
    }
    if (client.type !== 'BUSINESS') {
      throw new BadRequestException(
        'Retail orders are disabled. Orders can only be created for business clients.',
      );
    }

    if (!dto.items && order.items.some((item) => !item.productId)) {
      throw new BadRequestException(
        'This order contains deleted catalog products. Remove those items before saving the order.',
      );
    }

    const itemsInput: OrderItemInputDto[] =
      dto.items ??
      order.items.map((i) => ({
        productId: i.productId!,
        quantity: i.quantity,
        discountType: i.discountType ?? undefined,
        discountValue: i.discountValue?.toString(),
      }));

    const storeCurrency = order.currency;
    const built = await this.buildItems(itemsInput, client.type, storeCurrency, client.id);

    const orderDiscountType =
      dto.orderDiscountType !== undefined
        ? dto.orderDiscountType
        : order.orderDiscountType;
    const orderDiscountValue =
      dto.orderDiscountValue !== undefined
        ? dto.orderDiscountValue
        : order.orderDiscountValue?.toString();

    const totals = this.calc.calculateOrderTotals(
      built.map((i) => i.lineTotal),
      orderDiscountType,
      orderDiscountValue,
    );

    return { order, client, built, orderDiscountType, orderDiscountValue, totals };
  }

  async previewUpdate(id: string, dto: UpdateOrderDto, actor: Pick<AuthUser, 'role' | 'permissions'>) {
    const { order, client, built, totals } = await this.prepareUpdate(id, dto, actor);
    const lines = (items: ReadonlyArray<{ productName: string; sku: string; quantity: number; lineTotal: { toString(): string } }>) =>
      items.map(item => ({ name: item.productName, sku: item.sku, quantity: item.quantity, total: item.lineTotal.toString() }))
        .sort((a, b) => a.sku.localeCompare(b.sku) || a.quantity - b.quantity || a.total.localeCompare(b.total));
    return {
      orderNumber: order.orderNumber, currency: order.currency,
      before: { status: order.status, customer: order.client?.companyName || order.client?.name, total: order.totalAmount.toFixed(2), lines: lines(order.items), ...(dto.internalNotes !== undefined ? { internalNotes: order.internalNotes } : {}) },
      after: { status: order.status, customer: client.companyName || client.name, total: totals.totalAmount.toFixed(2), lines: lines(built), ...(dto.internalNotes !== undefined ? { internalNotes: dto.internalNotes?.trim() || null } : {}) },
    };
  }

  async update(id: string, dto: UpdateOrderDto, actor: AuthUser) {
    const { order, client, built, orderDiscountType, orderDiscountValue, totals } = await this.prepareUpdate(id, dto, actor);
    const hasDiscount =
      !!orderDiscountType || built.some((i) => i.discountType);

    const shouldReconcileInventory =
      order.status === OrderStatus.CONFIRMED && order.inventoryDeducted;

    const previousQtyByProduct = new Map<string, number>();
    if (shouldReconcileInventory) {
      for (const item of order.items) {
        if (!item.productId) continue;
        previousQtyByProduct.set(
          item.productId,
          (previousQtyByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (shouldReconcileInventory) {
        const nextQtyByProduct = new Map<string, number>();
        for (const item of built) {
          nextQtyByProduct.set(
            item.productId,
            (nextQtyByProduct.get(item.productId) ?? 0) + item.quantity,
          );
        }
        const productIds = new Set([
          ...previousQtyByProduct.keys(),
          ...nextQtyByProduct.keys(),
        ]);
        for (const productId of [...productIds].sort()) {
          const previousQty = previousQtyByProduct.get(productId) ?? 0;
          const nextQty = nextQtyByProduct.get(productId) ?? 0;
          const delta = nextQty - previousQty;
          if (delta === 0) continue;

          const inventory = await tx.inventory.findUnique({
            where: { productId },
          });
          if (!inventory) {
            throw new BadRequestException(
              `No inventory record for product ${productId}`,
            );
          }

          if (delta > 0 && inventory.quantity < delta) {
            const product = await tx.product.findUnique({
              where: { id: productId },
              select: { sku: true },
            });
            throw new BadRequestException(
              `Insufficient stock for ${product?.sku ?? productId}: available ${inventory.quantity}, additional required ${delta}`,
            );
          }

          const quantityBefore = inventory.quantity;
          const quantityAfter = quantityBefore - delta;
          const stockUpdated = await tx.inventory.updateMany({
            where: { productId, quantity: quantityBefore },
            data: { quantity: quantityAfter },
          });
          if (stockUpdated.count !== 1) {
            throw new ConflictException('Concurrent stock update detected, please retry');
          }

          await tx.inventoryMovement.create({
            data: {
              productId,
              type:
                delta > 0
                  ? InventoryMovementType.ORDER_DEDUCT
                  : InventoryMovementType.ORDER_RETURN,
              quantityChange: -delta,
              quantityBefore,
              quantityAfter,
              reason: `Order ${order.orderNumber} edited`,
              referenceType: 'ORDER',
              referenceId: order.id,
              createdById: actor.id,
            },
          });
        }
      }

      const locked = await tx.order.updateMany({
        where: { id, status: order.status, updatedAt: order.updatedAt },
        data: { updatedById: actor.id },
      });
      if (!locked.count) throw new ConflictException('Order changed during this operation');
      await tx.orderItem.deleteMany({ where: { orderId: id } });
      return tx.order.update({
        where: { id },
        data: {
          clientId: client.id,
          notes: dto.notes === undefined ? undefined : dto.notes,
          internalNotes: dto.internalNotes === undefined ? undefined : dto.internalNotes?.trim() || null,
          orderDiscountType: orderDiscountType ?? null,
          orderDiscountValue: orderDiscountValue ?? null,
          discountAmount: totals.orderDiscountAmount.toFixed(2),
          subtotal: totals.subtotal.toFixed(2),
          totalAmount: totals.totalAmount.toFixed(2),
          discountReason:
            dto.discountReason === undefined ? undefined : dto.discountReason,
          discountAppliedById: hasDiscount ? actor.id : null,
          updatedById: actor.id,
          items: {
            create: built.map((item) => ({
              productId: item.productId,
              productName: item.productName,
              sku: item.sku,
              weightGrams: item.weightGrams,
              quantity: item.quantity,
              unitPrice: item.unitPrice.toFixed(2),
              discountType: item.discountType,
              discountValue: item.discountValue,
              discountAmount: item.discountAmount.toFixed(2),
              lineTotal: item.lineTotal.toFixed(2),
            })),
          },
        },
        include: { items: true, client: ORDER_CLIENT },
      });
    });

    await this.audit.log({
      userId: actor.id,
      action: 'order.update',
      entityType: 'Order',
      entityId: id,
      metadata: {
        fields: Object.keys(dto),
        status: order.status,
        inventoryAdjusted: shouldReconcileInventory,
        lines: updated.items.map(item=>{
          const before=order.items.find(i=>i.productId===item.productId);
          return {sku:item.sku,from:before?.quantity??0,to:item.quantity,oldPrice:before?.unitPrice.toString()??null,price:item.unitPrice.toString()};
        }).concat(order.items.filter(item=>!updated.items.some(i=>i.productId===item.productId)).map(item=>({sku:item.sku,from:item.quantity,to:0,oldPrice:item.unitPrice.toString(),price:'—'}))),
      },
    });

    return updated;
  }

  updateStatus(id: string, status: OrderStatus, actor: AuthUser) {
    return this.lifecycle.updateStatus(id, status, actor);
  }

  completeOrder(id: string, actor: AuthUser, allowDraft = true) {
    return this.lifecycle.completeOrder(id, actor, allowDraft);
  }

  appendDraftNote(orderId: string, note: string, actorId: string, executionId: string) {
    return this.lifecycle.appendDraftNote(orderId, note, actorId, executionId);
  }

  updateOperations(id: string, dto: UpdateOrderOperationsDto, actor: AuthUser) {
    return this.lifecycle.updateOperations(id, dto, actor);
  }

  private async buildItems(
    items: OrderItemInputDto[],
    clientType: import('@prisma/client').ClientType,
    storeCurrency: string,
    clientId:string,
  ) {
    const productIds = [...new Set(items.map(item => item.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds } },include:{rates:{where:{clientId}}} });
    const byId = new Map(products.map(product => [product.id, product]));

    const result = [];
    for (const item of items) {
      const product = byId.get(item.productId);
      if (!product || !product.isActive) {
        throw new BadRequestException(
          `Product ${item.productId} is inactive or not found`,
        );
      }
      if (product.currency.toUpperCase() !== storeCurrency) {
        throw new BadRequestException(
          `Product ${product.sku} currency ${product.currency} does not match store currency ${storeCurrency}`,
        );
      }

      // Server selects price — never trust client-supplied unit prices.
      const base = this.pricing.resolveUnitPrice(product, clientType);
      const rate=product.rates?.[0];
      const unitPrice=rate ? this.pricing.contractPrice(base, rate) : base;
      const line = this.calc.calculateLine({
        quantity: item.quantity,
        unitPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
      });

      result.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        weightGrams: product.weightGrams ?? null,
        quantity: item.quantity,
        unitPrice,
        discountType: item.discountType ?? null,
        discountValue: item.discountValue ?? null,
        discountAmount: line.discountAmount,
        lineTotal: line.lineTotal,
      });
    }
    return result;
  }

  private assertDiscountPermission(
    dto: {
      orderDiscountType?: DiscountType | null;
      orderDiscountValue?: string | null;
      items?: OrderItemInputDto[];
    },
    actor: Pick<AuthUser, 'role' | 'permissions'>,
  ) {
    const hasLineDiscount = dto.items?.some(
      (i) => i.discountType || i.discountValue,
    );
    const hasOrderDiscount =
      dto.orderDiscountType != null ||
      (dto.orderDiscountValue != null && dto.orderDiscountValue !== '');

    if (hasLineDiscount || hasOrderDiscount) {
      if (
        !hasFullAdminAccess(actor.role) &&
        !actor.permissions.includes(PERMISSIONS.DISCOUNTS_APPLY)
      ) {
        throw new ForbiddenException('Missing discounts.apply permission');
      }
    }
  }

  private async createWithUniqueOrderNumber<T>(
    createAttempt: (orderNumber: string) => Promise<T>,
  ): Promise<T> {
    const maxAttempts = 10;
    let candidateSeq = await this.nextOrderSequence();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const orderNumber = this.formatOrderNumber(candidateSeq);
      try {
        return await createAttempt(orderNumber);
      } catch (error) {
        if (
          this.isUniqueConstraintError(error, 'orderNumber') &&
          attempt < maxAttempts - 1
        ) {
          const latestSeq = await this.nextOrderSequence();
          candidateSeq = Math.max(candidateSeq + 1, latestSeq);
          continue;
        }
        throw error;
      }
    }

    throw new Error('Failed to generate a unique order number');
  }

  private async nextOrderSequence(): Promise<number> {
    const rows = await this.prisma.$queryRaw<
      Array<{ maxSeq: bigint | number | null }>
    >`
      SELECT COALESCE(MAX(CAST(SUBSTRING("orderNumber" FROM '^ORD-([0-9]+)$') AS BIGINT)), 0) AS "maxSeq"
      FROM "Order"
      WHERE "orderNumber" ~ '^ORD-[0-9]{1,15}$'
    `;
    return Number(rows[0]?.maxSeq ?? 0) + 1;
  }

  private formatOrderNumber(sequence: number): string {
    return `ORD-${sequence.toString().padStart(6, '0')}`;
  }

  private isUniqueConstraintError(error: unknown, field: string): boolean {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== 'P2002'
    ) {
      return false;
    }
    const target = error.meta?.target;
    if (Array.isArray(target)) {
      return target.some((entry) => String(entry).includes(field));
    }
    if (typeof target === 'string') {
      return target.includes(field);
    }
    return false;
  }
}
