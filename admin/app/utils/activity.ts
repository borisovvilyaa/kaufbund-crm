export const eventLabels: Record<string, string> = {
  'ai.crm.approve': 'AI operation approved',
  'ai.draft_order.approve': 'AI draft order approved',
  'ai.draft_order.reject': 'AI draft order rejected',
  'ai.runtime.settings.update': 'AI settings updated',
  'ai.provider.model.verify': 'AI model verified',
  'ai.budget.mode.update': 'AI budget mode updated',
  'ai.budget.model.update': 'AI budget model updated',
  'ai.budget.policy.enable': 'AI budget enabled',
  'ai.budget.policy.update': 'AI budget updated',
  'ai.budget.unknown.reconcile': 'AI provider outcome reconciled',
  'ai.budget.settled.adjust': 'AI spend adjusted',
  'ai.tool.executed': 'AI tool execution recorded',
  'client.create': 'Customer created',
  'client.update': 'Customer details updated',
  'client.activate': 'Customer activated',
  'client.deactivate': 'Customer deactivated',
  'client.delete': 'Customer deleted',
  'discount.apply': 'Discount applied',
  'inventory.adjust': 'Stock adjusted',
  'order.create': 'Order created',
  'order.update': 'Order details updated',
  'order.operations.update': 'Order operations updated',
  'order.confirm': 'Order confirmed',
  'order.complete': 'Order completed',
  'order.cancel': 'Order cancelled',
  'order.delete': 'Order deleted',
  'permissions.role.create': 'Access role created',
  'permissions.role.update': 'Access role updated',
  'permissions.user.update': 'User permissions updated',
  'pricing.update': 'Product pricing updated',
  'product.create': 'Product created',
  'product.update': 'Product details updated',
  'product.activate': 'Product activated',
  'product.deactivate': 'Product deactivated',
  'product.delete': 'Product deleted',
  'product.image.add': 'Product photo added',
  'product.image.delete': 'Product photo deleted',
  'product.image.main': 'Product main photo changed',
  'product.image.update': 'Product photo updated',
  'product.image.reorder': 'Product photos reordered',
  'settings.update': 'Store setting changed',
  'user.create': 'Staff account created',
  'user.update': 'Staff account updated',
  'user.activate': 'Staff account activated',
  'user.deactivate': 'Staff account deactivated',
}
export const recordLabels: Record<string, string> = {
  AiV2Approval: 'AI approval', AiV2BudgetPolicy: 'AI budget', AiV2ProviderModel: 'AI model',
  Client: 'Customer', Inventory: 'Inventory item', Order: 'Order', Product: 'Product',
  Role: 'Access role', SystemSetting: 'Store setting', User: 'Staff account',
}

export function eventLabel(code: string) {
  return eventLabels[code] ?? 'Workspace activity recorded'
}

export function recordTypeLabel(code: string) {
  return recordLabels[code] ?? 'Workspace record'
}
