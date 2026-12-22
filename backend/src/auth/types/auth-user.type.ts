import type { PermissionCode } from '../../common/constants/permissions.js';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  permissions: PermissionCode[];
  isActive: boolean;
  accountType?: 'ADMIN' | 'BUSINESS';
  clientType?: 'BUSINESS';
  companyName?: string | null;
}
