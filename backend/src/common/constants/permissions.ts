export const PERMISSIONS = {
  USERS_READ: 'users.read',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_DEACTIVATE: 'users.deactivate',
  PERMISSIONS_MANAGE: 'permissions.manage',
  CLIENTS_READ: 'clients.read',
  CLIENTS_CREATE: 'clients.create',
  CLIENTS_UPDATE: 'clients.update',
  PRODUCTS_READ: 'products.read',
  PRODUCTS_CREATE: 'products.create',
  PRODUCTS_UPDATE: 'products.update',
  PRODUCTS_DEACTIVATE: 'products.deactivate',
  PRICING_READ: 'pricing.read',
  PRICING_UPDATE: 'pricing.update',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_ADJUST: 'inventory.adjust',
  ORDERS_READ: 'orders.read',
  ORDERS_CREATE: 'orders.create',
  ORDERS_UPDATE: 'orders.update',
  ORDERS_CONFIRM: 'orders.confirm',
  ORDERS_CANCEL: 'orders.cancel',
  ORDERS_DELETE: 'orders.delete',
  DISCOUNTS_APPLY: 'discounts.apply',
  DISCOUNTS_CONFIGURE: 'discounts.configure',
  AUDIT_READ: 'audit.read',
  SETTINGS_MANAGE: 'settings.manage',
  AI_USE: 'ai.use',
  AI_ADMIN: 'ai.manage',
} as const;

export type PermissionCode =
  (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSION_CODES: PermissionCode[] = Object.values(PERMISSIONS);

// AI access is intentionally explicit, including for OWNER/CTO. Keep the
// assistant and its management permission out of automatic role grants.
export const OWNER_PERMISSIONS: PermissionCode[] = ALL_PERMISSION_CODES.filter(
  (code) => code !== PERMISSIONS.AI_USE && code !== PERMISSIONS.AI_ADMIN,
);

export const FULL_ACCESS_ROLES = ['OWNER', 'CTO'] as const;

export function hasFullAdminAccess(role: string | undefined): boolean {
  return FULL_ACCESS_ROLES.some((fullAccessRole) => fullAccessRole === role);
}

export const WORKER_DEFAULT_PERMISSIONS: PermissionCode[] = [
  PERMISSIONS.CLIENTS_READ,
  PERMISSIONS.CLIENTS_CREATE,
  PERMISSIONS.CLIENTS_UPDATE,
  PERMISSIONS.PRODUCTS_READ,
  PERMISSIONS.PRODUCTS_CREATE,
  PERMISSIONS.PRODUCTS_UPDATE,
  PERMISSIONS.PRODUCTS_DEACTIVATE,
  PERMISSIONS.PRICING_READ,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_ADJUST,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.ORDERS_CREATE,
  PERMISSIONS.ORDERS_UPDATE,
  PERMISSIONS.ORDERS_CONFIRM,
  PERMISSIONS.ORDERS_CANCEL,
  PERMISSIONS.DISCOUNTS_APPLY,
];

export const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string> = {
  [PERMISSIONS.USERS_READ]: 'View users',
  [PERMISSIONS.USERS_CREATE]: 'Create users',
  [PERMISSIONS.USERS_UPDATE]: 'Update users',
  [PERMISSIONS.USERS_DEACTIVATE]: 'Deactivate users',
  [PERMISSIONS.PERMISSIONS_MANAGE]: 'Manage role and user permissions',
  [PERMISSIONS.CLIENTS_READ]: 'View clients',
  [PERMISSIONS.CLIENTS_CREATE]: 'Create clients',
  [PERMISSIONS.CLIENTS_UPDATE]: 'Update clients',
  [PERMISSIONS.PRODUCTS_READ]: 'View products, categories and brands',
  [PERMISSIONS.PRODUCTS_CREATE]: 'Create products, categories and brands',
  [PERMISSIONS.PRODUCTS_UPDATE]: 'Update products, categories and brands',
  [PERMISSIONS.PRODUCTS_DEACTIVATE]: 'Deactivate products, categories and brands',
  [PERMISSIONS.PRICING_READ]: 'View product prices',
  [PERMISSIONS.PRICING_UPDATE]: 'Update product prices',
  [PERMISSIONS.INVENTORY_READ]: 'View inventory',
  [PERMISSIONS.INVENTORY_ADJUST]: 'Adjust inventory stock',
  [PERMISSIONS.ORDERS_READ]: 'View orders',
  [PERMISSIONS.ORDERS_CREATE]: 'Create orders',
  [PERMISSIONS.ORDERS_UPDATE]: 'Update draft or confirmed orders',
  [PERMISSIONS.ORDERS_CONFIRM]: 'Confirm orders',
  [PERMISSIONS.ORDERS_CANCEL]: 'Cancel orders',
  [PERMISSIONS.ORDERS_DELETE]: 'Delete draft or cancelled orders',
  [PERMISSIONS.DISCOUNTS_APPLY]: 'Apply manual discounts',
  [PERMISSIONS.DISCOUNTS_CONFIGURE]: 'Configure discount limits',
  [PERMISSIONS.AUDIT_READ]: 'View audit log',
  [PERMISSIONS.SETTINGS_MANAGE]: 'Manage system settings',
  [PERMISSIONS.AI_USE]: 'Use the shared AI Business Assistant',
  [PERMISSIONS.AI_ADMIN]: 'Manage AI platform settings and operational metrics',
};
