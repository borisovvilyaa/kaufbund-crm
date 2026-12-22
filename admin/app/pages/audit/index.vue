<script setup lang="ts">
import { eventLabel, recordTypeLabel, eventLabels as actionLabels, recordLabels as entityLabels } from '~/utils/activity'
import { formatDateTime } from '~/utils/format'

import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { AuditLog, PaginatedMeta } from '~/utils/api/types'

const api = useApi()
const { setError } = useFlash()

const tableColumns: DataTableColumn<AuditLog>[] = [
  { key: 'createdAt', label: 'When', width: '185px' },
  { key: 'action', label: 'What happened', width: '280px', minWidth: '240px', maxWidth: '340px' },
  { key: 'entityType', label: 'Record', width: '230px' },
  { key: 'user', label: 'Performed by', width: '210px' },
]
const items = ref<AuditLog[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const page = ref(1)
const action = ref('')
const entityType = ref('')
const selectedEntry = ref<AuditLog | null>(null)
const previewOpen = ref(false)
const rowActivation = useTableRowActivation()

const metadataLabels: Record<string, string> = {
  orderNumber: 'Order number', totalAmount: 'Order total', hasDiscount: 'Discount used',
  orderDiscountType: 'Discount type', orderDiscountValue: 'Discount value', reason: 'Reason',
  clientId: 'Customer ID', source: 'Source', fields: 'Changed fields', changed: 'Changed fields',
  isActive: 'Active', name: 'Name', type: 'Type', email: 'Email', role: 'Role',
  retailPrice: 'Retail price', businessPrice: 'Business price', previousRetail: 'Previous retail price',
  previousBusiness: 'Previous business price', quantityChange: 'Quantity change',
  quantityBefore: 'Previous quantity', quantityAfter: 'New quantity',
  preservedOrderItems: 'Order lines retained', key: 'Setting', value: 'New value',
  permissions: 'Permissions', stockReturned: 'Stock returned',
  status: 'Order status', clientName: 'Customer', itemCount: 'Products in order',
  imageCount: 'Photos affected', files: 'Photo filenames', imageId: 'Photo ID',
  alt: 'Photo description', isMain: 'Main photo', wasMain: 'Was main photo',
}
const productFieldLabels: Record<string, string> = {
  inventoryQuantity: 'Inventory quantity', name: 'Product name', slug: 'URL slug',
  description: 'Description', sku: 'SKU', barcode: 'Barcode', brandId: 'Brand',
  categoryId: 'Category', retailPrice: 'Retail price', businessPrice: 'Business price',
  currency: 'Currency', unit: 'Unit',
}
const selectedMetadata = computed(() => {
  const metadata = selectedEntry.value?.metadata
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return []
  return Object.entries(metadata as Record<string, unknown>).filter(([key]) => key !== 'changes').map(([key, value]) => ({
    label: metadataLabels[key] || humanizeKey(key),
    value: key === 'fields' && Array.isArray(value) && selectedEntry.value?.entityType === 'Product'
      ? value.map(field => productFieldLabels[String(field)] || humanizeKey(String(field))).join(', ')
      : formatMetadataValue(value),
  }))
})
const selectedChanges = computed(() => {
  const metadata = selectedEntry.value?.metadata
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return []
  const changes = (metadata as Record<string, unknown>).changes
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return []
  return Object.entries(changes as Record<string, unknown>).map(([key, value]) => {
    const change = value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {}
    return {
      label: productFieldLabels[key] || humanizeKey(key),
      before: formatMetadataValue(change.before),
      after: formatMetadataValue(change.after),
    }
  })
})

function actionLabel(actionName: string) {
  return eventLabel(actionName)
}

function entityLabel(entityTypeName: string) {
  return recordTypeLabel(entityTypeName)
}

function humanizeKey(value: string) {
  return value.replace(/[._-]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
}

function formatMetadataValue(value: unknown): string {
  if (value == null || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.map(item => formatMetadataValue(item)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function actorLabel(entry: AuditLog) {
  if (!entry.user) return 'System / storefront'
  const name = `${entry.user.firstName || ''} ${entry.user.lastName || ''}`.trim()
  return name || entry.user.email || 'Team member'
}

function recordLabel(entry: AuditLog) {
  const metadata = entry.metadata
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    const values = metadata as Record<string, unknown>
    if (typeof values.orderNumber === 'string') return values.orderNumber
    if (typeof values.name === 'string') return values.name
    if (typeof values.sku === 'string') return values.sku
    if (typeof values.key === 'string') return values.key
  }
  if (entry.entityType === 'Product') return 'Product'
  return recordTypeLabel(entry.entityType)
}

const tableError = ref<string | null>(null)
let loadSequence = 0
async function load() {
  const sequence = ++loadSequence
  tableError.value = null
  loading.value = true
  try {
    const res = await api.audit.list({
      page: page.value,
      limit: 30,
      action: action.value || undefined,
      entityType: entityType.value || undefined,
    })
    if (sequence !== loadSequence) return
    items.value = res.data
    meta.value = res.meta
  } catch (e) {
    if (sequence !== loadSequence) return
    tableError.value = e instanceof Error ? e.message : 'Unable to load records'
    setError(e)
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

onNuxtReady(load)
</script>

<template>
  <div>
    <AdminPageHeader title="Activity log" description="Monitor changes and actions across your workspace."></AdminPageHeader>
    <FlashAlerts />

    <AdminModal v-model="previewOpen" :title="selectedEntry ? actionLabel(selectedEntry.action) : 'Event details'" :description="selectedEntry ? `${entityLabel(selectedEntry.entityType)} · ${recordLabel(selectedEntry)}` : 'Audit event'" size="wide">
      <div v-if="selectedEntry" class="audit-event-details">
        <div class="audit-event-summary"><span class="audit-event-icon"><i class="bi bi-clock-history" /></span><div><strong>{{ actionLabel(selectedEntry.action) }}</strong><span>{{ formatDateTime(selectedEntry.createdAt) }}</span></div></div>
        <dl class="audit-event-fields"><div><dt>Record</dt><dd>{{ entityLabel(selectedEntry.entityType) }} · {{ recordLabel(selectedEntry) }}</dd></div><div><dt>Performed by</dt><dd>{{ actorLabel(selectedEntry) }}<small v-if="selectedEntry.user?.email">{{ selectedEntry.user.email }}</small></dd></div><div v-if="selectedEntry.entityType !== 'Product'"><dt>Record ID</dt><dd class="audit-monospace">{{ selectedEntry.entityId || '—' }}</dd></div></dl>
        <section v-if="selectedChanges.length" class="audit-metadata"><h3>What changed</h3><dl class="audit-event-fields"><div v-for="item in selectedChanges" :key="item.label"><dt>{{ item.label }}</dt><dd><span class="audit-change-before">{{ item.before }}</span><span class="audit-change-arrow"> → </span><strong>{{ item.after }}</strong></dd></div></dl></section>
        <section v-if="selectedMetadata.length" class="audit-metadata"><h3>Event details</h3><dl class="audit-event-fields"><div v-for="item in selectedMetadata" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div></dl></section>
      </div>
      <template #footer><button type="button" class="btn btn-outline-secondary" @click="previewOpen = false">Close</button></template>
    </AdminModal>



    <DataTable table-id="audit" :columns="tableColumns" :rows="items" :meta="meta" :loading="loading" :has-active-filters="!!(action || entityType)" :error="tableError" @retry="load()" :show-page-size="false" @page-change="(p) => { page = p; load() }" @row-activate="(row) => { selectedEntry = row; previewOpen = true }">
      <template #toolbar>
    <form class="data-table-filter-form" @submit.prevent="() => { page = 1; load() }">
      <div class="col-md-4"><select v-model="action" class="form-select form-select-sm" aria-label="Filter by event" @change="page = 1; load()"><option value="">All events</option><option v-for="(label, key) in actionLabels" :key="key" :value="key">{{ label }}</option></select></div>
      <div class="col-md-3"><select v-model="entityType" class="form-select form-select-sm" aria-label="Filter by record type" @change="page = 1; load()"><option value="">All record types</option><option v-for="(label, key) in entityLabels" :key="key" :value="key">{{ label }}</option></select></div>
      <div class="col-auto">
        <button v-if="action || entityType" type="button" class="btn btn-sm btn-outline-secondary" @click="action = ''; entityType = ''; page = 1; load()">Clear filters</button>
      </div>
    </form>
      </template>
      <template #cell-createdAt="{ row: row }"><time class="audit-time" :datetime="row.createdAt">{{ formatDateTime(row.createdAt) }}</time></template>
      <template #cell-action="{ row: row }"><span class="audit-action-label">{{ actionLabel(row.action) }}</span><small class="audit-action-type">{{ entityLabel(row.entityType) }}</small></template>
      <template #cell-entityType="{ row: row }"><strong class="audit-record-label">{{ recordLabel(row) }}</strong><small v-if="row.entityId && row.entityType !== 'Product'" class="audit-record-id">ID {{ row.entityId.slice(0, 8) }}…</small></template>
      <template #cell-user="{ row: row }"><span class="audit-actor-label">{{ actorLabel(row) }}</span><small v-if="row.user?.email" class="audit-actor-email">{{ row.user.email }}</small></template>
    </DataTable>
  </div>
</template>
