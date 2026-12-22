import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import type { PermissionCode } from '../constants/permissions.js';
import { hasFullAdminAccess } from '../constants/permissions.js';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionCode[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;

    if (!user || !user.isActive) {
      throw new ForbiddenException('Access denied');
    }

    // OWNER and CTO retain full access regardless of role/user permission edits.
    if (hasFullAdminAccess(user.role)) {
      return true;
    }

    const hasAll = required.every((code) => user.permissions.includes(code));
    if (!hasAll) {
      throw new ForbiddenException('Insufficient permissions');
    }

    return true;
  }
}
