import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '../../common/constants/permissions.js';

export const AI_REQUIRED_PERMISSIONS = 'ai.required-permissions';

export const RequireAiPermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(AI_REQUIRED_PERMISSIONS, permissions);

export const AI_ALLOW_DURING_SHUTDOWN = 'ai.allow-during-shutdown';

export const AllowAiDuringShutdown = () => SetMetadata(AI_ALLOW_DURING_SHUTDOWN, true);
