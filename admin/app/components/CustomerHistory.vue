<script setup lang="ts">
import type { Client, Order } from '~/utils/api/types'
import { formatMoney, formatDateTime, formatDateOnly, statusLabel } from '~/utils/format'
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
const props = defineProps<{ client: Client; visible:boolean }>()
const emit = defineEmits<{ summary:[text:string] }>()
const auth = useAuthStore()
const http = useApiClient()
const { setError } = useFlash()
const page = ref(1)
const busy = ref(false)
const failed = ref(false)
const status = ref('')
const search = ref('')
const filters = ref({status:'',search:''})
const history = ref<{
  totals: {
    currency: string
    _sum: { totalAmount: string }
    _avg: { totalAmount: string }
  }[]
  frequent: { sku: string; productName: string; _sum: { quantity: number } }[]
  lastOrder?: string
  orderCount: number
  count: number
  orders: Order[]
}>()

async function run(next = page.value, apply = false) {
  if (busy.value) return
  busy.value = true
  failed.value = false
  const values = apply ? {status:status.value, search:search.value.trim()} : filters.value
  try {
    history.value = await http.get<typeof history.value>('/operations/clients/' + props.client.id + '/orders', {
      page:next, status:values.status || undefined, search:values.search || undefined,
    })
    if (history.value && !values.status && !values.search) {
      const h = history.value
      const count = h.orderCount ?? h.count
      emit('summary', [count + (count===1?' order':' orders'),...h.totals.map(t=>formatMoney(t._sum.totalAmount,t.currency)+' completed'),h.lastOrder && 'Last order '+formatDateOnly(h.lastOrder)].filter(Boolean).join(' · '))
    }
    page.value = next
    filters.value = values
  } catch (error) { failed.value=true; setError(error) } finally { busy.value = false }
}
onMounted(() => run())
</script>
<template>
  <p v-if="visible && failed" role="alert">Order history unavailable. <button type="button" class="btn btn-sm" @click="run()">Retry</button></p>
  <AdminContentSkeleton v-if="visible && busy && !history" label="Loading order history" :rows="2" />
  <div v-if="visible && history" class="order-grid" :class="{ split: history.frequent.length }">
    <DetailCard>
      <header>
        <h2>
          Order history <small>{{ history.orderCount ?? history.count }}</small>
        </h2>
        <NuxtLink
          v-if="
            page === 1 && !filters.status && !filters.search &&
            history.orders[0] &&
            client.type === 'BUSINESS' &&
            client.isActive &&
            auth.hasPermission('orders.create')
          "
          class="btn btn-sm btn-outline-secondary"
          :to="'/orders/new?copy=' + history.orders[0].id"
          >Repeat last order</NuxtLink
        >
      </header>
      <p v-if="history.lastOrder" class="customer-muted">Last order · {{ formatDateOnly(history.lastOrder) }}</p>
      <dl v-for="total in history.totals" :key="total.currency" class="metrics">
        <div>
          <dt>Completed revenue</dt>
          <dd>{{ formatMoney(total._sum.totalAmount, total.currency) }}</dd>
        </div>
        <div>
          <dt>Average order</dt>
          <dd>{{ formatMoney(total._avg.totalAmount, total.currency) }}</dd>
        </div>
      </dl>
      <form v-if="history.orderCount ?? history.count" class="d-flex flex-wrap gap-2 mb-3" @submit.prevent="run(1,true)">
        <input v-model="search" class="form-control w-auto" aria-label="Order number" placeholder="Order number" type="search" maxlength="80" />
        <select v-model="status" class="form-select w-auto" aria-label="Order status">
          <option value="">All statuses</option>
          <option v-for="code in ['DRAFT','CONFIRMED','COMPLETED','CANCELLED']" :key="code" :value="code">{{ statusLabel(code) }}</option>
        </select>
        <button class="btn btn-outline-secondary" :disabled="busy">Filter</button>
      </form>
      <p v-if="!history.count" class="customer-muted">{{ history.orderCount ? 'No matching orders.' : 'No orders yet.' }}</p>
      <div v-else class="table-responsive">
        <table class="history" aria-label="Order history" :aria-busy="busy">
          <thead><tr><th>Order</th><th>Date</th><th>Status</th><th>Total</th></tr></thead>
          <tbody><tr v-for="order in history.orders" :key="order.id">
            <td><NuxtLink :to="'/orders/' + order.id">{{ order.orderNumber }}</NuxtLink></td>
            <td class="history-date">{{ formatDateTime(order.createdAt) }}</td>
            <td><OrderStatus :value="order.status" /></td>
            <td>{{ formatMoney(order.totalAmount ?? 0, order.currency) }}</td>
          </tr></tbody>
        </table>
      </div>
      <div v-if="history.count > 10" class="d-flex gap-2 mt-3">
        <AdminActionButton
          :disabled="busy || page === 1"
          @click="run(page - 1)"
          >Previous</AdminActionButton
        >
        <AdminActionButton
          :disabled="busy || page * 10 >= history.count"
          @click="run(page + 1)"
          >Next</AdminActionButton
        >
      </div>
    </DetailCard>
    <DetailCard v-if="history.frequent.length" >
      <header><h2>Frequently purchased</h2></header>
      <div v-for="item in history.frequent" :key="item.sku + item.productName" class="record-line">
        <div>
          {{ item.productName }}<small>{{ item.sku }}</small>
        </div>
        <strong>{{ item._sum.quantity }} {{ item._sum.quantity === 1 ? 'unit' : 'units' }}</strong>
      </div>
    </DetailCard>
  </div>
</template>
<style scoped>
.order-grid {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
}
.order-grid.split {
  grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr);
}
.options {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr));
}
.customer-record .metrics {
  margin-bottom: 18px;
  gap: 12px 40px;
}
.metrics dd {
  font-size: 20px;
  letter-spacing: -0.03em;
}
.history { width:100%; font-size:14px; font-variant-numeric:tabular-nums; white-space:nowrap }
.history th { font-weight:500; color:var(--text-secondary); font-size:13px }
.history :is(th,td) { padding:12px 12px 12px 0; border-bottom:1px solid var(--border) }
.history :is(th,td):last-child { padding-right:0; text-align:right }
.history a { color:inherit }
.history tbody tr:hover { background:var(--surface-hover) }
input { max-width:100% }
@media(max-width:600px) {
  .history thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }
  .history tr { display:grid; grid-template-columns:1fr auto; gap:4px 8px; padding:12px 0; border-top:1px solid var(--border) }
  .history td { border:0; padding:0 }
  .history .history-date { grid-area:2/1; font-size:12px; color:var(--text-secondary) }
  .history td:nth-child(3) { grid-area:2/2; justify-self:end }
  .history td:last-child { grid-area:1/2 }
}
@media (max-width:1120px) { .order-grid.split { grid-template-columns:minmax(0,1fr) } }
</style>
