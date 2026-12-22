<script setup lang="ts">
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import AdminActionGroup from '~/components/ui/actions/AdminActionGroup.vue'
import { formatDateOnly } from '~/utils/format'
import { statusLabel } from '~/utils/format'
import { formatDateTime } from '~/utils/format'

import type { Order, OrderStatus, PaginatedMeta } from '~/utils/api/types'
import { formatMoney } from '~/utils/format'
import DataTableRowActions from '~/components/ui/table/DataTableRowActions.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import AdminDrawer from '~/components/ui/drawer/AdminDrawer.vue'

definePageMeta({ scrollToTop: (_to, from) => !/^\/orders\/[^/]+$/.test(from.path) })

const api = useApi()
const newlyCreatedOrderId = useState<string | null>('newly-created-order-id', () => null)
const animatedOrderId = ref<string | null>(null)
const newOrderAnnouncement = ref('')
let animationTimer: ReturnType<typeof setTimeout> | undefined
const auth = useAuthStore()
const { setError, setSuccess, clear } = useFlash()

const columns: DataTableColumn<Order>[] = [
  { key: 'orderNumber', label: 'Order #', width: '160px', required: true },
  { key: 'client', label: 'Customer', width: '28%', minWidth: '220px', maxWidth: '360px', required: true },
  { key: 'status', label: 'Status', width: '140px' },
  { key: 'totalAmount', label: 'Total', width: '140px', align: 'right', sortable: true },
  { key: 'createdAt', label: 'Created', width: '175px', sortable: true, hideable: true },
]
const tableError = ref<string | null>(null)
function selectOrders(ids: string[]) {
  selectedIds.value = ids
  selectedOrdersMap.value = Object.fromEntries([...Object.values(selectedOrdersMap.value), ...items.value]
    .filter(order => ids.includes(order.id)).map(order => [order.id, order]))
}
function sortColumn(key: string) {
  sorting.value = `${key}:${sorting.value === key + ':desc' ? 'asc' : 'desc'}`
  applyFilters()
}
const items = ref<Order[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const route = useRoute()
const router = useRouter()
const listReturn = useState<{ url: string; detail: string; y: number } | null>('order-list-return', () => null)
onBeforeRouteLeave((to, from) => {
  listReturn.value = /^\/orders\/[^/]+$/.test(to.path)
    ? { url: from.fullPath, detail: to.path, y: window.scrollY } : null
})
function toggleStatus(next: 'DRAFT' | 'CONFIRMED') {
  status.value = status.value === next ? '' : next
  applyFilters()
}
const page = ref(1)
const status = ref<OrderStatus | ''>('')
const search = ref('')
const dateFrom = ref('')
const sorting = ref('createdAt:desc')
let loadSequence = 0
let searchDebounce: ReturnType<typeof setTimeout> | undefined
const summary = ref<{
  total: number
  confirmed: number | null
  draft: number | null
  completed: number | null
  pageCompletedByCurrency: Array<{ currency: string; amount: number }>
}>({ total: 0, confirmed: null, draft: null, completed: null, pageCompletedByCurrency: [] })
const http = useApiClient()

function readFilters() {
  const pageNumber = Number(route.query.page)
  page.value = Number.isSafeInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1
  const orderStatus = route.query.status
  status.value = orderStatus === 'DRAFT' || orderStatus === 'CONFIRMED' ||
    orderStatus === 'COMPLETED' || orderStatus === 'CANCELLED' ? orderStatus : ''
  search.value = typeof route.query.search === 'string' ? route.query.search : ''
  const since = route.query.dateFrom
  dateFrom.value = typeof since === 'string' && !Number.isNaN(Date.parse(since)) ? new Date(since).toISOString() : ''
  sorting.value = route.query.sort === 'createdAt:asc' || route.query.sort === 'totalAmount:desc' ||
    route.query.sort === 'totalAmount:asc' ? route.query.sort : 'createdAt:desc'
}
readFilters()

function navigateFilters() {
  const query = { ...route.query }
  for (const key of ['page', 'status', 'search', 'sort', 'dateFrom']) delete query[key]
  if (page.value > 1) query.page = String(page.value)
  if (status.value) query.status = status.value
  if (search.value.trim()) query.search = search.value.trim()
  if (sorting.value !== 'createdAt:desc') query.sort = sorting.value
  if (dateFrom.value) query.dateFrom = dateFrom.value
  return router.push({ query })
}
const selectedIds = ref<string[]>([])
const selectedOrdersMap = ref<Record<string, Order>>({})
const bulkBusy = ref(false)
const bulkDeleteModalOpen = ref(false)

const previewOpen = ref(false)
const previewLoading = ref(false)
const previewError = ref<string | null>(null)
const previewOrder = ref<Order | null>(null)
const previewActionBusy = ref(false)
const previewRequestId = ref<string | null>(null)

const canConfirm = computed(() => auth.hasPermission('orders.update') && auth.hasPermission('orders.confirm'))
const canComplete = computed(() => auth.hasPermission('orders.update'))
const canDelete = computed(() => auth.hasPermission('orders.delete'))

const selectedOrders = computed(() =>
  selectedIds.value
    .map(id => selectedOrdersMap.value[id])
    .filter((o): o is Order => Boolean(o)),
)



const draftSelectedCount = computed(
  () => selectedOrders.value.filter(o => o.status === 'DRAFT').length,
)

const completableSelectedCount = computed(
  () => selectedOrders.value.filter(o => canCompleteOrder(o)).length,
)

const deletableSelectedOrders = computed(
  () => selectedOrders.value.filter(o => isDeletableOrder(o)),
)

const nonDeletableSelectedCount = computed(
  () => selectedOrders.value.length - deletableSelectedOrders.value.length,
)

function isDeletableOrder(order: Order) {
  return order.status === 'DRAFT' || order.status === 'CONFIRMED' || order.status === 'CANCELLED'
}

function canCompleteOrder(order: Order) {
  if (!canComplete.value) return false
  if (order.status === 'CONFIRMED') return true
  if (order.status === 'DRAFT') return canConfirm.value
  return false
}

const decodeView = (url:string) => Array.from(new URLSearchParams(url.split('?')[1]).values()).join(' · ')
const savedFilters = ref<string[]>([])
const savedViews = computed(() => savedFilters.value.filter(url => url.startsWith('/orders?')))
const filtersActive = computed(() => !!(status.value || search.value || dateFrom.value || sorting.value !== 'createdAt:desc'))
const filterKey = () => 'order-views:' + auth.user?.id
onMounted(() => {
  try { savedFilters.value = JSON.parse(localStorage.getItem(filterKey()) || '[]') } catch {}
})
function changeView(url:string, remove=false) {
  savedFilters.value = remove ? savedFilters.value.filter(v=>v!==url) : [...new Set([...savedFilters.value,url])]
  try { localStorage.setItem(filterKey(),JSON.stringify(savedFilters.value)) } catch { setError(new Error('Cannot save views')) }
}

async function load() {
  tableError.value = null
  const sequence = ++loadSequence
  loading.value = true
  const sharedFilters = {
    search: search.value.trim() || undefined,
    dateFrom: dateFrom.value || undefined,
  }
  try {
    const res = await api.orders.list({
      page: page.value,
      limit: 20,
      ...sharedFilters,
      summary:'true',
      status: status.value || undefined,
      sortBy: sorting.value.startsWith('totalAmount:') ? 'totalAmount' : 'createdAt',
      sortOrder: sorting.value.endsWith(':asc') ? 'asc' : 'desc',
    })
    if (sequence !== loadSequence) return
    const recentId = newlyCreatedOrderId.value
    const recentOrder = recentId && page.value === 1 && !status.value && !search.value && !dateFrom.value && sorting.value === 'createdAt:desc' ? res.data.find(order => order.id === recentId) : undefined
    items.value = recentOrder ? [recentOrder, ...res.data.filter(order => order.id !== recentId)] : res.data
    if (recentOrder) {
      animatedOrderId.value = recentOrder.id
      newOrderAnnouncement.value = `Order ${recentOrder.orderNumber || ''} created and added to the top of the list.`
      newlyCreatedOrderId.value = null
      if (animationTimer) clearTimeout(animationTimer)
      animationTimer = setTimeout(() => { animatedOrderId.value = null }, 1800)
    }
    meta.value = res.meta
    summary.value.total = res.meta.total

    const revenueMap = new Map<string, number>()
    for (const order of res.data) {
      if (order.status !== 'COMPLETED') continue
      const currency = order.currency || 'USD'
      revenueMap.set(currency, (revenueMap.get(currency) || 0) + Number(order.totalAmount ?? order.total ?? 0))
    }
    summary.value.pageCompletedByCurrency = [...revenueMap.entries()].map(([currency, amount]) => ({ currency, amount }))

    summary.value.draft = res.summary?.DRAFT ?? 0
    summary.value.completed = res.summary?.COMPLETED ?? 0
    summary.value.confirmed = res.summary?.CONFIRMED ?? 0

    const nextMap = { ...selectedOrdersMap.value }
    for (const order of res.data) {
      if (selectedIds.value.includes(order.id)) {
        nextMap[order.id] = order
      }
    }
    selectedOrdersMap.value = nextMap
  } catch (e) {
    if (sequence === loadSequence) { tableError.value = e instanceof Error ? e.message : 'Unable to load orders'; setError(e) }
  } finally {
    if (sequence === loadSequence) {
      loading.value = false
      const saved = listReturn.value
      if (saved && saved.url === route.fullPath && !tableError.value) {
        listReturn.value = null
        await nextTick()
        requestAnimationFrame(() => {
          if (route.fullPath === saved.url) window.scrollTo(0, saved.y)
        })
      }
    }
  }
}

watch(() => route.query, () => {
  readFilters()
  void load()
})

watch(search, () => {
  if (searchDebounce) clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    const current = typeof route.query.search === 'string' ? route.query.search : ''
    if (search.value.trim() === current) return
    page.value = 1
    void navigateFilters()
  }, 300)
})


