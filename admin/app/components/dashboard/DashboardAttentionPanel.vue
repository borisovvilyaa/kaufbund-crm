<script setup lang="ts">
const props = defineProps<{
  draftCount: number | null; confirmedCount: number | null; outOfStock: number | null; lowStock: number | null
  inventoryState: 'loading' | 'ready' | 'failed'
  metricLoading: boolean; metricFailed: boolean
}>()
defineEmits<{ retryInventory: []; retryOrders: [] }>()
const auth = useAuthStore()
const items = computed(() => [
  ...(auth.hasPermission('inventory.read') && (props.outOfStock ?? 0) > 0 ? [{ key: 'out', icon: 'bi-exclamation-octagon', tone: 'critical', title: 'Out of stock', count: props.outOfStock, note: 'Products with no units available', to: '/inventory?outOfStock=true' }] : []),
  ...(auth.hasPermission('inventory.read') && (props.lowStock ?? 0) > 0 ? [{ key: 'low', icon: 'bi-exclamation-triangle', tone: 'warning', title: 'Low stock', count: props.lowStock, note: 'Available units at or below the stock threshold', to: '/inventory?lowStock=true' }] : []),
  ...(auth.hasPermission('orders.read') && (props.draftCount ?? 0) > 0 ? [{ key: 'draft', icon: 'bi-file-earmark-text', tone: 'pending', title: 'Draft orders', count: props.draftCount, note: 'Awaiting confirmation', to: '/orders?status=DRAFT' }] : []),
  ...(auth.hasPermission('orders.read') && (props.confirmedCount ?? 0) > 0 ? [{ key: 'confirmed', icon: 'bi-check2-circle', tone: 'pending', title: 'Confirmed orders', count: props.confirmedCount, note: 'Awaiting completion', to: '/orders?status=CONFIRMED' }] : []),
])
const loading = computed(() => (auth.hasPermission('orders.read') && props.metricLoading) || (auth.hasPermission('inventory.read') && props.inventoryState === 'loading'))
const failed = computed(() => (auth.hasPermission('orders.read') && props.metricFailed) || (auth.hasPermission('inventory.read') && props.inventoryState === 'failed'))
</script>

<template>
  <section class="dashboard-panel dashboard-attention" aria-labelledby="dashboard-attention-title">
    <header class="dashboard-panel-header">
      <div><h2 id="dashboard-attention-title">Needs attention</h2></div>
    </header>
    <div v-if="loading && !items.length" class="dashboard-panel-state" role="status"><span class="dashboard-skeleton dashboard-state-line" /><span class="dashboard-skeleton dashboard-state-line short" /></div>
    <div v-else-if="failed && !items.length" class="dashboard-panel-state"><p>Couldn’t load priorities.</p><div class="dashboard-retry-actions"><button v-if="auth.hasPermission('inventory.read')" type="button" @click="$emit('retryInventory')">Retry inventory</button><button v-if="auth.hasPermission('orders.read')" type="button" @click="$emit('retryOrders')">Retry orders</button></div></div>
    <ul v-else-if="items.length" class="dashboard-attention-list">
      <li v-for="item in items" :key="item.key"><NuxtLink :to="item.to" class="dashboard-attention-item" :class="`tone-${item.tone}`"><span class="dashboard-attention-icon"><i :class="['bi', item.icon]" aria-hidden="true" /></span><span class="dashboard-attention-copy"><strong>{{ item.title }}</strong><small>{{ item.note }}</small></span><span class="dashboard-attention-count">{{ item.count?.toLocaleString('en-US') }}</span><i class="bi bi-chevron-right dashboard-row-chevron" aria-hidden="true" /></NuxtLink></li>
    </ul>
    <div v-else class="dashboard-empty"><span class="dashboard-empty-icon"><i class="bi bi-check2" aria-hidden="true" /></span><strong>All clear</strong><span>No open priorities right now.</span></div>
    <div v-if="failed && items.length" class="dashboard-inline-error" role="status">Some priority data could not be refreshed.</div>
  </section>
</template>
