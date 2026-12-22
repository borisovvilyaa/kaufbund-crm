import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../constants/permissions.js';
import { PermissionsGuard } from './permissions.guard.js';

function mockContext(user: unknown) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as never;
}

describe('PermissionsGuard', () => {
  it('allows OWNER regardless of required permissions', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([PERMISSIONS.USERS_CREATE]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    const ok = guard.canActivate(
      mockContext({
        role: 'OWNER',
        isActive: true,
        permissions: [],
      }),
    );
    expect(ok).toBe(true);
  });

  it('blocks WORKER without required permission', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([PERMISSIONS.USERS_CREATE]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(() =>
      guard.canActivate(
        mockContext({
          role: 'WORKER',
          isActive: true,
          permissions: [PERMISSIONS.CLIENTS_READ],
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows WORKER with matching permission', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([PERMISSIONS.CLIENTS_READ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    const ok = guard.canActivate(
      mockContext({
        role: 'WORKER',
        isActive: true,
        permissions: [PERMISSIONS.CLIENTS_READ],
      }),
    );
    expect(ok).toBe(true);
  });
});