function orderTotal(o: Order) {
  return formatMoney(o.totalAmount ?? o.total ?? '0', o.currency)
}

function clearSelection() {
  selectedIds.value = []
  selectedOrdersMap.value = {}
}

function applyFilters() {
  page.value = 1
  clearSelection()
  void navigateFilters()
}

function clearFilters() {
  search.value = ''
  dateFrom.value = ''
  status.value = ''
  sorting.value = 'createdAt:desc'
  applyFilters()
}



type BulkAction = 'confirm' | 'complete' | 'delete'
type BulkFailure = { order: Order; message: string }
const bulkResult = ref<{ action: BulkAction; selected: number; succeeded: number; skipped: number; failures: BulkFailure[] } | null>(null)

async function runBulk(action: BulkAction, orders: Order[]) {
  if (!orders.length || bulkBusy.value) return
  clear()
  bulkBusy.value = true
  const result = { action, selected: orders.length, succeeded: 0, skipped: 0, failures: [] as BulkFailure[] }
  try {
    const eligible = orders.filter(order => action === 'confirm' ? order.status === 'DRAFT' : action === 'complete' ? canCompleteOrder(order) : isDeletableOrder(order))
    result.skipped = orders.length - eligible.length
    for (let i=0; i<eligible.length; i+=50) {
      const batch = eligible.slice(i,i+50)
      const ids = batch.map(o=>o.id)
      const {failed} = await http.post<{failed:string[]}>(action==='delete'?'/operations/orders/delete':'/operations/orders', action==='delete'?{ids}:{ids,action})
      for (const order of batch) {
        if (failed.includes(order.id)) result.failures.push({order,message:'Check current status, stock and permissions.'})
        else result.succeeded++
      }
    }
    bulkResult.value = result
    bulkDeleteModalOpen.value = false
    clearSelection()
    await load()
  } catch(error) { setError(error); await load() } finally {
    bulkBusy.value = false
  }
}

