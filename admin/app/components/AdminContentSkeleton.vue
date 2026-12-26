<script setup lang="ts">
withDefaults(defineProps<{ label: string; variant?: 'rows' | 'history' | 'conversation' | 'workspace' | 'catalog'; rows?: number }>(), { variant: 'rows', rows: 4 })
</script>

<template>
  <div class="content-skeleton" :class="`content-skeleton--${variant}`" role="status" :aria-label="label" aria-live="polite" aria-busy="true">
    <span class="visually-hidden">{{ label }}</span>
    <template v-if="variant === 'workspace'">
      <div class="content-skeleton-panel" aria-hidden="true"><span class="skeleton-shape content-skeleton-title" /><div class="content-skeleton-metrics"><span v-for="n in 4" :key="n" class="skeleton-shape content-skeleton-metric" /></div><span v-for="n in 3" :key="n" class="skeleton-shape content-skeleton-line" /></div>
    </template>
    <template v-else-if="variant === 'history'">
      <span class="skeleton-shape group-label" />
      <div v-for="width in [75,56,86,67,48,80]" :key="width" class="history-item" aria-hidden="true">
        <span class="skeleton-shape history-icon" />
        <div>
          <span class="skeleton-shape" :style="{width: width+'%'}" />
          <span class="skeleton-shape timestamp" />
        </div>
      </div>
    </template>
    <template v-else-if="variant === 'conversation'">
      <div v-for="n in rows" :key="n" class="thread-item" :class="{ question: n % 2 }" aria-hidden="true">
        <span class="skeleton-shape author" />
        <div v-if="n % 2" class="bubble"><span class="skeleton-shape" /></div>
        <template v-else>
          <span class="skeleton-shape" :style="{width:n===2?'90%':'75%'}" />
          <span class="skeleton-shape" :style="{width:n===2?'68%':'88%'}" />
          <span class="skeleton-shape" :style="{width:n===2?'40%':'52%'}" />
        </template>
      </div>
    </template>
    <template v-else>
      <div v-for="n in rows" :key="n" class="content-skeleton-row" aria-hidden="true"><span v-if="variant === 'catalog'" class="skeleton-shape content-skeleton-thumb" /><div><span class="skeleton-shape content-skeleton-line" /><span class="skeleton-shape content-skeleton-line short" /></div><span class="skeleton-shape content-skeleton-end" /></div>
    </template>
  </div>
</template>

<style scoped>
.content-skeleton{min-width:0}.content-skeleton-row{display:flex;align-items:center;gap:12px;min-height:64px;padding:12px 4px;border-bottom:1px solid var(--border)}.content-skeleton-row>div{flex:1;min-width:0;display:grid;gap:8px}.content-skeleton-line{display:block;width:min(70%,340px);height:12px}.content-skeleton-line.short{width:min(42%,200px);height:10px}.content-skeleton-end{width:64px;height:12px}.content-skeleton-thumb{width:40px;height:40px;flex:0 0 40px;border-radius:8px}.content-skeleton-panel{background:var(--surface);border-radius:16px;padding:24px;display:grid;gap:16px}.content-skeleton-title{width:180px;height:24px}.content-skeleton-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.content-skeleton-metric{height:96px;border-radius:12px}.content-skeleton--workspace{padding:16px 0}@media(max-width:700px){.content-skeleton-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}

.content-skeleton--conversation,.content-skeleton--history { overflow:hidden; flex-shrink:0 }
.content-skeleton--conversation { display:grid; gap:30px; padding:16px 0 }
.thread-item,.history-item>div { display:grid; gap:10px }
.thread-item { width:min(88%,610px) }
.thread-item.question { justify-self:end; width:min(60%,350px) }
.thread-item:nth-child(3) { width:min(48%,255px) }
.thread-item span,.history-item span { height:11px; border-radius:5px }
.thread-item .author { width:92px; height:9px; margin-bottom:3px; background:#dfe2e7 }
.question .author {width:64px}
.bubble { padding:16px; background:var(--surface-soft,#f7f7f8);border-radius:14px 5px 14px 14px }
.bubble span {background:#e5e7eb}
.group-label { width:48px;height:9px;margin:6px 6px 10px }
.history-item { display:grid; grid-template-columns:16px 1fr; gap:10px; align-items:center; padding:12px 8px }
.history-item .history-icon {height:16px}
.history-item .timestamp {width:35px;height:7px}
@media (prefers-reduced-motion:no-preference) {
  .content-skeleton { animation: reveal .18s ease-out .12s backwards }
  @keyframes reveal {from { opacity:0 } to { opacity:1 }}
}
@media(max-height:650px){.thread-item:nth-child(n+3){display:none}}
</style>
