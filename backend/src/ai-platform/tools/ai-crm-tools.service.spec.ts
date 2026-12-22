import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { AiCrmToolsService } from './ai-crm-tools.service.js';

const actorId = '00000000-0000-4000-8000-000000000001';
const actor = { id: actorId } as never;

function createHandlers() {
  const products = { findOne: vi.fn(), remove: vi.fn() };
  const permissions = {
    listRoles: vi.fn().mockResolvedValue([{ id: 'sales-role', name: 'SALES', rolePermissions: [
      { permission: { code: PERMISSIONS.AI_USE } },
      { permission: { code: PERMISSIONS.PRODUCTS_READ } },
    ] }]),
    setRolePermissions: vi.fn(),
  };
  const handlers = new AiCrmToolsService(
    products as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    {} as never, {} as never, {} as never, {} as never, permissions as never, {} as never,
  ).createHandlers();
  return { permissions, products, handlers: new Map(handlers.map((handler) => [handler.key, handler])) };
}

describe('confirmed CRM input protections', () => {
  it('previews product names and SKUs without deleting products or bypassing catalog read permission', async () => {
    const { handlers, products } = createHandlers();
    const deletion = handlers.get('crm_delete_products')!;
    const productId = '00000000-0000-4000-8000-000000000002';
    const input = deletion.validate({ items: [{ productId }] });
    const permissions = [PERMISSIONS.PRODUCTS_DEACTIVATE];

    await expect(deletion.previewConfirmed!(input, { role: 'SALES', permissions }))
      .resolves.toEqual([{ productId }]);
    expect(products.findOne).not.toHaveBeenCalled();

    products.findOne.mockResolvedValue({ name: 'Test product', sku: 'ABC-123', retailPrice: 100 });
    await expect(deletion.previewConfirmed!(input, {
      role: 'SALES', permissions: [...permissions, PERMISSIONS.PRODUCTS_READ],
    })).resolves.toEqual([{ productId, name: 'Test product', sku: 'ABC-123' }]);
    expect(products.findOne).toHaveBeenCalledWith(productId);
    expect(products.remove).not.toHaveBeenCalled();
  });

  it('rejects chat contact redaction markers as CRM field values', () => {
    const { handlers } = createHandlers();
    const update = handlers.get('crm_update_clients')!;
    const clientId = '00000000-0000-4000-8000-000000000002';
    expect(() => update.validate({ items: [{ clientId, phone: '[redacted contact]' }] })).toThrow('protected contact');
    expect(() => update.validate({ items: [{ clientId, email: '[REDACTED]' }] })).toThrow('protected contact');
    expect(update.validate({ items: [{ clientId, phone: '+12025550183' }] })).toEqual({
      items: [{ clientId, phone: '+12025550183' }],
    });
  });

  it('refuses AI grant changes and preserves existing AI grants during a CRM role update', async () => {
    const { permissions, handlers } = createHandlers();
    const change = handlers.get('crm_set_role_permissions')!;
    await expect(change.executeConfirmed!(
      { items: [{ roleName: 'SALES', permissionCodes: [PERMISSIONS.AI_ADMIN] }] }, actor, 'execution-a',
    )).rejects.toThrow('AI grants are managed directly');
    expect(permissions.setRolePermissions).not.toHaveBeenCalled();

    await change.executeConfirmed!(
      { items: [{ roleName: 'SALES', permissionCodes: [PERMISSIONS.CLIENTS_READ] }] }, actor, 'execution-b',
    );
    expect(permissions.setRolePermissions).toHaveBeenCalledWith(
      'SALES', expect.objectContaining({ permissionCodes: [PERMISSIONS.CLIENTS_READ, PERMISSIONS.AI_USE] }), actorId,
    );
  });
});
