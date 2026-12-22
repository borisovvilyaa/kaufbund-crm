import { expect, it, vi } from 'vitest';
import { reportRange, salesReport } from './sales-report.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';

const query = { from: '2024-02-28', to: '2024-03-01' };
it('uses inclusive UTC calendar dates and an equal prior period', () => {
  const range = reportRange(query);
  expect(range.end.toISOString()).toBe('2024-03-02T00:00:00.000Z');
  expect(range.previous.toISOString()).toBe('2024-02-25T00:00:00.000Z');
  for (const from of ['2024-02-30', '2024-03-02', '2022-01-01'])
    expect(() => reportRange({ ...query, from })).toThrow();
});
it('restricts sales and omits unauthorized breakdowns at query time', async () => {
  const run = vi.fn().mockResolvedValue([]);
  const db = { $queryRaw: run } as unknown as PrismaService;
  const user = {
    role: 'STAFF',
    isActive: true,
    permissions: [],
  } as unknown as AuthUser;
  await expect(salesReport(db, user, query, 'USD')).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
  user.permissions = ['orders.read'];
  const data = await salesReport(db, user, query, 'USD');
  expect(data.groups).toEqual([]);
  expect(data.stock).toBe(false);
  expect(data.reports).toEqual([
    { currency: 'USD', rows: [], retention: null },
  ]);
  expect(run.mock.calls[0][0].sql).not.toMatch(
    /"(User|InventoryMovement|Client|Brand)"/,
  );
  await expect(
    salesReport(db, { ...user, accountType: 'BUSINESS' }, query, 'USD'),
  ).rejects.toThrow();
});
