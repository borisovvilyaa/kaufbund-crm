<script setup lang="ts">
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import AdminActionGroup from '~/components/ui/actions/AdminActionGroup.vue'
import { formatMoney as displayMoney } from '~/utils/format'
import { statusLabel } from '~/utils/format'
import { formatDateTime } from '~/utils/format'
import { eventLabel } from '~/utils/activity'

import type { AuditLog, Order, OrderStatus } from '~/utils/api/types'

const route = useRoute()
const listReturn = useState<{ url: string; detail: string; y: number } | null>('order-list-return', () => null)
const api = useApi()
const auth = useAuthStore()
const { setError, setSuccess, clear } = useFlash()

const id = computed(() => String(route.params.id))
const order = ref<Order | null>(null)
const loading = ref(true)
const saving = ref(false)
const operationsSaving = ref(false)
const downloading = ref(false)
const deleting = ref(false)
const customerPoNumber = ref('')
const paymentTerms = ref('')
const requestedDeliveryDate = ref('')
const internalNotes = ref('')
const operationsBaseline = ref('')
const operationsVersion = ref<string>()
const editingDetails = ref(false)
function operationsSnapshot() {
  return JSON.stringify([customerPoNumber.value, paymentTerms.value, requestedDeliveryDate.value, internalNotes.value])
}
const operationsDirty = computed(() => Boolean(operationsBaseline.value) && operationsBaseline.value !== operationsSnapshot())
onBeforeRouteLeave(async () => !operationsDirty.value || await ask('Leave without saving order details?'))

const history = ref<AuditLog[]>([])
const historyLoading = ref(false)
const historyFailed = ref(false)
const canReadHistory = computed(() => auth.hasPermission('audit.read'))

async function loadHistory() {
  if (!canReadHistory.value) return
  historyLoading.value = true
  historyFailed.value = false
  try {
    const result = await api.audit.list({ entityType: 'Order', entityId: id.value, limit: 10 })
    history.value = result.data
  } catch {
    historyFailed.value = true
  } finally {
    historyLoading.value = false
  }
}

const nextStatuses = computed<OrderStatus[]>(() => {
  if (!auth.hasPermission('orders.update')) return []
  const status = order.value?.status
  const allowed: OrderStatus[] = []
  if (status === 'DRAFT' && auth.hasPermission('orders.confirm')) allowed.push('CONFIRMED')
  if (status === 'CONFIRMED') allowed.push('COMPLETED')
  if ((status === 'DRAFT' || status === 'CONFIRMED') && auth.hasPermission('orders.cancel')) allowed.push('CANCELLED')
  return allowed
})

const orderTotal = computed(() => {
  if (!order.value) return '—'
  return displayMoney(Number(order.value.totalAmount ?? order.value.total ?? 0), order.value.currency)
})
const canDeleteOrder = computed(() => auth.hasPermission('orders.delete'))
const canEditOrder = computed(() =>
  auth.hasPermission('orders.update')
  && (order.value?.status === 'DRAFT' || order.value?.status === 'CONFIRMED'),
)
const orderCanBeDeleted = computed(() =>
  order.value?.status === 'DRAFT'
  || order.value?.status === 'CONFIRMED'
  || order.value?.status === 'CANCELLED',
)

async function load() {
  loading.value = true
  try {
    order.value = await api.orders.get(id.value)
    customerPoNumber.value = order.value.customerPoNumber || ''
    paymentTerms.value = order.value.paymentTerms || ''
    requestedDeliveryDate.value = order.value.requestedDeliveryDate?.slice(0, 10) || ''
    internalNotes.value = order.value.internalNotes || ''
    operationsBaseline.value = operationsSnapshot()
    operationsVersion.value = order.value.updatedAt
  } catch (e) {
    setError(e)
  } finally {
    loading.value = false
  }
}

async function saveOperations() {
  if (!order.value || operationsSaving.value) return
  clear()
  operationsSaving.value = true
  try {
    order.value = await api.orders.updateOperations(id.value, {
      expectedUpdatedAt: operationsVersion.value,
      customerPoNumber: customerPoNumber.value.trim() || null,
      paymentTerms: paymentTerms.value.trim() || null,
      requestedDeliveryDate: requestedDeliveryDate.value || null,
      internalNotes: internalNotes.value.trim() || null,
    })
    operationsBaseline.value = operationsSnapshot()
    operationsVersion.value = order.value.updatedAt
    editingDetails.value = false
    setSuccess('Business order details saved')
  } catch (e) {
    setError(e)
  } finally {
    void loadHistory()
    operationsSaving.value = false
  }
}

function formatDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

function formatMoney(value?: string | null) {
  const amount = Number(value || 0)
  return displayMoney(amount, order.value?.currency || 'USD')
}

async function changeStatus(status: OrderStatus) {
  if (saving.value || !nextStatuses.value.includes(status)) return
  if (status === 'COMPLETED' && !await ask('Complete this order? Completed orders are locked.')) return
  if (status === 'CANCELLED' && !await ask('Cancel this order? Any deducted stock will be returned.')) return
  clear()
  saving.value = true
  try {
    order.value = await api.orders.updateStatus(id.value, { status })
    if (!operationsDirty.value) operationsVersion.value = order.value.updatedAt
    setSuccess(`Order marked as ${status}`)
  } catch (e) {
    setError(e)
  } finally {
    void loadHistory()
    saving.value = false
  }
}

const invoice = ref('')
const preparing = ref(false)
let disposed = false
function closePreview() {
  if (invoice.value) URL.revokeObjectURL(invoice.value)
  invoice.value = ''
}
onBeforeUnmount(() => { disposed = true; closePreview() })
async function printInvoice(){
  if (preparing.value) return
  preparing.value = true
  try {
    const blob = await api.orders.invoiceBlob(id.value)
    if (!disposed) invoice.value = URL.createObjectURL(blob)
  } catch(error) { setError(error) } finally { preparing.value = false }
}
const {clipboard,lookup} = useOrderLines()
const thumbnails = ref<Record<string,string>>({})
const copyable = computed(() => (order.value?.items || []).flatMap(i => i.productId ? [{productId:i.productId,quantity:i.quantity}] : []))
watch(copyable, async lines => {
  if (!auth.hasPermission('products.read')) return
  try {
    const products = await lookup(lines)
    thumbnails.value = Object.fromEntries(Object.values(products).map(p=>[p.id,p.mainImage?.urls.thumb.webp || p.mainImage?.urls.thumb.jpeg || '']))
  } catch { /* Optional thumbnails must not block reading an order. */ }
})
function copyLines() {
  clipboard.value = copyable.value
  setSuccess('Items copied. Paste them in another order in this tab.')
}
function changes(metadata:unknown) {
  const lines=(metadata as {lines?:{sku:string;from:number;to:number;oldPrice:string;price:string}[]})?.lines
  return Array.isArray(lines)?lines.filter(l=>l.from!==l.to||l.oldPrice!==l.price):[]
}
async function downloadInvoice() {
  clear()
  downloading.value = true
  try {
    await useToast().promise(
      api.orders.downloadInvoice(id.value),
      {
        loading: 'Generating invoice…',
        success: {
          title: 'Invoice is ready',
          description: 'Invoice PDF downloaded',
        },
        error: (e) => e instanceof Error ? e.message : 'Unable to generate invoice',
      },
    )
  } catch {
    // Toast engine already surfaced the error.
  } finally {
    downloading.value = false
  }
}

async function deleteOrder() {
  const current = order.value
  if (!current || deleting.value || !canDeleteOrder.value || !orderCanBeDeleted.value) return
  const confirmed = await ask(
    current.status === 'CONFIRMED'
      ? `Permanently delete order ${current.orderNumber}? Its line items will also be deleted and stock quantities will remain unchanged.`
      : `Permanently delete order ${current.orderNumber}? Its line items will also be deleted.`,
  )
  if (!confirmed) return

  clear()
  deleting.value = true
  try {
    await api.orders.remove(current.id)
    setSuccess(`Order ${current.orderNumber} deleted`)
    await navigateTo('/orders')
  } catch (e) {
    setError(e)
  } finally {
    deleting.value = false
  }
}

onNuxtReady(() => {
  void load()
  void loadHistory()
})
const ask = useConfirmation()
</script>