function bulkConfirm() {
  return runBulk('confirm', selectedOrders.value)
}

async function bulkMarkCompleted() {
  if (!await ask(`Complete ${completableSelectedCount.value} selected order(s)? Completed orders are locked.`)) return
  return runBulk('complete', selectedOrders.value)
}

function confirmBulkDelete() {
  return runBulk('delete', selectedOrders.value)
}

function retryFailedCompletion() {
  const result = bulkResult.value
  if (result?.action !== 'complete') return
  return runBulk('complete', result.failures.map(failure => failure.order))
}

async function openPreview(order: Order) {
  previewRequestId.value = order.id
  previewOrder.value = order
  previewError.value = null
  previewOpen.value = true
  previewLoading.value = true
  try {
    const detailed = await api.orders.get(order.id)
    if (previewRequestId.value !== order.id) return
    previewOrder.value = detailed
  } catch (e) {
    if (previewRequestId.value !== order.id) return
    previewError.value = e instanceof Error ? e.message : 'Unable to load order details'
    setError(e)
  } finally {
    if (previewRequestId.value === order.id) previewLoading.value = false
  }
}

async function confirmPreviewOrder() {
  const current = previewOrder.value
  if (!current || previewActionBusy.value || current.status !== 'DRAFT' || !canConfirm.value) return
  clear()
  previewActionBusy.value = true
  try {
    previewOrder.value = await api.orders.updateStatus(current.id, { status: 'CONFIRMED' })
    setSuccess(`Order ${current.orderNumber} marked as CONFIRMED`)
    await load()
  } catch (e) {
    setError(e)
  } finally {
    previewActionBusy.value = false
  }
}

