<script setup lang="ts">
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import AdminActionGroup from '~/components/ui/actions/AdminActionGroup.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { InventoryItem, PaginatedMeta } from '~/utils/api/types'
import type { InventoryMovement, InventoryMovementType } from '~/utils/api/types'

const api = useApi()
const auth = useAuthStore()
const canAdjust = computed(() => auth.hasPermission('inventory.adjust'))
const rowActivation = useTableRowActivation()
const { setError, setSuccess, clear } = useFlash()

const tableColumns: DataTableColumn<InventoryItem>[] = [
  { key: 'product', label: 'Product', minWidth: '260px' },
  { key: 'productId', label: 'Status', width: '150px' },
  { key:'onHand', label:'On hand',width:'100px',align:'right' },
  { key:'reserved', label:'Reserved',width:'100px',align:'right' },
  { key:'daysLeft', label:'Days left', width:'100px',align:'right' },
  { key:'reorder', label:'Buy (30d)',width:'110px',align:'right' },
  { key: 'quantity', label: 'Available', width: '140px', align: 'right' },
  { key: 'updatedAt', label: 'Last updated', width: '180px' },
]
const items = ref<InventoryItem[]>([])
const meta = ref<PaginatedMeta | null>(null)
const totalItems = ref(0)
const lowStockItems = ref(0)
const outOfStockItems = ref(0)
const lowStockThreshold = ref<number | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const loading = ref(true)
const metricsLoading = ref(true)
const page = ref(1)
const search = ref('')
const route = useRoute()
const stockFilter = ref(route.query.outOfStock === 'true' ? 'zero' : route.query.lowStock === 'true' ? 'low' : '')
useListReturn(loading, { page, search, stockFilter })
const lowStock = computed(() => stockFilter.value === 'low')
const outOfStock = computed(() => stockFilter.value === 'zero')
const adjusting = ref<InventoryItem | null>(null)
const details = ref<InventoryItem | null>(null)
const movementRows = ref<InventoryMovement[]>([])
const movementMeta = ref<PaginatedMeta | null>(null)
const movementLoading = ref(false)
const movementError = ref('')
const movementPage = ref(1)
const quantityChange = ref(0)
const reason = ref('')
const customReason = ref('')
const saving = ref(false)
const requestId = ref(0)
let searchTimer: ReturnType<typeof setTimeout> | undefined

const resultUnits = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0))
const healthyItems = computed(() => Math.max(0, totalItems.value - lowStockItems.value - outOfStockItems.value))
const projectedQuantity = computed(() => (adjusting.value?.quantity ?? 0) + quantityChange.value)
const selectedReason = computed(() => reason.value === 'Other' ? customReason.value.trim() : reason.value)
const canApplyAdjustment = computed(() =>
  canAdjust.value && !!adjusting.value
  && Number.isInteger(quantityChange.value)
  && quantityChange.value !== 0
  && projectedQuantity.value >= 0
  && !!selectedReason.value
  && !saving.value,
)

const minimumRow=ref<InventoryItem|null>(null)
const minimumText=ref('')
function editMinimum(row:InventoryItem) {
  minimumText.value=row.minimum?.toString()??''
  minimumRow.value=row
}
const http = useApiClient()
const batchMode = ref(false)
const adjustments = ref<Record<string,number>>({})
async function submitBatch(){
  const changes = items.value.filter(row=>adjustments.value[row.productId]).map(row=>({productId:row.productId,quantityChange:adjustments.value[row.productId],reason:'Manual batch adjustment'}))
  if (!changes.length || saving.value || !canAdjust.value || !await ask('Apply '+changes.length+' stock adjustments?')) return
  saving.value=true
  try {
    const {failed}=await http.post<{failed:string[]}>('/operations/stock',{items:changes})
    adjustments.value={}
    batchMode.value=false
    if(failed.length) setError(new Error('Failed adjustments: '+items.value.filter(i=>failed.includes(i.productId)).map(i=>i.product?.sku).join(', ')))
    else setSuccess('Stock updated')
  } catch(error){adjustments.value={};setError(error)} finally { saving.value=false; await load() }
}
async function setMinimum(row: InventoryItem) {
  const input=minimumText.value
  if(input==null) return
  const minimum=input.trim()?Number(input):null
  if(minimum!=null && (!Number.isInteger(minimum)||minimum<0)) return setError(new Error('Enter a non-negative integer'))
  try {
    await http.patch('/operations/minimum/'+row.productId,{minimum})
    minimumRow.value=null
    row.minimum=minimum
    await load()
  } catch(error){setError(error)}
}

