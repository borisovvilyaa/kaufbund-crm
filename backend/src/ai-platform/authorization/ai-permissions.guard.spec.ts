import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { AiPermissionsGuard } from './ai-permissions.guard.js';
import { AI_REQUIRED_PERMISSIONS } from './ai-permissions.decorator.js';

function makeContext(user: AuthUser, required: string[] = []) {
  const handler = () => undefined;
  const reflector = {
    getAllAndOverride: vi.fn(() => required),
  } as unknown as Reflector;
  const auth = {
    getExplicitEffectivePermissionsById: vi
      .fn()
      .mockResolvedValue(user.permissions),
    validateUserById: vi.fn().mockResolvedValue(user),
  };
  const availability = {
    assertAvailable: vi.fn(),
    assertPrivateBetaUser: vi.fn(),
  };
  const finance = { isEnabled: vi.fn().mockResolvedValue(true) };
  const guard = new AiPermissionsGuard(
    reflector,
    auth as never,
    availability as never,
    finance as never,
  );
  const context = {
    getHandler: () => handler,
    getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
  return { guard, context, reflector, auth, finance };
}

const user = (overrides: Partial<AuthUser> = {}): AuthUser => ({
  id: 'user-1',
  email: 'staff@example.test',
  firstName: 'Staff',
  lastName: 'User',
  role: 'OWNER',
  permissions: [],
  isActive: true,
  accountType: 'ADMIN',
  ...overrides,
});

describe('AiPermissionsGuard', () => {
  it('requires an explicit ai.use grant even for OWNER/CTO', async () => {
    const { guard, context } = makeContext(user({ permissions: [] }));
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('fails closed when the owner has globally disabled AI', async () => {
    const { guard, context, finance } = makeContext(user({ permissions: [PERMISSIONS.AI_USE] }));
    finance.isEnabled.mockResolvedValue(false);
    await expect(guard.canActivate(context)).rejects.toThrow('AI_GLOBAL_EMERGENCY_SHUTDOWN');
  });

  it('requires ai.use and every route permission', async () => {
    const { guard, context } = makeContext(
      user({ permissions: [PERMISSIONS.AI_USE, PERMISSIONS.PRODUCTS_READ] }),
      [PERMISSIONS.PRODUCTS_READ],
    );
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('rejects business-client sessions even if their permissions array is forged', async () => {
    const { guard, context, auth } = makeContext(
      user({
        accountType: 'BUSINESS',
        permissions: [PERMISSIONS.AI_USE],
      }),
    );
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(auth.getExplicitEffectivePermissionsById).not.toHaveBeenCalled();
  });

  it('reads permissions from the AI-specific metadata key', async () => {
    const { guard, context, reflector } = makeContext(
      user({ permissions: [PERMISSIONS.AI_USE] }),
    );
    await guard.canActivate(context);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      AI_REQUIRED_PERMISSIONS,
      expect.any(Array),
    );
  });

  it('requires an explicit management grant and a current OWNER or CTO role', async () => {
    const { guard, context, auth } = makeContext(
      user({
        role: 'OWNER',
        permissions: [PERMISSIONS.AI_USE, PERMISSIONS.AI_ADMIN],
      }),
      [PERMISSIONS.AI_ADMIN],
    );
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(auth.validateUserById).toHaveBeenCalledWith('user-1');
  });

  it('denies AI management to a non-owner even with ai.manage explicitly granted', async () => {
    const { guard, context } = makeContext(
      user({
        role: 'ADMIN',
        permissions: [PERMISSIONS.AI_USE, PERMISSIONS.AI_ADMIN],
      }),
      [PERMISSIONS.AI_ADMIN],
    );
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies AI management when the current database role differs from the JWT role', async () => {
    const { guard, context, auth } = makeContext(
      user({
        role: 'OWNER',
        permissions: [PERMISSIONS.AI_USE, PERMISSIONS.AI_ADMIN],
      }),
      [PERMISSIONS.AI_ADMIN],
    );
    auth.validateUserById.mockResolvedValue(user({ role: 'ADMIN' }));
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
