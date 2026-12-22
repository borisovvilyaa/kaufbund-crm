import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '../constants/permissions.js';

export const PERMISSIONS_KEY = 'permissions';

export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