<template>
  <div>
    <div class="order-detail-header">
      <NuxtLink :to="listReturn?.detail === route.path ? listReturn.url : '/orders'" class="order-detail-back"><i class="bi bi-arrow-left" aria-hidden="true" /> Orders</NuxtLink>
      <div class="order-detail-heading">
        <div>
          <div class="order-detail-title"><h1>Order {{ order?.orderNumber || id }}</h1><RecordStar v-if="order?.orderNumber" resource="orders" :id="order.id" :label="order.orderNumber" /><CopyValue v-if="order?.orderNumber" :value="order.orderNumber" label="order number" /><OrderStatus v-if="order" :value="order.status" /></div>
          <p v-if="order" class="order-detail-caption">{{ order.client?.type === 'BUSINESS' ? (order.client.companyName || order.client.name) : (order.client?.name || 'Customer unavailable') }} · {{ orderTotal }}</p>
        </div>
        <AdminActionGroup class="order-detail-actions" v-if="order" aria-label="Order actions">
          <AdminActionButton v-if="nextStatuses.includes('CONFIRMED')" variant="primary" :disabled="saving" @click="changeStatus('CONFIRMED')">Confirm order</AdminActionButton>
          <AdminActionButton v-if="nextStatuses.includes('COMPLETED')" variant="primary" :disabled="saving" @click="changeStatus('COMPLETED')">Complete order</AdminActionButton>
          <AdminActionButton v-if="canEditOrder" :to="`/orders/${order.id}/edit`">Edit order</AdminActionButton>
          <AdminActionButton v-if="auth.hasPermission('orders.create') && order.client?.type==='BUSINESS'" :to="'/orders/new?copy='+order.id">Duplicate order</AdminActionButton>
          <AdminActionButton :loading="preparing" @click="printInvoice">Open invoice PDF</AdminActionButton>
          <AdminActionButton :loading="downloading" loading-label="Preparing…" @click="downloadInvoice">Download invoice PDF</AdminActionButton>
        </AdminActionGroup>
      </div>
    </div>
    <FlashAlerts />
    <AdminModal :model-value="!!invoice" @update:model-value="closePreview" size="wide" title="Invoice preview">
      <iframe v-if="invoice" :src="invoice" title="Invoice PDF" style="width:100%;height:65dvh;border:0" />
      <template #footer><a :href="invoice" target="_blank" rel="noopener" class="btn btn-outline-secondary">Open in new tab</a>
        <AdminActionButton @click="downloadInvoice">Download invoice PDF</AdminActionButton></template>
    </AdminModal>

    <AdminPageSkeleton v-if="loading" variant="detail" />

    <template v-else-if="order">
      <section class="order-detail-grid order-items-layout">
      <div class="card border-0 shadow-sm order-lines-card">
        <div class="card-header bg-white d-flex flex-wrap gap-2 align-items-center justify-content-between"><strong>Order items</strong>
          <button v-if="copyable.length && auth.hasPermission('products.read') && (auth.hasPermission('orders.create') || auth.hasPermission('orders.update'))" class="btn btn-sm btn-outline-secondary" @click="copyLines">Copy items</button><span class="small text-muted">{{ order.items?.length || 0 }} {{ order.items?.length === 1 ? 'product' : 'products' }} · {{ (order.items || []).reduce((sum, item) => sum + item.quantity, 0) }} {{ (order.items || []).reduce((sum, item) => sum + item.quantity, 0) === 1 ? 'unit' : 'units' }}</span></div>
        <div class="table-responsive">
          <table class="table mb-0 align-middle">
            <thead class="table-light">
              <tr>
                <th scope="col">Product</th>
                <th scope="col" class="numeric quantity">Qty</th>
                <th scope="col" class="numeric unit-price">Unit price</th>
                <th scope="col" class="numeric line-total">Line total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in order.items || []" :key="item.id">
                <td class="item-product"><img v-if="item.productId && thumbnails[item.productId]" class="line-photo" :src="thumbnails[item.productId]" alt="" loading="lazy" @error="($event.target as HTMLImageElement).hidden=true" /><NuxtLink v-if="item.productId && auth.hasPermission('products.read')" :to="`/products/${item.productId}`" class="order-preview-product-link"><strong>{{ item.productName || item.product?.name || item.productId }}</strong></NuxtLink><strong v-else>{{ item.productName || item.product?.name || item.productId || 'Product unavailable' }}</strong><small class="text-secondary">{{ item.sku || '—' }}<CopyValue v-if="item.sku" :value="item.sku" label="SKU" /><template v-if="item.weightGrams != null"> · {{ item.weightGrams }} g</template></small></td>
                <td class="numeric quantity">{{ item.quantity }}</td>
                <td class="numeric unit-price">{{ formatMoney(item.unitPrice) }}</td>
                <td class="numeric line-total"><span class="mobile-calculation">{{ item.quantity }} × {{ formatMoney(item.unitPrice) }}</span><strong>{{ formatMoney(item.lineTotal) }}</strong></td>
              </tr>
            </tbody>
            <tfoot class="table-light">
              <tr v-if="Number(order.discountAmount || order.discountTotal || 0) !== 0 || Number(order.subtotal) !== Number(order.totalAmount ?? order.total ?? order.subtotal)"><td colspan="3" class="text-end">Subtotal</td><td class="numeric">{{ formatMoney(order.subtotal) }}</td></tr>
              <tr v-if="Number(order.discountAmount || order.discountTotal || 0) > 0"><td colspan="3" class="text-end">Discount</td><td class="numeric">−{{ formatMoney(order.discountAmount || order.discountTotal) }}</td></tr>
              <tr><td colspan="3" class="text-end fw-semibold">Order total</td><td class="numeric fw-semibold">{{ orderTotal }}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>
        <article class="card border-0 shadow-sm order-detail-card">
          <h2>Customer</h2>
          <dl class="order-detail-values">
            <div><dt>{{ order.client?.type === 'BUSINESS' ? 'Company' : 'Name' }}</dt><dd>{{ order.client?.type === 'BUSINESS' ? (order.client.companyName || order.client.name || 'Not provided') : (order.client?.name || 'Not provided') }}</dd></div>
            <div v-if="order.client?.type === 'BUSINESS'"><dt>Contact</dt><dd>{{ order.client.name && order.client.name !== order.client.companyName ? order.client.name : 'Not provided' }}</dd></div>
            <div v-if="order.client?.email"><dt>Email</dt><dd><a :href="`mailto:${order.client.email}`">{{ order.client.email }}</a></dd></div>
            <div v-if="order.client?.phone"><dt>Phone</dt><dd><a :href="`tel:${order.client.phone}`">{{ order.client.phone }}</a></dd></div>
            <div v-if="order.client?.address"><dt>Address</dt><dd>{{ order.client.address }}</dd></div>
          </dl>
          <NuxtLink v-if="order.client?.id" :to="`/clients/${order.client.id}`" class="order-business-link">Open customer record <i class="bi bi-arrow-up-right" /></NuxtLink>
        </article>
      </section>
      <section class="order-details-section">
        <article class="card border-0 shadow-sm order-detail-card">
          <div class="order-detail-card-heading"><h2>Order details</h2><button v-if="!editingDetails && auth.hasPermission('orders.update') && order.client?.type === 'BUSINESS'" type="button" class="btn btn-outline-secondary btn-sm" @click="editingDetails = true">Edit details</button></div>
          <template v-if="!editingDetails">
            <dl class="order-detail-values">
              <div><dt>PO number</dt><dd>{{ order.customerPoNumber || 'Not provided' }}</dd></div>
              <div><dt>Payment terms</dt><dd>{{ order.paymentTerms || 'Not set' }}</dd></div>
              <div><dt>Requested delivery date</dt><dd>{{ order.requestedDeliveryDate ? formatDate(order.requestedDeliveryDate) : 'Not specified' }}</dd></div>
              <div v-if="order.paymentMethod"><dt>Payment method</dt><dd>{{ ({ CHECK: 'Check', CASH: 'Cash', CARD: 'Card' } as Record<string, string>)[order.paymentMethod] || order.paymentMethod }}</dd></div>
              <div><dt>Internal note <span class="order-detail-private">Visible to your team only</span></dt><dd class="order-detail-note">{{ order.internalNotes || 'Not provided' }}</dd></div>
              <div v-if="order.notes"><dt>Order notes</dt><dd class="order-detail-note">{{ order.notes }}</dd></div>
            </dl>
          </template>
          <form v-else class="order-b2b-fields" @submit.prevent="saveOperations">
            <label class="form-field"><span>PO number</span><input v-model="customerPoNumber" class="form-control" maxlength="100" placeholder="Not provided"></label>
            <label class="form-field"><span>Payment terms</span><input v-model="paymentTerms" class="form-control" maxlength="120" placeholder="Not set"></label>
            <label class="form-field"><span>Requested delivery date</span><input v-model="requestedDeliveryDate" class="form-control" type="date"></label>
            <label class="form-field order-b2b-internal-note"><span>Internal note <small>Visible to your team only</small></span><textarea v-model="internalNotes" class="form-control" rows="3" maxlength="4000" /></label>
            <div class="order-b2b-form-footer"><button type="submit" class="btn btn-primary" :disabled="operationsSaving">{{ operationsSaving ? 'Saving…' : 'Save details' }}</button></div>
          </form>
        </article>
      </section>
      <section v-if="canReadHistory" class="card border-0 shadow-sm mb-3">
        <div class="card-body">
          <h2 class="h6">Order history</h2>
          <AdminContentSkeleton v-if="historyLoading" label="Loading order history" :rows="3" />
          <p v-else-if="historyFailed" role="alert">Order history is unavailable.</p>
          <p v-else-if="!history.length" class="text-secondary mb-0">No recorded changes.</p>
          <ul v-else class="list-group list-group-flush order-events">
            <li v-for="entry in history" :key="entry.id" class="list-group-item px-0 d-flex flex-wrap gap-2 justify-content-between">
              <span><i class="bi" :class="({'order.create':'bi-file-earmark','order.confirm':'bi-check-circle','order.complete':'bi-check2-all','order.cancel':'bi-x-circle'} as Record<string,string>)[entry.action] || 'bi-pencil'" aria-hidden="true" /> {{ eventLabel(entry.action) }} · {{ entry.user ? [entry.user.firstName, entry.user.lastName].filter(Boolean).join(' ') || entry.user.email : 'System' }}</span>
              <small v-for="line in changes(entry.metadata)" :key="line.sku">{{ line.sku }} · Qty {{ line.from }} → {{ line.to }} · Price {{ line.oldPrice ?? '—' }} → {{ line.price }}</small>
              <time :datetime="entry.createdAt" class="text-secondary">{{ formatDateTime(entry.createdAt) }}</time>
            </li>
          </ul>
        </div>
      </section>
      <AdminActionGroup v-if="nextStatuses.includes('CANCELLED') || (canDeleteOrder && orderCanBeDeleted)" class="order-bottom-actions" :mobile-columns="2" aria-label="Other order actions">
        <AdminActionButton v-if="nextStatuses.includes('CANCELLED')" :disabled="saving" @click="changeStatus('CANCELLED')">Cancel order</AdminActionButton>
        <AdminActionButton v-if="canDeleteOrder && orderCanBeDeleted" variant="danger" :disabled="saving || operationsSaving" :loading="deleting" loading-label="Deleting…" @click="deleteOrder">Delete order</AdminActionButton>
      </AdminActionGroup>
    </template>
  </div>
