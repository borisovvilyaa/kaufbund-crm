<script setup lang="ts">
import { formatMoney, formatDateTime } from '~/utils/format'

import AdminDrawer from '~/components/ui/drawer/AdminDrawer.vue'
import type { Order } from '~/utils/api/types'
defineProps<{ orders: Order[]; state: 'loading' | 'ready' | 'failed' }>()
defineEmits<{ retry: [] }>()
const api = useApi()
const auth = useAuthStore()
const previewOpen = ref(false)
const previewLoading = ref(false)
const previewError = ref('')
const previewOrder = ref<Order | null>(null)
let previewSequence = 0

async function openPreview(order: Order) {
  const sequence = ++previewSequence
  previewOpen.value = true
  previewOrder.value = order
  previewLoading.value = true
  previewError.value = ''
  try {
    previewOrder.value = await api.orders.get(order.id)
  } catch (error) {
    if (sequence === previewSequence) previewError.value = error instanceof Error ? error.message : 'Order details are unavailable.'
  } finally {
    if (sequence === previewSequence) previewLoading.value = false
  }
}

function clientName(order: Order) { return order.client?.companyName || order.client?.name || 'Customer unavailable' }
function total(order: Order) {
  try { return formatMoney(Number(order.totalAmount ?? order.total ?? 0), order.currency) }
  catch { return `${order.totalAmount ?? order.total ?? '—'} ${order.currency}` }
}
function shortDate(value?: string) { return value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(value)) : '—' }
function formatCurrency(value: number | string | null | undefined, currency?: string) {
  if (!currency) return value ?? '—'
  try { return formatMoney(Number(value ?? 0), currency) }
  catch { return `${value ?? '—'} ${currency}` }
}
</script>

<template>
  <section class="dashboard-panel dashboard-orders" aria-labelledby="dashboard-orders-title">
    <header class="dashboard-panel-header">
      <div>
        <h2 id="dashboard-orders-title">Latest orders</h2>
      </div>
      <NuxtLink to="/orders" class="dashboard-text-link">View all <i class="bi bi-arrow-right" aria-hidden="true" /></NuxtLink>
    </header>
    <div v-if="state === 'loading' && !orders.length" class="dashboard-panel-state" role="status"><span v-for="n in 3" :key="n" class="dashboard-skeleton dashboard-state-line" /></div>
    <div v-else-if="state === 'failed' && !orders.length" class="dashboard-panel-state"><p>Recent orders are unavailable.</p><button class="dashboard-retry" type="button" @click="$emit('retry')">Try again</button></div>
    <div v-else-if="!orders.length" class="dashboard-empty"><span class="dashboard-empty-icon"><i class="bi bi-receipt" aria-hidden="true" /></span><strong>No orders yet</strong><span>New orders will appear here.</span></div>
    <div v-else class="dashboard-order-list">
      <button v-for="order in orders" :key="order.id" type="button" class="dashboard-order-row" :aria-label="`Preview ${order.orderNumber || 'order'} for ${clientName(order)}`" @click="openPreview(order)">
        <span class="dashboard-order-id"><strong>{{ order.orderNumber || 'Order' }}</strong><small>{{ clientName(order) }}</small></span>
        <OrderStatus :value="order.status" />
        <span class="dashboard-order-total"><strong>{{ total(order) }}</strong><small>{{ shortDate(order.createdAt) }}</small></span>
      </button>
    </div>
    <p v-if="state === 'failed' && orders.length" class="dashboard-inline-error" role="status">Showing previously loaded orders.</p>
    <AdminDrawer v-model="previewOpen" :title="previewOrder?.orderNumber || 'Order details'" :description="previewOrder ? clientName(previewOrder) : undefined" width="520px">
      <div v-if="previewLoading" class="dashboard-panel-state" role="status" aria-label="Loading order details"><span v-for="n in 4" :key="n" class="dashboard-skeleton dashboard-state-line" /></div>
      <div v-else-if="previewError" class="dashboard-panel-state" role="status"><p>{{ previewError }}</p><button class="dashboard-retry" type="button" @click="previewOrder && openPreview(previewOrder)">Try again</button></div>
      <div v-else-if="previewOrder" class="dashboard-order-preview">
        <div class="dashboard-order-preview-facts"><div><span>Status</span><OrderStatus :value="previewOrder.status" /></div><div><span>Customer</span><strong>{{ clientName(previewOrder) }}</strong></div><div><span>Created</span><strong>{{ previewOrder.createdAt ? formatDateTime(previewOrder.createdAt) : '—' }}</strong></div></div>
        <h3>Items <span>{{ previewOrder.items?.length ?? 0 }}</span></h3>
        <ul v-if="previewOrder.items?.length" class="dashboard-order-preview-items"><li v-for="item in previewOrder.items" :key="item.id"><span><NuxtLink v-if="item.productId && auth.hasPermission('products.read')" :to="`/products/${item.productId}`" class="order-preview-product-link" @click="previewOpen = false">{{ item.productName || item.product?.name || 'Product' }}</NuxtLink><strong v-else>{{ item.productName || item.product?.name || 'Product unavailable' }}</strong><small>{{ item.sku || '—' }} · Qty {{ item.quantity }}</small></span><strong>{{ formatCurrency(item.lineTotal, previewOrder.currency) }}</strong></li></ul>
        <p v-else class="dashboard-panel-caption">No line items are available.</p>
        <div class="dashboard-order-preview-total"><span>Total</span><strong>{{ total(previewOrder) }}</strong></div>
      </div>
      <template #footer><NuxtLink v-if="previewOrder" :to="`/orders/${previewOrder.id}`" class="btn btn-primary">Open full details <i class="bi bi-arrow-right ms-1" aria-hidden="true" /></NuxtLink></template>
    </AdminDrawer>
  </section>
</template>