const tableError = ref<string | null>(null)
async function load() {
  tableError.value = null
  const currentRequest = ++requestId.value
  loading.value = true
  try {
    const result = await api.inventory.list({
      summary:'true',
      page: page.value,
      limit: 20,
      search: search.value.trim() || undefined,
      lowStock: lowStock.value || undefined,
      outOfStock: outOfStock.value || undefined,
    })
    if (currentRequest !== requestId.value) return
    items.value = result.data
    meta.value = result.meta
    if(result.summary){
      totalItems.value=result.summary.total
      lowStockItems.value=result.summary.lowStock
      outOfStockItems.value=result.summary.outOfStock
      lowStockThreshold.value=result.summary.threshold
    }
    metricsLoading.value=false
  } catch (e) {
    if (currentRequest === requestId.value) { tableError.value = e instanceof Error ? e.message : 'Unable to load stock'; setError(e) }
  } finally {
    if (currentRequest === requestId.value) { loading.value = false; metricsLoading.value=false }
  }
}

function applyFilters() {
  page.value = 1
  void load()
}

function resetFilters() {
  search.value = ''
  stockFilter.value = ''
  page.value = 1
  void load()
}

watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(applyFilters, 450)
})

watch(stockFilter, applyFilters)

function openAdjust(item: InventoryItem) {
  if (!canAdjust.value) return
  adjusting.value = item
  quantityChange.value = 0
  reason.value = ''
  customReason.value = ''
}

async function openDetails(item: InventoryItem) {
  details.value = item
  movementPage.value = 1
  movementRows.value = []
  movementMeta.value = null
  movementError.value = ''
  await loadMovements(item.productId, 1)
}

async function loadMovements(productId: string, targetPage: number) {
  movementLoading.value = true
  movementError.value = ''
  try {
    const response = await api.inventory.movements(productId, { page: targetPage, limit: 8 })
    if (details.value?.productId !== productId) return
    movementRows.value = response.data
    movementMeta.value = response.meta
    movementPage.value = targetPage
  } catch (error) {
    if (details.value?.productId !== productId) return
    movementError.value = error instanceof Error ? error.message : 'Could not load stock history.'
  } finally {
    if (details.value?.productId === productId) movementLoading.value = false
  }
}

function closeDetails() {
  details.value = null
  movementRows.value = []
  movementMeta.value = null
  movementError.value = ''
}

function closeAdjust() {
  if (saving.value) return
  adjusting.value = null
}

function setQuantityDelta(delta: number) {
  quantityChange.value += delta
}

async function submitAdjust() {
  if (!adjusting.value || !canApplyAdjustment.value) return
  clear()
  saving.value = true
  const productId = adjusting.value.productId
  const payload = {
    quantityChange: quantityChange.value,
    reason: selectedReason.value,
  }
  try {
    await useToast().promise(
      api.inventory.adjust(productId, payload),
      {
        loading: 'Updating stock…',
        success: 'Inventory updated',
        error: (e) => e instanceof Error ? e.message : 'Unable to update inventory',
      },
    )
    adjusting.value = null
    await load()
  } catch {
    // Toast engine already surfaced the error.
  } finally {
    saving.value = false
  }
}

function stockStatus(row:InventoryItem) {
  const quantity=row.quantity
  const threshold=row.minimum??lowStockThreshold.value
  if (quantity <= 0) return { label: 'Out of stock', className: 'inventory-status-empty' }
  if (threshold == null) return { label: 'In stock', className: '' }
  if (quantity <= threshold) return { label: 'Low stock', className: 'inventory-status-low' }
  return { label: 'In stock', className: 'inventory-status-ok' }
}

function formatUpdatedAt(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date)
}

function movementLabel(type: InventoryMovementType) {
  const labels: Record<InventoryMovementType, string> = {
    INBOUND: 'Stock added',
    ADJUSTMENT: 'Manual adjustment',
    ORDER_DEDUCT: 'Order fulfilled',
    ORDER_RETURN: 'Order returned',
  }
  return labels[type]
}

function formatMovementDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date)
}

function productInitials(item: InventoryItem) {
  return (item.product?.name || 'P')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase()
}

function onInventoryShortcut(event: KeyboardEvent) {
  if (!event.defaultPrevented && event.shiftKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (!searchInput.value) {
      document.querySelector<HTMLButtonElement>('[data-table-id=inventory] .mobile-filter-toggle')?.click()
      void nextTick(() => nextTick(() => searchInput.value?.focus()))
    } else searchInput.value.focus()
  }
}

onMounted(() => {
  document.addEventListener('keydown', onInventoryShortcut)
})

onNuxtReady(() => {
  void load()
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  document.removeEventListener('keydown', onInventoryShortcut)
})
const ask = useConfirmation()
useAiPageContext(()=>({filters:stockFilter.value}))
</script>

<template>
  <div class="inventory-page">
    <FlashAlerts />

    <AdminPageHeader title="Inventory" description="Monitor and adjust stock levels."><template #actions><div class="inventory-heading-note">
        <span class="inventory-live-dot" />
        <span>Default minimum <strong>{{ lowStockThreshold == null ? '—' : lowStockThreshold + ' units' }}</strong></span>
      </div></template></AdminPageHeader>

    <section class="inventory-summary" aria-label="Inventory summary">
      <article class="inventory-stat-card">
        <div class="inventory-stat-icon"><i class="bi bi-grid-3x3-gap" /></div>
        <div class="inventory-stat-copy">
          <span>Tracked products</span>
          <strong>{{ metricsLoading ? '—' : totalItems.toLocaleString('en-US') }}</strong>
          <small>Products with stock records</small>
        </div>
        <span class="inventory-stat-index">01</span>
      </article>
      <article class="inventory-stat-card inventory-stat-attention">
        <div class="inventory-stat-icon"><i class="bi bi-exclamation-triangle" /></div>
        <div class="inventory-stat-copy">
          <span>Needs attention</span>
          <strong>{{ metricsLoading ? '—' : (lowStockItems + outOfStockItems).toLocaleString('en-US') }}</strong>
          <small>At or below the product minimum</small>
        </div>
        <span class="inventory-stat-index">02</span>
      </article>
      <article class="inventory-stat-card">
        <div class="inventory-stat-icon"><i class="bi bi-check2-circle" /></div>
        <div class="inventory-stat-copy">
          <span>Healthy stock</span>
          <strong>{{ metricsLoading ? '—' : healthyItems.toLocaleString('en-US') }}</strong>
          <small>Above the reorder threshold</small>
        </div>
        <span class="inventory-stat-index">03</span>
      </article>
      <article class="inventory-stat-card inventory-stat-visible">
        <div class="inventory-stat-icon"><i class="bi bi-stack" /></div>
        <div class="inventory-stat-copy">
          <span>Units on this page</span>
          <strong>{{ loading ? '—' : resultUnits.toLocaleString('en-US') }}</strong>
          <small>Sum of visible quantities</small>
        </div>
        <span class="inventory-stat-index">04</span>
      </article>
    </section>

    <section class="inventory-workspace data-table-card" aria-labelledby="inventory-list-title" :aria-busy="loading">
      <header class="inventory-workspace-header">
        <div class="inventory-title">
          <h2 id="inventory-list-title">Product levels</h2>
          <span v-if="meta" class="inventory-result-count">Showing {{ items.length }} of {{ meta.total }}</span>
        </div>
        <AdminActionGroup v-if="canAdjust" aria-label="Stock adjustments">
          <AdminActionButton :disabled="saving" @click="batchMode = !batchMode; adjustments = {}">
            {{ batchMode ? 'Cancel' : 'Adjust multiple' }}
          </AdminActionButton>
          <AdminActionButton v-if="batchMode" variant="primary" :disabled="saving" @click="submitBatch">
            Apply changes on this page
          </AdminActionButton>
        </AdminActionGroup>
      </header>
      <DataTable table-id="inventory" :actions-width="112" :columns="tableColumns" :rows="items.map(item => ({ ...item, id: item.productId }))" :loading="loading" :error="tableError" @retry="load()" :meta="meta" :show-page-size="false" @page-change="p => { page = p; load() }" :has-active-filters="!!(search || stockFilter)" @row-activate="openDetails" empty-title="No inventory yet">
        <template #toolbar>
          <form class="inventory-toolbar" role="search" @submit.prevent="applyFilters">
            <div class="inventory-search">
              <i class="bi bi-search" aria-hidden="true" />
              <input
                aria-label="Search products by name or SKU"
                ref="searchInput"
                v-model="search"
                type="search"
                autocomplete="off"
                placeholder="Search product or SKU…"
              >
              <kbd v-if="!search" aria-hidden="true">⌘ ⇧ K</kbd>
              <button v-else type="button" aria-label="Clear search" @click="search = ''">
                <i class="bi bi-x-lg" />
              </button>
            </div>
            <button
              type="button"
              class="inventory-filter-chip"
              :class="{ 'is-active': lowStock }"
              :aria-pressed="lowStock"
              @click="stockFilter = lowStock ? '' : 'low'"
            >
              Low stock
              <span>{{ metricsLoading ? '—' : lowStockItems.toLocaleString('en-US') }}</span>
            </button>
            <button
              type="button"
              class="inventory-filter-chip"
              :class="{ 'is-active': outOfStock }"
              :aria-pressed="outOfStock"
              @click="stockFilter = outOfStock ? '' : 'zero'"
            >
              Out of stock
              <span>{{ metricsLoading ? '—' : outOfStockItems.toLocaleString('en-US') }}</span>
            </button>
            <button
              v-if="search || stockFilter"
              type="button"
              class="inventory-clear-filters"
              @click="resetFilters"
            >
              Clear filters
            </button>
          </form>
        </template>
        <template #cell-product="{ row: item }">
                <div class="inventory-product-cell">
                  <span class="inventory-product-avatar" :class="{ 'is-low': item.quantity <= (item.minimum ?? lowStockThreshold ?? 0) }">
                    {{ productInitials(item) }}
                  </span>
                  <span class="inventory-product-copy">
                    <span class="inventory-product-name">
                      {{ item.product?.name || item.productId }}
                    </span>
                    <span class="inventory-product-sku">{{ item.product?.sku || item.productId }}</span>
                  </span>
                </div>
              </template>
        <template #cell-productId="{ row: item }">
                <AdminStatusBadge :value="stockStatus(item).label" />
              </template>
        <template #cell-quantity="{ row: item }">
                <div class="inventory-quantity-cell">
                  <strong :class="{ 'is-low': item.quantity <= (item.minimum ?? lowStockThreshold ?? 0) }">
                    {{ item.quantity.toLocaleString('en-US') }}
                  </strong>
                  <span>{{ item.product?.unit || 'units' }}</span>
                  <small v-if="lowStockThreshold != null && item.quantity > 0 && item.quantity <= (item.minimum ?? lowStockThreshold)">Min {{ item.minimum ?? lowStockThreshold }}</small>
                </div>
              </template>
        <template #cell-onHand="{row}">{{ row.onHand ?? '—' }}</template>
        <template #cell-reserved="{row}">{{ row.reserved ?? '—' }}</template>
        <template #cell-daysLeft="{row}">
          <span title="Estimated full days of available stock based on completed orders placed in the last 30 days. A dash means no recent sales.">{{ row.daysLeft ?? '—' }}</span>
        </template>
        <template #cell-reorder="{row}">{{ row.reorder ?? '—' }}</template>
        <template #cell-updatedAt="{ row: item }">
                <time v-if="item.updatedAt" class="inventory-updated" :datetime="item.updatedAt">
                  {{ formatUpdatedAt(item.updatedAt) }}
                </time>
                <span v-else class="inventory-updated">—</span>
              </template>
        <template #actions="{ row: item }">
                <div class="inventory-row-actions">
                  <input v-if="batchMode && canAdjust" type="number" step="1" class="form-control form-control-sm" :aria-label="'Change units for '+item.product?.sku" v-model.number="adjustments[item.productId]" @click.stop>
                  <button
                    type="button"
                    v-else-if="canAdjust"
                    class="btn btn-sm inventory-adjust-button"
                    :aria-label="`Adjust stock for ${item.product?.name || item.productId}`"
                    @click="openAdjust(item)"
                  >
                    <i class="bi bi-sliders2-vertical" /> Adjust
                  </button>
                </div>
              </template>
      </DataTable>

      <div class="inventory-table-footer">
        <span>Stock changes are recorded in the audit log.</span>

      </div>
    </section>

    <AdminModal
      :model-value="!!details"
      title="Product stock"
      :description="details?.product?.name || 'Inventory details and movement history'"
      size="wide"
      @update:model-value="(open) => { if (!open) closeDetails() }"
    >
      <div v-if="details" class="inventory-detail-modal">
        <section class="inventory-detail-overview" aria-label="Current stock details">
          <div class="inventory-detail-product">
            <span class="inventory-product-avatar" :class="{ 'is-low': details.quantity <= (details.minimum ?? lowStockThreshold ?? 0) }">
              {{ productInitials(details) }}
            </span>
            <div>
              <strong>{{ details.product?.name || details.productId }}</strong>
              <span>{{ details.product?.sku || details.productId }}</span>
            </div>
          </div>
          <AdminStatusBadge :value="stockStatus(details).label" />
          <div class="inventory-detail-quantity">
            <span>Available now</span>
            <strong>{{ details.quantity.toLocaleString('en-US') }} <small>{{ details.product?.unit || 'units' }}</small></strong>
          </div>
          <div class="inventory-detail-threshold">
            <span>Low-stock alert</span>
            <strong>{{ details.minimum ?? lowStockThreshold ?? '—' }}</strong>
            <button v-if="canAdjust" class="btn btn-sm btn-outline-secondary" @click="editMinimum(details)">Edit minimum</button>
          </div>
        </section>

        <section class="inventory-movement-section" aria-labelledby="inventory-movements-title">
          <header class="inventory-movement-heading">
            <div>
              <h3 id="inventory-movements-title">Stock history</h3>
              <p>Recent changes, including adjustments and fulfilled orders.</p>
            </div>
            <span v-if="movementMeta" class="inventory-movement-count">
              {{ movementMeta.total }} {{ movementMeta.total === 1 ? 'event' : 'events' }}
            </span>
          </header>

          <AdminContentSkeleton v-if="movementLoading" label="Loading stock history" :rows="3" />
          <div v-else-if="movementError" class="inventory-movement-state inventory-movement-error" role="alert">
            <i class="bi bi-exclamation-circle" />
            <span>{{ movementError }}</span>
            <button type="button" class="btn btn-sm btn-outline-secondary" @click="loadMovements(details!.productId, movementPage)">
              Retry
            </button>
          </div>
          <div v-else-if="!movementRows.length" class="inventory-movement-state">
            <i class="bi bi-clock-history" />
            <span>No stock changes recorded yet.</span>
          </div>
          <ol v-else class="inventory-movement-list">
            <li v-for="movement in movementRows" :key="movement.id" class="inventory-movement-row">
              <span class="inventory-movement-icon" :class="movement.quantityChange > 0 ? 'is-inbound' : 'is-outbound'">
                <i :class="movement.quantityChange > 0 ? 'bi bi-arrow-down-left' : 'bi bi-arrow-up-right'" />
              </span>
              <div class="inventory-movement-copy">
                <strong>{{ movementLabel(movement.type) }}</strong>
                <span>{{ movement.reason }}</span>
                <small>
                  {{ movement.createdBy ? `${movement.createdBy.firstName} ${movement.createdBy.lastName}` : 'Team member' }}
                  · {{ formatMovementDate(movement.createdAt) }}
                </small>
              </div>
              <div class="inventory-movement-quantities">
                <strong :class="movement.quantityChange > 0 ? 'is-inbound' : 'is-outbound'">
                  {{ movement.quantityChange > 0 ? '+' : '' }}{{ movement.quantityChange }}
                </strong>
                <span>{{ movement.quantityBefore }} → {{ movement.quantityAfter }}</span>
              </div>
            </li>
          </ol>
          <PaginationBar
            v-if="movementMeta && movementMeta.totalPages > 1"
            :meta="movementMeta"
            @change="(nextPage) => loadMovements(details!.productId, nextPage)"
          />
        </section>
      </div>
      <template #footer>
        <NuxtLink v-if="details" :to="`/products/${details.productId}`" class="btn btn-outline-secondary">
          <i class="bi bi-box-arrow-up-right me-1" /> Edit product
        </NuxtLink>
        <button v-if="details && canAdjust" type="button" class="btn btn-primary" @click="openAdjust(details); closeDetails()">
          <i class="bi bi-sliders2-vertical me-1" /> Adjust stock
        </button>
      </template>
    </AdminModal>

    <AdminModal
      :model-value="!!minimumRow" title="Minimum stock" @update:model-value="minimumRow=null">
      <form id="minimum-form" @submit.prevent="minimumRow && setMinimum(minimumRow)">
        <label class="form-label" for="minimum-units">Minimum units · leave blank for the default</label>
        <input id="minimum-units" v-model="minimumText" type="text" inputmode="numeric" pattern="[0-9]*" class="form-control">
      </form>
      <template #footer><button type="submit" form="minimum-form" class="btn btn-primary">Save changes</button></template>
    </AdminModal>
    <AdminModal
      :model-value="!!adjusting"
      title="Adjust stock"
      :description="adjusting?.product?.name || 'Update available product quantity'"
      @update:model-value="(open) => { if (!open) closeAdjust() }"
    >
      <form v-if="adjusting" id="inventory-adjust-form" class="inventory-adjust-form" @submit.prevent="submitAdjust">
        <div class="inventory-adjust-current">
          <span>Current available stock</span>
          <strong>{{ adjusting.quantity.toLocaleString('en-US') }} <small>{{ adjusting.product?.unit || 'units' }}</small></strong>
        </div>

        <fieldset class="inventory-delta-fieldset">
          <legend class="form-label">Quantity change</legend>
          <div class="inventory-delta-presets" aria-label="Quick quantity changes">
            <button type="button" @click="setQuantityDelta(-10)">−10</button>
            <button type="button" @click="setQuantityDelta(-1)">−1</button>
            <button type="button" @click="setQuantityDelta(1)">+1</button>
            <button type="button" @click="setQuantityDelta(10)">+10</button>
          </div>
          <input
            id="inventory-quantity-change"
            v-model.number="quantityChange"
            type="number"
            step="1"
            required
            class="form-control inventory-delta-input"
            aria-describedby="inventory-quantity-hint"
          >
          <small id="inventory-quantity-hint" class="inventory-field-hint">
            Use a positive number to add stock, or a negative number to remove it.
          </small>
        </fieldset>

        <div class="inventory-projection" :class="{ 'is-invalid': projectedQuantity < 0 }" aria-live="polite">
          <span>New available stock</span>
          <strong>{{ projectedQuantity.toLocaleString('en-US') }} <small>{{ adjusting.product?.unit || 'units' }}</small></strong>
          <span v-if="quantityChange !== 0" class="inventory-projection-delta">
            {{ quantityChange > 0 ? '+' : '' }}{{ quantityChange }} units
          </span>
          <span v-if="projectedQuantity < 0" class="inventory-projection-error">Stock cannot go below zero.</span>
        </div>

        <div class="admin-modal-field">
          <label for="inventory-adjust-reason" class="form-label">Reason for adjustment</label>
          <select id="inventory-adjust-reason" v-model="reason" class="form-select" required>
            <option disabled value="">Select a reason</option>
            <option>Restock</option>
            <option>Stock count correction</option>
            <option>Damaged or missing items</option>
            <option>Other</option>
          </select>
        </div>
        <div v-if="reason === 'Other'" class="admin-modal-field">
          <label for="inventory-custom-reason" class="form-label">Add a note</label>
          <input
            id="inventory-custom-reason"
            v-model="customReason"
            class="form-control"
            maxlength="240"
            placeholder="Describe the adjustment"
            required
          >
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-outline-secondary" :disabled="saving" @click="closeAdjust">
          Cancel
        </button>
        <button
          type="submit"
          form="inventory-adjust-form"
          class="btn btn-primary"
          :disabled="!canApplyAdjustment"
        >
          <i v-if="saving" class="bi bi-arrow-repeat me-1" />
          {{ saving ? 'Saving…' : 'Apply adjustment' }}
        </button>
      </template>
    </AdminModal>
  </div>
</template>
