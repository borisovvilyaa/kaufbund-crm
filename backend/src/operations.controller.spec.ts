import { describe, expect, it, vi } from 'vitest';
import { OperationsController } from './operations.controller.js';
import type { AuthUser } from './auth/types/auth-user.type.js';
import {
  activeAlerts,
  recordServerFailure,
} from './common/operational-alerts.js';

const employee: AuthUser = {
  id: 'one',
  email: 'one@example.invalid',
  firstName: 'Test',
  lastName: 'Employee',
  role: 'STAFF',
  permissions: [],
  isActive: true,
  accountType: 'ADMIN',
};
function create() {
  const summary = vi
    .fn()
    .mockResolvedValue({ threshold: 8, total: 5, lowStock: 1, outOfStock: 2 });
  const controller = new OperationsController(
    ...([{}, { summary }, {}, {}, {}] as unknown as ConstructorParameters<
      typeof OperationsController
    >),
  );
  return { controller, summary };
}
describe('Operations', () => {
  it('limits creation trends to readable resources and fills empty days', async () => {
    const query = vi.fn().mockResolvedValue([{ day: 7, total: 3, drafts: 1, confirmed: 2 }]);
    const controller = new OperationsController(
      ...([{ $queryRaw: query }, {}, {}, {}, {}] as unknown as ConstructorParameters<typeof OperationsController>),
    );
    expect(await controller.trends(employee)).toEqual({});
    expect(await controller.trends({ ...employee, permissions: ['products.read'], accountType: 'BUSINESS' })).toEqual({});
    expect(query).not.toHaveBeenCalled();
    expect(await controller.trends({ ...employee, permissions: ['orders.read'] })).toEqual({
      newOrders: [0,0,0,0,0,0,0,3],
      draftOrders: [0,0,0,0,0,0,0,1],
      confirmedOrders: [0,0,0,0,0,0,0,2],
    });
    expect(await controller.trends({ ...employee, permissions: ['products.read'] })).toEqual({
      products: [0,0,0,0,0,0,0,3],
    });
  });
  it('only reads authorized sections for a warehouse user', async () => {
    const { controller, summary } = create();
    const result = await controller.overview({
      ...employee,
      permissions: ['inventory.read'],
    });
    expect(result).toEqual({
      orders: null,
      products: null,
      activity: null,
      inventory: { threshold: 8, total: 5, lowStock: 1, outOfStock: 2 },
    });
    expect(summary).toHaveBeenCalledOnce();
  });
  it('keeps system alerts and order data private', async () => {
    const { controller } = create();
    expect(await controller.notifications(employee)).toEqual({
      orders: [],
      alerts: [],
    });
    await expect(
      controller.notifications({ ...employee, accountType: 'BUSINESS' }),
    ).rejects.toThrow();
  });
  it('expires inactive editors and ignores duplicate tabs from the same user', () => {
    vi.useFakeTimers();
    try {
      const { controller } = create();
      expect(controller.presence('order', employee).other).toBe(false);
      expect(controller.presence('order', employee).other).toBe(false);
      expect(
        controller.presence('order', { ...employee, id: 'two' }).other,
      ).toBe(true);
      vi.advanceTimersByTime(36000);
      expect(controller.presence('order', employee).other).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('groups repeated server errors and clears stale alerts', async () => {
    vi.useFakeTimers();
    vi.stubEnv('CRM_MONITORING', '0');
    try {
      recordServerFailure();
      const first = await activeAlerts();
      expect(first[0]?.key).toBe('api');
      vi.advanceTimersByTime(2000);
      recordServerFailure();
      expect(await activeAlerts()).toEqual(first);
      vi.advanceTimersByTime(300000);
      expect(await activeAlerts()).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });
});
