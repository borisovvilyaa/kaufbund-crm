<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
const props = defineProps<{ trend?:number[]; label: string; value: number | null; note: string; icon: string; to: RouteLocationRaw; loading: boolean; failed: boolean }>()
const count = ref(props.value)
let frame = 0
watch(()=>props.value, next=>{
  cancelAnimationFrame(frame)
  const from = count.value
  if (next===null || from===null || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    count.value = next
    return
  }
  const start = performance.now()
  function tick(now:number) {
    const t = Math.min(1,Math.max(0,(now-start)/260))
    count.value = Math.round(from!+(next!-from!)*t)
    if (t<1) frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
})
onBeforeUnmount(()=>cancelAnimationFrame(frame))
const spark = computed(()=>{
  const values=props.trend
  if (!Array.isArray(values) || values.length!==8) return
  const delta = values[7]! - values[6]!
  const max = Math.max(1,...values)
  return {
    points:values.map((n,i)=>[i*10,19-17*n/max].join(',')).join(' '),
    change:(delta>0?'+':'')+delta,
    description:'Created per day over 8 days, grouped by current status where applicable. Last 24 hours: '+values[7]+', previous 24 hours: '+values[6]
  }
})
</script>

<template>
  <NuxtLink :to="to" class="dashboard-metric" :aria-label="`${label}: ${failed ? 'unavailable' : loading ? 'loading' : value} ${spark?.description || ''}`">
    <span class="dashboard-metric-icon"><i :class="['bi', icon]" aria-hidden="true" /></span>
    <span class="dashboard-metric-arrow"><i class="bi bi-arrow-up-right" aria-hidden="true" /></span>
    <span class="dashboard-metric-label">{{ label }}</span>
    <span v-if="loading" class="dashboard-skeleton dashboard-metric-value" role="status" :aria-label="`Loading ${label}`" />
    <span v-else-if="failed" class="dashboard-metric-error">Unavailable</span>
    <span v-else class="dashboard-metric-value">{{ count?.toLocaleString('en-US') ?? '—' }}</span>
    <span v-if="spark && !failed && !loading" class="creation-trend" :title="spark.description">
      <svg viewBox="0 0 70 21" width="56" height="18" aria-hidden="true"><polyline :points="spark.points" fill="none" stroke="currentColor" stroke-width="1.6" /></svg>
      Created · {{ spark.change }} vs prior 24h
    </span>
    <span class="dashboard-metric-note">{{ note }}</span>
  </NuxtLink>
</template>
<style scoped>
.creation-trend { display:flex; gap:8px; align-items:center; font-size:11px; color:var(--text-secondary); font-variant-numeric:tabular-nums }
.creation-trend svg { flex:none }
@media(max-width:760px) { .creation-trend { flex-wrap:wrap; gap:3px; font-size:10px } }
</style>
