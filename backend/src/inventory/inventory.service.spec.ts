import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import type { AuditService } from '../audit/audit.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService stock filters', () => {
  it.each([
    { threshold: 5, low: [1, 5] },
    { threshold: 0, low: [] },
  ])(
    'partitions available stock at threshold $threshold',
    async ({ threshold, low }) => {
      const quantities = [-1, 0, 1, 5, 6];
      const select = ({ where }: { where: Prisma.InventoryWhereInput }) => {
        const quantity = (
          where.OR
            ? { gt: 0, ...(where.OR[0]?.quantity as object) }
            : where.quantity
        ) as { gt?: number; lte?: number };
        return quantities.filter(
          (value) =>
            (quantity.gt === undefined || value > quantity.gt) &&
            (quantity.lte === undefined || value <= quantity.lte),
        );
      };
      const prisma = {
        systemSetting: {
          findUnique: vi.fn().mockResolvedValue({ value: String(threshold) }),
        },
        inventory: {
          fields: { minimum: 'minimum' },
          count: vi.fn(
            (query: { where: Prisma.InventoryWhereInput }) =>
              select(query).length,
          ),
          findMany: vi.fn(select),
        },
        $transaction: (queries: unknown[]) => Promise.all(queries),
      };
      const service = new InventoryService(
        prisma as unknown as PrismaService,
        {} as AuditService,
      );
      await expect(service.findAll({ lowStock: true })).resolves.toMatchObject({
        data: low,
        meta: { total: low.length },
      });
      await expect(
        service.findAll({ outOfStock: true }),
      ).resolves.toMatchObject({ data: [-1, 0], meta: { total: 2 } });
    },
  );
});

it('estimates full days from available units without subtracting reservations twice', async () => {
  const rows = [5, 0, -2, 7, 1].map((quantity, i) => ({ productId: String(i), quantity }));
  const db = {
    inventory: { count: () => rows.length, findMany: () => rows },
    orderItem: {
      groupBy: vi.fn()
        .mockResolvedValueOnce([{ productId: '0', _sum: { quantity: 3 } }])
        .mockResolvedValueOnce([
          { productId: '0', _sum: { quantity: 20 } },
          { productId: '4', _sum: { quantity: 45 } },
        ]),
    },
    $transaction: (queries: unknown[]) => Promise.all(queries),
  };
  const service = new InventoryService(db as unknown as PrismaService, {} as AuditService);
  vi.spyOn(service, 'summary').mockResolvedValue({ threshold: 5, total: 5, lowStock: 2, outOfStock: 2 });
  await expect(service.findAll({ summary: 'true' })).resolves.toMatchObject({
    data: [
      { daysLeft: 7, onHand: 8, reserved: 3, reorder: 20 },
      { daysLeft: 0 }, { daysLeft: 0 }, { daysLeft: null }, { daysLeft: 0 },
    ],
  });
  expect(db.orderItem.groupBy).toHaveBeenLastCalledWith(expect.objectContaining({
    where: expect.objectContaining({ order: { status: 'COMPLETED', createdAt: { gte: expect.any(Date) } } }),
  }));
});
