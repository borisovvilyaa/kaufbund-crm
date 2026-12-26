<script setup lang="ts">
import { approvalAction } from '~/utils/approvalAction'
const props = defineProps<{ preview: { tool: string; items: Record<string, unknown>[] }; russian: boolean; pending: boolean }>()
const api = useApi()
const auth = useAuthStore()
const catalog = ref<Record<string, {name: string; sku: string}>>({})
// Older proposals contain only the stable product ID. Resolve it through the employee's catalog access.
watchEffect(async onCleanup => {
  let active = true
  onCleanup(() => { active = false })
  catalog.value = {}
  if (!import.meta.client || !props.pending || !auth.user?.permissions.includes('products.read')) return
  const ids = new Set(props.preview.items.filter(row => row.productId && !(props.preview.tool === 'crm_delete_products' && row.name && row.sku)).map(row => String(row.productId)))
  await Promise.all([...ids].filter(id => /^[0-9a-f-]{36}$/i.test(id)).map(async id => {
    try {
      const { name, sku } = await api.products.get(id)
      if (active) catalog.value[id] = { name, sku }
    } catch { /* The proposal retains its original ID when the catalog entry is unavailable. */ }
  }))
})
const fields: Record<string, [string, string]> = {
  productId: ['Product ID', 'Product ID'],
  orderId: ['Order ID', 'Order ID'],
  clientId: ['Customer ID', 'Customer ID'],
  brandId: ['Brand ID', 'Brand ID'],
  category: ['Category','Category'], brand: ['Brand','Brand'], categoryNote: ['Category missing','Category missing'],
  categoryId: ['Category ID', 'Category ID'],
  imageId: ['Image ID', 'Image ID'],
  quantityChange: ['Stock change', 'Stock change'],
  initialQuantity: ['Opening stock', 'Opening stock'],
  inventoryQuantity: ['New stock', 'New stock'],
  reason: ['Reason', 'Reason'],
  isActive: ['Active', 'Active'],
  description: ['Description', 'Description'],
  roleName: ['Role', 'Role'],
  userId: ['Employee ID', 'Employee ID'],
  key: ['Setting', 'Setting'],
  value: ['New value', 'New value'],
  clearFields: ['Clear fields', 'Clear fields'],
  ids: ['Image order', 'Image order'],
  permissionCodes: ['Permissions', 'Permissions'],
  firstName: ['First name', 'First name'],
  lastName: ['Last name', 'Last name'],
  name: ['Name', 'Name'], sku: ['SKU', 'SKU'], companyName: ['Company', 'Company'],
  totalAmount: ['Total', 'Total'], lineCount: ['Lines', 'Lines'],
  orderNumber: ['Order', 'Order'], quantity: ['Quantity', 'Quantity'], status: ['Status', 'Status'],
  currency: ['Currency', 'Currency'], retailPrice: ['Retail price', 'Retail price'],
  purchasePrice: ['Purchase price', 'Purchase price'], weightGrams: ['Weight (g)', 'Weight (g)'],
  businessPrice: ['Business price', 'Business price'], internalNotes: ['Internal note', 'Internal note'],
  note: ['Note', 'Note'], notes: ['Notes', 'Notes'], paymentTerms: ['Payment terms', 'Payment terms'],
  requestedDeliveryDate: ['Requested delivery', 'Requested delivery'],
  customerPoNumber: ['Purchase order', 'Purchase order'],
}
const statuses: Record<string, [string, string]> = {
  DRAFT: ['Draft', 'Draft'], CONFIRMED: ['Confirmed', 'Confirmed'],
  COMPLETED: ['Completed', 'Completed'], CANCELLED: ['Cancelled', 'Cancelled'],
}
const label = (pair: [string, string]) => pair[0]
const title = computed(() => approvalAction(props.preview.tool, props.russian))
const deleting = computed(() => /^crm_(delete|remove)_/.test(props.preview.tool))
const adding = computed(() => props.preview.tool.startsWith('crm_create_'))
const consequences: Record<string, [string, string]> = {
  crm_delete_products: ['This permanently removes the selected products from the catalog. Existing orders are kept.', 'This permanently removes the selected products from the catalog. Existing orders are kept.'],
  crm_delete_clients: ['This permanently removes the selected customers without orders.', 'This permanently removes the selected customers without orders.'],
  crm_delete_orders: ['This permanently removes the selected eligible orders.', 'This permanently removes the selected eligible orders.'],
  crm_delete_brands: ['This removes the selected brands if no products use them.', 'This removes the selected brands if no products use them.'],
  crm_delete_categories: ['This removes the selected empty categories.', 'This removes the selected empty categories.'],
}
const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const entries = (row: Record<string, unknown>) => Object.entries(row).filter(([key, value]) => !(key === "categoryId" && row.category || key === "brandId" && row.brand) && value != null && (['number', 'string', 'boolean'].includes(typeof value) || (Array.isArray(value) && value.every(item => typeof item === 'string'))))
function money(value: unknown, currency: unknown) {
  if (typeof currency !== 'string' || value == null || !Number.isFinite(Number(value))) return '—'
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).format(Number(value)) }
  catch { return '—' }
}
function lines(state: Record<string, unknown> | null) {
  return Array.isArray(state?.lines) ? state.lines.map(record).filter(row => row !== null) : []
}
function status(value: unknown) {
  return label(statuses[String(value)] ?? ['—', '—'])
}
</script>