</template>

<style scoped>
.order-lines-card .order-preview-product-link { color:var(--primary); text-decoration:none }
.order-lines-card .order-preview-product-link:is(:hover,:focus-visible) { text-decoration:underline }
.line-photo { width:36px; height:36px; object-fit:contain; float:left; margin-right:10px; border-radius:6px }
.order-events .list-group-item { margin-left:9px; padding-left:22px!important; border:0; border-left:1px solid var(--border); font-size:14px }
.order-events i { position:absolute; left:-10px; width:20px; text-align:center; background:var(--surface) }
.order-events time { font-size:12px }

.order-detail-header{margin-bottom:24px}.order-detail-back{display:inline-flex;gap:8px;color:var(--text-secondary);text-decoration:none;font-size:14px;margin-bottom:16px}.order-detail-heading,.order-detail-title,.order-detail-card-heading{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.order-detail-heading,.order-detail-card-heading{justify-content:space-between}.order-detail-title h1{font-size:clamp(32px,3vw,48px);font-weight:400;line-height:1.15;margin:0}.order-detail-caption{color:var(--text-secondary);margin:12px 0 0;font-size:14px}.order-detail-menu{position:relative}.order-detail-menu summary{list-style:none}.order-detail-menu-panel{position:absolute;right:0;top:calc(100% + 8px);z-index:20;min-width:220px;background:#fff;border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-overlay);padding:8px}.order-detail-menu-panel button{display:block;width:100%;text-align:left;background:none;border:0;border-radius:6px;padding:12px;font-size:14px}.order-detail-menu-panel button:hover{background:var(--surface-soft)}.order-lines-card{margin-bottom:16px;overflow:hidden}.order-lines-card table{min-width:620px}.order-lines-card th,.order-lines-card td{padding:14px 20px}.order-detail-grid{display:grid;grid-template-columns:1fr 1.4fr;gap:16px;margin-bottom:16px}.order-detail-card{padding:24px;min-width:0}.order-detail-card h2{font-size:22px;font-weight:500;margin:0 0 20px}.order-detail-values{display:grid;gap:16px;margin:0 0 20px}.order-detail-values dt{font-size:12px;font-weight:500;color:var(--text-secondary);margin-bottom:4px}.order-detail-values dd{font-size:14px;margin:0;overflow-wrap:anywhere}.order-detail-private{font-weight:400;margin-left:8px}.order-detail-note{white-space:pre-wrap}@media(max-width:760px){.order-detail-grid{grid-template-columns:1fr}.order-detail-heading{align-items:flex-start}.order-detail-menu-panel{right:0}}

.order-lines-card table{width:100%;min-width:0;table-layout:fixed}.order-lines-card th:first-child{width:auto}.order-lines-card th.quantity{width:80px}.order-lines-card th.unit-price,.order-lines-card th.line-total{width:150px}.order-lines-card th,.order-lines-card td{padding:10px 24px;border-color:var(--border);font-size:14px}.order-lines-card thead th{font-size:12px;color:var(--text-secondary);font-weight:500}.order-lines-card .numeric{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.item-product strong,.item-product small{display:block;overflow-wrap:anywhere}.item-product strong{font-weight:500}.item-product small{font-size:12px;margin-top:3px}.line-total strong{font-weight:600}.mobile-calculation{display:none}.order-bottom-actions{margin:24px 0}
@media(max-width:600px){.order-lines-card table,.order-lines-card tbody,.order-lines-card tfoot{display:block}.order-lines-card thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}.order-lines-card tbody tr{display:grid;grid-template-columns:minmax(0,1fr);padding:14px 16px;border-bottom:1px solid var(--border)}.order-lines-card tbody td{padding:0;border:0}.order-lines-card tbody .quantity,.order-lines-card tbody .unit-price{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.order-lines-card tbody .line-total{display:flex;justify-content:space-between;gap:12px;margin-top:8px}.mobile-calculation{display:inline;color:var(--text-secondary);text-align:left}.order-lines-card tfoot tr{display:flex;justify-content:space-between}.order-lines-card tfoot td{padding:10px 16px}.order-lines-card tfoot td:first-child{text-align:left!important}}

.order-items-layout{grid-template-columns:minmax(0,2fr) minmax(260px,1fr);align-items:start}.order-items-layout>.order-lines-card{margin:0;min-width:0;background:#fff}.order-lines-card .card-header{background:#fff!important;border-bottom:1px solid var(--border)}.order-lines-card .table{--bs-table-bg:#fff;--bs-table-striped-bg:#fff;--bs-table-accent-bg:transparent}.order-lines-card .table-light{--bs-table-bg:#fff;--bs-table-color:var(--text-secondary)}.order-lines-card th.quantity{width:64px}.order-lines-card th.unit-price,.order-lines-card th.line-total{width:130px}.order-lines-card th,.order-lines-card td{padding:10px 16px}.order-details-section{margin-bottom:16px}.order-lines-card tfoot tr:last-child td{border-bottom:0;color:var(--charcoal)}
@media(max-width:900px){.order-items-layout{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.order-lines-card tfoot tr{border-top:1px solid var(--border)}.order-lines-card tfoot td{border:0}}
@media(max-width:760px){
  .order-detail-header .order-detail-actions{width:100%;grid-auto-flow:row;grid-template-columns:repeat(2,minmax(0,1fr))}
  .order-detail-actions :deep(.kaufbund-action){padding:6px;font-size:13px}
  .order-detail-actions :deep(:first-child:nth-last-child(odd).kaufbund-action){grid-column:1/-1}
  .order-detail-title h1{font-size:clamp(24px,7vw,30px);overflow-wrap:anywhere}
  .order-detail-card{padding:16px}
}
</style>
