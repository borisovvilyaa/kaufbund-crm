import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ClientType,
  OfflinePaymentMethod,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { Decimal } from '../common/utils/money.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { OrderCalculationService } from './order-calculation.service.js';
import { OrdersService } from './orders.service.js';

function makeP2002(target: string[] | string) {
  return new Prisma.PrismaClientKnownRequestError(
    `Unique constraint failed on the fields: (${String(target)})`,
    {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target },
    },
  );
}

function makeHarness(options?: {
  maxSeqs?: Array<bigint | number | null>;
  createImpl?: (args: { data: { orderNumber: string } }) => Promise<unknown>;
  findUniqueOrderImpl?: () => Promise<unknown>;
}) {
  let queryCall = 0;
  const maxSeqs = options?.maxSeqs ?? [0];

  const prisma = {
    client: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'client-1',
        type: ClientType.BUSINESS,
        isActive: true,
      }),
    },
    product: {
      findMany: vi.fn().mockResolvedValue([{
        id: 'product-1',
        name: 'Test Tobacco',
        sku: 'SKU-1',
        weightGrams: 100,
        currency: 'USD',
        isActive: true,
      }]),
    },
    order: {
      create: vi.fn(
        options?.createImpl ??
          (async (args: { data: { orderNumber: string } }) => ({
            id: 'order-1',
            orderNumber: args.data.orderNumber,
            totalAmount: new Decimal('25.00'),
            items: [],
            client: { id: 'client-1' },
          })),
      ),
      findUnique: vi.fn(options?.findUniqueOrderImpl ?? (async () => null)),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    inventory: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $queryRaw: vi.fn(async () => {
      const idx = Math.min(queryCall, maxSeqs.length - 1);
      queryCall++;
      return [{ maxSeq: maxSeqs[idx] }];
    }),
  };

  const pricing = {
    resolveUnitPrice: vi.fn().mockReturnValue(new Decimal('25.00')),
  } as unknown as PricingService;

  const config = {
    get: (_key: string, def?: number) => def,
    getOrThrow: () => 'USD',
  } as unknown as ConfigService;

  const calc = new OrderCalculationService(config);
  const audit = {
    log: vi.fn().mockResolvedValue(undefined),
  };

  const service = new OrdersService(
    prisma as unknown as PrismaService, pricing, calc, config, audit as unknown as AuditService,
  );
  const actor: AuthUser = {
    id: 'user-1',
    email: 'admin@example.com',
    firstName: 'Test',
    lastName: 'Admin',
    role: 'OWNER',
    permissions: [],
    accountType: 'ADMIN',
    isActive: true,
  };

  return { service, prisma, audit, actor };
}

describe('OrdersService orderNumber generation', () => {
  it('uses max existing numeric orderNumber + 1 instead of total row count', async () => {
    const { service, prisma, actor } = makeHarness({ maxSeqs: [10n] });

    const created = await service.create(
      {
        clientId: 'client-1',
        items: [{ productId: 'product-1', quantity: 1 }],
      },
      actor,
    );

    expect(created.orderNumber).toBe('ORD-000011');
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
  });

  it('retries with the next sequence when concurrent create collides on orderNumber', async () => {
    const { service, prisma, actor } = makeHarness({
      maxSeqs: [5, 6],
      createImpl: async (args) => {
        if (args.data.orderNumber === 'ORD-000006') {
          throw makeP2002(['orderNumber']);
        }
        return {
          id: 'order-2',
          orderNumber: args.data.orderNumber,
          totalAmount: new Decimal('25.00'),
          items: [],
          client: { id: 'client-1' },
        };
      },
    });

    const created = await service.create(
      {
        clientId: 'client-1',
        items: [{ productId: 'product-1', quantity: 1 }],
      },
      actor,
    );

    expect(created.orderNumber).toBe('ORD-000007');
    expect(prisma.order.create).toHaveBeenCalledTimes(2);
  });

  it('retries business checkout when orderNumber collides', async () => {
    const { service, prisma } = makeHarness({
      maxSeqs: [12, 12],
      createImpl: async (args) => {
        if (args.data.orderNumber === 'ORD-000013') {
          throw makeP2002(['orderNumber']);
        }
        return {
          id: 'order-3',
          orderNumber: args.data.orderNumber,
          totalAmount: new Decimal('25.00'),
          items: [],
        };
      },
    });

    const created = await service.createBusinessCheckout('client-1', {
      paymentMethod: OfflinePaymentMethod.CHECK,
      items: [{ productId: 'product-1', quantity: 1 }],
    });

    expect(created.orderNumber).toBe('ORD-000014');
    expect(prisma.order.create).toHaveBeenCalledTimes(2);
  });

  it('returns existing order without retrying when assistantIdempotencyKey collides', async () => {
    const existingOrder = {
      id: 'order-existing',
      orderNumber: 'ORD-000009',
      createdById: 'user-1',
      totalAmount: new Decimal('25.00'),
      items: [],
      client: { id: 'client-1' },
    };

    const { service, prisma, audit, actor } = makeHarness({
      maxSeqs: [9],
      createImpl: async () => {
        throw makeP2002(['assistantIdempotencyKey']);
      },
      findUniqueOrderImpl: async () => null,
    });

    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingOrder as never);

    const result = await service.createFromAssistant(
      {
        clientId: 'client-1',
        items: [{ productId: 'product-1', quantity: 1 }],
      },
      actor,
      'idem-1',
    );

    expect(result).toBe(existingOrder);
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('OrdersService remove', () => {
  it('deletes a CONFIRMED order without modifying inventory', async () => {
    const confirmedOrder = {
      id: 'order-confirmed',
      orderNumber: 'ORD-000011',
      status: OrderStatus.CONFIRMED,
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      totalAmount: new Decimal('19.00'),
      items: [{ id: 'item-1' }],
      client: { name: 'Black Cat', companyName: 'Blaqcat Ultra Hookah Lounge' },
    };

    const { service, prisma, audit } = makeHarness({
      findUniqueOrderImpl: async () => confirmedOrder,
    });

    await service.remove('order-confirmed', 'user-1');

    expect(prisma.order.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 'order-confirmed',
        status: OrderStatus.CONFIRMED,
        updatedAt: confirmedOrder.updatedAt,
      },
    });
    expect(prisma.inventory.update).not.toHaveBeenCalled();
    expect(prisma.inventory.updateMany).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.delete',
        entityId: 'order-confirmed',
      }),
    );
  });

  it('rejects deleting a COMPLETED order', async () => {
    const completedOrder = {
      id: 'order-completed',
      orderNumber: 'ORD-000012',
      status: OrderStatus.COMPLETED,
      totalAmount: new Decimal('19.00'),
      items: [],
      client: { name: 'Black Cat' },
    };

    const { service, prisma } = makeHarness({
      findUniqueOrderImpl: async () => completedOrder,
    });

    await expect(
      service.remove('order-completed', 'user-1'),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.order.deleteMany).not.toHaveBeenCalled();
  });
});

it('includes the creation timestamp in exact order number lookups', async () => {
  const { service, prisma } = makeHarness();
  await service.findByOrderNumber('ORD-000024');
  expect(prisma.order.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    select: expect.objectContaining({ createdAt: true }),
  }));
});