async function completePreviewOrder() {
  const current = previewOrder.value
  if (!current || previewActionBusy.value || !canCompleteOrder(current)) return
  if (!await ask('Complete this order? Completed orders are locked.')) return
  clear()
  previewActionBusy.value = true
  try {
    previewOrder.value = await api.orders.complete(current.id)
    setSuccess(`Order ${current.orderNumber} marked as COMPLETED`)
    await load()
  } catch (e) {
    setError(e)
  } finally {
    previewActionBusy.value = false
  }
}





onNuxtReady(load)
onBeforeUnmount(() => {
  if (searchDebounce) clearTimeout(searchDebounce)
  if (animationTimer) clearTimeout(animationTimer)
})
const ask = useConfirmation()
useAiPageContext(()=>({ids:selectedIds.value.slice(), filters:status.value}))
</script>

<template>
  <div>
    <AdminPageHeader title="Orders" description="Manage and track customer orders."><template #actions><div class="orders-page-action">
        <NuxtLink to="/orders/new" class="order-create-button">
          <i class="bi bi-plus-lg" /> New order
        </NuxtLink>
      </div></template></AdminPageHeader>
    <section class="orders-summary-grid mb-3" aria-label="Orders summary">
      <article class="orders-summary-card">
        <p>{{ status || search || dateFrom ? 'Matching orders' : 'Total orders' }}</p>
        <strong>{{ summary.total.toLocaleString('en-US') }}</strong>
      </article>
      <article class="orders-summary-card">
        <p>Draft orders</p>
        <strong>{{ summary.draft == null ? '—' : summary.draft.toLocaleString('en-US') }}</strong>
      </article>
      <article class="orders-summary-card">
        <p>Completed orders</p>
        <strong>{{ summary.completed == null ? '—' : summary.completed.toLocaleString('en-US') }}</strong>
      </article>
      <article class="orders-summary-card">
        <p>Completed order value (this page)</p>
        <strong v-if="!summary.pageCompletedByCurrency.length">0</strong>
        <strong v-else class="orders-summary-revenue">
          <span v-for="entry in summary.pageCompletedByCurrency" :key="entry.currency">
            {{ formatMoney(entry.amount, entry.currency) }}
          </span>
        </strong>
      </article>
    </section>



    <section v-if="bulkResult" class="alert" :class="bulkResult.failures.length ? 'alert-warning' : 'alert-info'" aria-live="polite">
      <strong>Bulk {{ bulkResult.action }}</strong>
      <p class="mb-1">
        {{ bulkResult.selected }} selected · {{ bulkResult.succeeded }} succeeded ·
        {{ bulkResult.failures.length }} failed · {{ bulkResult.skipped }} skipped
      </p>
      <ul v-if="bulkResult.failures.length" class="mb-2">
        <li v-for="failure in bulkResult.failures" :key="failure.order.id">
          {{ failure.order.orderNumber || failure.order.id }} — {{ failure.message }}
        </li>
      </ul>
      <button
        v-if="bulkResult.action === 'complete' && bulkResult.failures.length"
        type="button"
        class="btn btn-sm btn-outline-secondary me-2"
        :disabled="bulkBusy"
        @click="retryFailedCompletion"
      >Retry failed orders</button>
      <button type="button" class="btn btn-sm btn-link" @click="bulkResult = null">Dismiss</button>
    </section>

    <p v-if="dateFrom" class="text-secondary small">Created since {{ formatDateTime(dateFrom) }}</p>


    <p class="visually-hidden" aria-live="polite">{{ newOrderAnnouncement }}</p>
    <DataTable table-id="orders" :columns="columns" :rows="items" :meta="meta" :loading="loading"
      :error="tableError" :row-class="o => o.id === animatedOrderId ? 'order-list-row order-row-new' : 'order-list-row'" selectable :selected-ids="selectedIds" :row-label="o => 'Preview ' + o.orderNumber"
      :has-active-filters="filtersActive" :sorting="sorting" :show-page-size="false"
      empty-title="No orders yet" @update:selected-ids="selectOrders" @row-activate="openPreview"
      @page-change="p => { page = p; navigateFilters() }" @sort="sortColumn" @retry="load">
      <template #toolbar>
        <form class="order-filter-bar" role="search" @submit.prevent="applyFilters">
          <div class="order-quick-status" role="group" aria-label="Quick status filters">
            <button type="button" class="btn btn-sm btn-outline-secondary" :class="{ active: status === 'DRAFT' }" :aria-pressed="status === 'DRAFT'" @click="toggleStatus('DRAFT')">Drafts · {{ summary.draft ?? '—' }}</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" :class="{ active: status === 'CONFIRMED' }" :aria-pressed="status === 'CONFIRMED'" @click="toggleStatus('CONFIRMED')">Confirmed · {{ summary.confirmed ?? '—' }}</button>
          </div>
          <label class="admin-table-search">
            <i class="bi bi-search" aria-hidden="true" />
            <input v-model="search" class="form-control" type="search" placeholder="Order, customer or PO…" aria-label="Search orders">
          </label>
          <div class="order-selects">
            <select v-model="status" class="form-select form-select-sm" aria-label="Order status" @change="applyFilters">
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <select v-model="sorting" class="form-select form-select-sm" aria-label="Sort orders" @change="applyFilters">
              <option value="createdAt:desc">Newest first</option>
              <option value="createdAt:asc">Oldest first</option>
              <option value="totalAmount:desc">Highest total first</option>
              <option value="totalAmount:asc">Lowest total first</option>
            </select>
          </div>
        </form>
        <div v-if="filtersActive || savedViews.length || route.fullPath.includes('?')" class="order-view-actions">
          <button v-if="filtersActive" type="button" class="btn btn-sm btn-link text-secondary" @click="clearFilters">Clear filters</button>
          <button v-if="route.fullPath.includes('?') && !savedViews.includes(route.fullPath)" type="button" class="btn btn-sm btn-outline-secondary" @click="changeView(route.fullPath)">Save view</button>
          <div v-for="url in savedViews" :key="url" class="btn-group">
            <NuxtLink class="btn btn-sm btn-outline-secondary" :to="url">{{ decodeView(url) }}</NuxtLink>
            <button type="button" class="btn btn-sm btn-outline-secondary" :aria-label="'Remove '+decodeView(url)" @click="changeView(url,true)">×</button>
          </div>
        </div>
      </template>
      <template #bulk>
    <div v-if="selectedIds.length" class="product-bulk-bar">
      <span><strong>{{ selectedIds.length }}</strong> selected</span>
      <div>
        <button
          v-if="canConfirm && draftSelectedCount > 0"
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="bulkBusy"
          @click="bulkConfirm"
        >
          Confirm ({{ draftSelectedCount }})
        </button>
        <button
          v-if="canComplete"
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="bulkBusy || completableSelectedCount === 0"
          @click="bulkMarkCompleted"
        >
          Mark completed
        </button>
        <button
          v-if="canDelete"
          type="button"
          class="btn btn-sm btn-outline-danger"
          :disabled="bulkBusy || deletableSelectedOrders.length === 0"
          @click="bulkDeleteModalOpen = true"
        >
          Delete
        </button>
        <button type="button" class="btn btn-sm btn-link" :disabled="bulkBusy" @click="clearSelection">Clear selection</button>
      </div>
    </div>

      </template>
      <template #cell-orderNumber="{ row: o }"><span class="data-table-identifier">{{ o.orderNumber || o.id.slice(0, 8) }}</span><small v-if="o.customerPoNumber" class="order-po-subline">PO {{ o.customerPoNumber }}</small></template>
      <template #cell-client="{ row: o }"><div class="order-list-customer"><strong>{{ o.client?.companyName || o.client?.name || o.clientId }}</strong><span v-if="o.client?.companyName && o.client?.name !== o.client?.companyName">{{ o.client?.name }}</span></div></template>
      <template #cell-status="{ row: o }"><OrderStatus :value="o.status" /></template>
      <template #cell-totalAmount="{ row: o }">{{ orderTotal(o) }}</template>
      <template #cell-createdAt="{ row: o }">{{ o.createdAt ? formatDateTime(o.createdAt) : '—' }}</template>
      <template #actions="{ row: o }">
        <DataTableRowActions>
          <NuxtLink :to="`/orders/${o.id}`" class="btn">View order</NuxtLink>
          <button type="button" class="btn" @click="openPreview(o)">Preview order</button>
          <NuxtLink v-if="auth.hasPermission('orders.update') && ['DRAFT','CONFIRMED'].includes(o.status)" :to="`/orders/${o.id}/edit`" class="btn">Edit order</NuxtLink>
        </DataTableRowActions>
      </template>
    </DataTable>

    <AdminModal v-model="bulkDeleteModalOpen" title="Delete selected orders" description="Permanently remove draft, confirmed, and cancelled orders. Stock quantities remain unchanged.">
      <div class="confirm-delete-content">
        <span class="confirm-delete-icon"><i class="bi bi-trash3" /></span>
        <p>
          Permanently delete <strong>{{ deletableSelectedOrders.length }}</strong> order{{ deletableSelectedOrders.length === 1 ? '' : 's' }}? Their line items will also be deleted and stock quantities will remain unchanged.
          <template v-if="nonDeletableSelectedCount > 0">
            <br><span>{{ nonDeletableSelectedCount }} completed order{{ nonDeletableSelectedCount === 1 ? '' : 's' }} cannot be deleted and will be skipped.</span>
          </template>
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-outline-secondary" :disabled="bulkBusy" @click="bulkDeleteModalOpen = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="bulkBusy" @click="confirmBulkDelete">
          <i class="bi bi-trash3 me-1" />{{ bulkBusy ? 'Deleting…' : 'Delete selected' }}
        </button>
      </template>
    </AdminModal>

    <AdminDrawer
      v-model="previewOpen"
      :title="previewOrder?.orderNumber || 'Order details'"
      :description="previewOrder?.client?.companyName || previewOrder?.client?.name || 'Order details'"
      width="560px"
    >
      <div v-if="previewLoading" class="order-preview-skeleton"><span v-for="item in 6" :key="item" class="skeleton-shape skeleton-line" :class="`skeleton-line-${item % 3}`" /></div>
      <div v-else-if="previewError" class="order-preview-error">
        <p>{{ previewError }}</p>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          @click="previewOrder ? openPreview(previewOrder) : undefined"
        >Retry</button>
      </div>
      <template v-else-if="previewOrder">
        <div class="order-preview-overview">
          <div><span>Status</span><strong><OrderStatus :value="previewOrder.status" /></strong></div>
          <div><span>Customer</span><strong>{{ previewOrder.client?.companyName || previewOrder.client?.name || '—' }}</strong></div>
          <div v-if="previewOrder.client?.email"><span>Email</span><strong>{{ previewOrder.client.email }}</strong></div>
          <div v-if="previewOrder.client?.phone"><span>Phone</span><strong>{{ previewOrder.client.phone }}</strong></div>
          <div><span>Created</span><strong>{{ previewOrder.createdAt ? formatDateOnly(previewOrder.createdAt) : '—' }}</strong></div>
          <div v-if="previewOrder.paymentMethod"><span>Offline payment</span><strong>{{ ({ CHECK: 'Check', CASH: 'Cash', CARD: 'Card' } as Record<string, string>)[previewOrder.paymentMethod] }}</strong></div>
          <div v-if="previewOrder.customerPoNumber"><span>Customer PO</span><strong>{{ previewOrder.customerPoNumber }}</strong></div>
          <div v-if="previewOrder.paymentTerms"><span>Payment terms</span><strong>{{ previewOrder.paymentTerms }}</strong></div>
          <div v-if="previewOrder.requestedDeliveryDate"><span>Requested delivery</span><strong>{{ formatDateOnly(previewOrder.requestedDeliveryDate) }}</strong></div>
        </div>
        <div class="order-preview-lines">
          <div class="order-preview-lines-heading"><strong>Items</strong><span>{{ previewOrder.items?.length || 0 }} line items</span></div>
          <div v-for="item in previewOrder.items || []" :key="item.id" class="order-preview-line">
            <div>
              <NuxtLink v-if="item.productId && auth.hasPermission('products.read')" :to="`/products/${item.productId}`" class="order-preview-product-link" @click="previewOpen = false">{{ item.productName || item.product?.name || item.productId }}</NuxtLink><strong v-else>{{ item.productName || item.product?.name || item.productId || 'Product unavailable' }}</strong>
              <small>{{ item.sku || 'No SKU' }} · Qty {{ item.quantity }} · {{ item.unitPrice }} {{ previewOrder.currency }}</small>
            </div>
            <strong>{{ item.lineTotal }} {{ previewOrder.currency }}</strong>
          </div>
        </div>
        <div class="order-preview-total"><span>Total</span><strong>{{ orderTotal(previewOrder) }}</strong></div>
        <p v-if="previewOrder.notes" class="order-preview-notes"><span>Notes</span>{{ previewOrder.notes }}</p>
      </template>
      <template #footer>
        <AdminActionGroup class="order-preview-footer" v-if="previewOrder" aria-label="Order preview actions">
          <AdminActionButton :to="`/orders/${previewOrder.id}`">View order</AdminActionButton>
          <AdminActionButton v-if="!previewLoading && !previewError && previewOrder.status === 'DRAFT' && canConfirm" variant="primary" :disabled="previewActionBusy" @click="confirmPreviewOrder">Confirm order</AdminActionButton>
          <AdminActionButton v-else-if="!previewLoading && !previewError && previewOrder.status === 'CONFIRMED' && canCompleteOrder(previewOrder)" variant="primary" :disabled="previewActionBusy" @click="completePreviewOrder">Mark as completed</AdminActionButton>
        </AdminActionGroup>
      </template>
    </AdminDrawer>
  </div>
</template>

<style scoped>
.order-preview-footer{margin-left:auto}
</style>
