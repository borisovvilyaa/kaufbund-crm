<script setup lang="ts">
const props = defineProps<{
  inventory: { total: number | null; lowStock: number | null; outOfStock: number | null }
  state: 'loading' | 'ready' | 'failed'
}>()
defineEmits<{ retry: [] }>()
const healthy = computed(() => props.inventory.total == null || props.inventory.lowStock == null || props.inventory.outOfStock == null ? null : Math.max(0, props.inventory.total - props.inventory.lowStock - props.inventory.outOfStock))
const share = (value: number | null) => props.inventory.total && value != null ? Math.round((value / props.inventory.total) * 100) : 0
const segments = computed(() => [
  { key: 'healthy', label: 'Healthy stock', count: healthy.value, className: 'stock-healthy', to: '/inventory' },
  { key: 'low', label: 'Low stock', count: props.inventory.lowStock, className: 'stock-low', to: '/inventory?lowStock=true' },
  { key: 'out', label: 'Out of stock', count: props.inventory.outOfStock, className: 'stock-out', to: '/inventory?outOfStock=true' },
])
</script>

<template>
  <section class="dashboard-panel dashboard-inventory" aria-labelledby="dashboard-inventory-title">
    <header class="dashboard-panel-header"><div><h2 id="dashboard-inventory-title">Inventory health</h2><p class="dashboard-panel-caption">Available stock records</p></div><NuxtLink to="/inventory" class="dashboard-text-link">Open inventory <i class="bi bi-arrow-right" aria-hidden="true" /></NuxtLink></header>
    <div v-if="state === 'loading' && inventory.total == null" class="dashboard-panel-state" role="status"><span class="dashboard-skeleton dashboard-state-line" /><span class="dashboard-skeleton dashboard-state-line short" /></div>
    <div v-else-if="state === 'failed' && inventory.total == null" class="dashboard-panel-state"><p>Inventory summary is unavailable.</p><button class="dashboard-retry" type="button" @click="$emit('retry')">Try again</button></div>
    <template v-else>
      <div class="dashboard-inventory-summary"><strong>{{ inventory.total?.toLocaleString('en-US') ?? '—' }}</strong><span>inventory records</span><span class="dashboard-health-note">Each record counted once</span></div>
      <div class="dashboard-stock-bar" role="img" :aria-label="segments.map(segment => `${segment.label}: ${segment.count?.toLocaleString('en-US') ?? 'unavailable'} (${share(segment.count)}%)`).join('. ')">
        <span v-for="segment in segments" :key="segment.key" :class="segment.className" :title="`${segment.label}: ${segment.count?.toLocaleString('en-US') ?? 'unavailable'} (${share(segment.count)}%)`" :style="{ width: `${share(segment.count)}%` }" />
      </div>
      <ul class="dashboard-inventory-legend">
        <li v-for="segment in segments" :key="segment.key"><NuxtLink :to="segment.to" :title="`${segment.label}: ${segment.count?.toLocaleString('en-US') ?? 'unavailable'}`"><span :class="['legend-dot', segment.className]" />{{ segment.label }} <strong>{{ segment.count?.toLocaleString('en-US') ?? '—' }}</strong></NuxtLink><small>{{ share(segment.count) }}%</small></li>
      </ul>
      <p class="dashboard-health-summary">{{ inventory.total === 0 ? 'No inventory records are tracked yet.' : `${inventory.outOfStock?.toLocaleString('en-US') ?? '—'} records are out of stock. Low-stock counts exclude these records.` }}</p>
      <p v-if="state === 'failed'" class="dashboard-inline-error" role="status">Showing the last loaded inventory summary.</p>
    </template>
  </section>
</template>
