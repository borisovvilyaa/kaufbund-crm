import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { AuthService } from '../../auth/auth.service.js';
import {
  PERMISSIONS,
  type PermissionCode,
} from '../../common/constants/permissions.js';
import { AI_ALLOW_DURING_SHUTDOWN, AI_REQUIRED_PERMISSIONS } from './ai-permissions.decorator.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';
import { AiFinancialControlService } from '../finance/ai-financial-control.service.js';

import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';

@Injectable()
export class AiPermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly availability: AiPlatformAvailabilityService,
    private readonly finance: AiFinancialControlService,
    @Optional() private readonly runtimeSettings?: AiRuntimeSettingsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;
    if (!user?.isActive || user.accountType === 'BUSINESS') {
      throw new ForbiddenException('AI access denied');
    }
    const required =
      this.reflector.getAllAndOverride<PermissionCode[]>(
        AI_REQUIRED_PERMISSIONS,
        [context.getHandler(), context.getClass()],
      ) ?? [];
    const managementRoute = required.includes(PERMISSIONS.AI_ADMIN);
    if (!managementRoute) {
      this.availability.assertAvailable();
      this.availability.assertPrivateBetaUser(user.id);
      const allowDuringShutdown = this.reflector.getAllAndOverride<boolean>(
        AI_ALLOW_DURING_SHUTDOWN, [context.getHandler(), context.getClass()],
      );
      if (allowDuringShutdown !== true) {
        await this.runtimeSettings?.assertActive();
        if (!(await this.finance.isEnabled())) {
          throw new ServiceUnavailableException('AI_GLOBAL_EMERGENCY_SHUTDOWN');
        }
      }
    }
    const explicit = await this.auth.getExplicitEffectivePermissionsById(
      user.id,
    );

    // This guard deliberately runs after the global PermissionsGuard. It does
    // not honor the legacy OWNER/CTO shortcut and always requires a stored grant.
    const mustHave = new Set<PermissionCode>([PERMISSIONS.AI_USE, ...required]);
    if ([...mustHave].some((permission) => !explicit.includes(permission))) {
      throw new ForbiddenException('AI access denied');
    }
    if (mustHave.has(PERMISSIONS.AI_ADMIN)) {
      // Management is restricted to the existing owner roles and the
      // explicit ai.manage grant. Read the current role from the database so
      // a stale JWT role claim cannot retain management access after a change.
      const currentUser = await this.auth.validateUserById(user.id);
      if (
        !currentUser?.isActive ||
        !['OWNER', 'CTO'].includes(currentUser.role)
      ) {
        throw new ForbiddenException('AI management access denied');
      }
    }
    return true;
  }
}