<template>
  <section class="approval-preview" :class="{ destructive: deleting }">
    <header class="action-heading">
      <i class="bi" :class="deleting ? 'bi-trash3' : adding ? 'bi-plus-lg' : 'bi-pencil'" aria-hidden="true" />
      <div><small>{{ pending ? label(['Awaiting confirmation', 'Awaiting confirmation']) : label(['Requested action', 'Requested action']) }}</small>
        <h3>{{ title }}</h3></div>
      <span>{{ label(['Items', 'Items']) }} · {{ preview.items.length }}</span>
    </header>
    <p v-if="pending && consequences[preview.tool]" class="product-delete-note">{{ label(consequences[preview.tool]!) }}</p>
    <AiProductApprovalTable v-if="preview.tool === 'crm_create_products'" :items="preview.items" />
    <template v-else-if="preview.tool === 'crm_delete_products'">
      <ul class="product-delete-list">
        <li v-for="(row, index) in preview.items" :key="index">
          <strong>{{ row.name || catalog[String(row.productId)]?.name || label(['Product', 'Product']) }}</strong>
          <span v-if="row.sku || catalog[String(row.productId)]">{{ label(fields.sku!) }}: {{ row.sku || catalog[String(row.productId)]?.sku }}</span>
          <span v-else-if="row.productId">{{ label(['Product ID', 'Product ID']) }}: {{ row.productId }}</span>
          <span v-else-if="!row.name">{{ label(['Product details unavailable', 'Product details unavailable']) }}</span>
        </li>
      </ul>
    </template>
    <template v-else>

      <div v-for="(row, index) in preview.items" :key="index" class="approval-record">
        <template v-if="record(row.before) && record(row.after)">
          <h4>{{ row.orderNumber }}</h4>
          <div class="approval-comparison">
            <div v-for="side in (['before', 'after'] as const)" :key="side">
              <strong>{{ side === 'before' ? label(['Before', 'Before']) : label(['After', 'After']) }}</strong>
              <p>{{ record(row[side])?.customer }} · {{ status(record(row[side])?.status) }}</p>
              <ul>
                <li v-for="(line, lineIndex) in lines(record(row[side]))" :key="lineIndex">
                  {{ line.name }} × {{ line.quantity }} · {{ money(line.total, row.currency) }}
                </li>
              </ul>
              <p><strong>{{ label(['Total', 'Total']) }} {{ money(record(row[side])?.total, row.currency) }}</strong></p>
              <p v-if="record(row[side]) && 'internalNotes' in record(row[side])!">
                {{ label(fields.internalNotes!) }} · {{ record(row[side])?.internalNotes || '—' }}
              </p>
            </div>
          </div>
        </template>
        <template v-else>
        <h4 v-if="catalog[String(row.productId)]">{{ catalog[String(row.productId)]?.name }} · {{ catalog[String(row.productId)]?.sku }}</h4>
        <dl v-if="entries(row).length">
          <template v-for="[key, value] in entries(row)" :key="key">
            <dt>{{ fields[key] ? label(fields[key]!) : key }}</dt><dd>{{ key === 'status' ? status(value) : key === 'totalAmount' ? money(value, row.currency) : typeof value === 'boolean' ? (value ? label(['Yes', 'Yes']) : label(['No', 'No'])) : Array.isArray(value) ? value.join(', ') : value }}</dd>
          </template>
        </dl>
        <ul v-if="Array.isArray(row.items)">
          <li v-for="line in row.items" :key="String(line.productId)">{{ label(fields.productId!) }}: {{ line.productId }} × {{ line.quantity }}</li>
        </ul>
        <p v-else-if="!entries(row).length">{{ label(['Details unavailable', 'Details unavailable']) }}</p>
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
.approval-preview { width: 100%; min-width: 0; --action-color: var(--admin-ink); }
.destructive { --action-color: var(--admin-ink); }
.action-heading { display: flex; align-items: center; gap: .75rem; }
.action-heading i { display: grid; place-items: center; color: var(--action-color); border: 1px solid var(--admin-border); background: var(--admin-surface-soft); border-radius: 10px; width: 2.45rem; height: 2.45rem; flex-shrink: 0; }
.action-heading small { font-size: .73rem; color: #60655e; }
.action-heading h3 { margin: .1rem 0 0; font-size: 1rem; line-height: 1.25; }
.action-heading > span { margin-left: auto; font-size: .77rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
.approval-record { border-top: 1px solid var(--admin-border, #deded9); padding-top: .5rem; }
.approval-record dd { min-width: 0; }

.product-delete-note { margin: .35rem 0 .65rem; }
.product-delete-list { margin: 0; padding: 0; list-style: none; }
.product-delete-list li { display: flex; flex-wrap: wrap; gap: .15rem .65rem; padding: .4rem 0; border-top: 1px solid #e1e6e2; overflow-wrap: anywhere; }
.product-delete-list span { color: #48534b; }
.approval-record { margin-top: .5rem; }
.approval-record h4 { font-size: .95rem; }
.approval-comparison { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .75rem; }
.approval-comparison > div { background: #fff; padding: .65rem; border: 1px solid #e1e6e2; border-radius: .4rem; }
.approval-record dl { display: grid; grid-template-columns: minmax(6rem, 38%) minmax(0, 1fr); gap: .25rem .75rem; }
.approval-record dd, .approval-record p { margin: .25rem 0; overflow-wrap: anywhere; }
.approval-record ul { margin: .25rem 0; padding-left: 1.15rem; }
</style>
