<script setup lang="ts">
withDefaults(defineProps<{ label: string; variant?: 'rows' | 'conversation' | 'workspace' | 'catalog'; rows?: number }>(), { variant: 'rows', rows: 4 })
</script>

<template>
  <div class="content-skeleton" :class="`content-skeleton--${variant}`" role="status" :aria-label="label" aria-live="polite" aria-busy="true">
    <span class="visually-hidden">{{ label }}</span>
    <template v-if="variant === 'workspace'">
      <div class="content-skeleton-panel" aria-hidden="true"><span class="skeleton-shape content-skeleton-title" /><div class="content-skeleton-metrics"><span v-for="n in 4" :key="n" class="skeleton-shape content-skeleton-metric" /></div><span v-for="n in 3" :key="n" class="skeleton-shape content-skeleton-line" /></div>
    </template>
    <template v-else-if="variant === 'conversation'">
      <div v-for="n in 3" :key="n" class="content-skeleton-message" :class="{ 'is-reply': n === 2 }" aria-hidden="true"><span class="skeleton-shape content-skeleton-avatar" /><div><span class="skeleton-shape content-skeleton-line" /><span class="skeleton-shape content-skeleton-line short" /></div></div>
    </template>
    <template v-else>
      <div v-for="n in rows" :key="n" class="content-skeleton-row" aria-hidden="true"><span v-if="variant === 'catalog'" class="skeleton-shape content-skeleton-thumb" /><div><span class="skeleton-shape content-skeleton-line" /><span class="skeleton-shape content-skeleton-line short" /></div><span class="skeleton-shape content-skeleton-end" /></div>
    </template>
  </div>
</template>

<style scoped>
.content-skeleton{min-width:0}.content-skeleton-row{display:flex;align-items:center;gap:12px;min-height:64px;padding:12px 4px;border-bottom:1px solid var(--border)}.content-skeleton-row>div,.content-skeleton-message>div{flex:1;min-width:0;display:grid;gap:8px}.content-skeleton-line{display:block;width:min(70%,340px);height:12px}.content-skeleton-line.short{width:min(42%,200px);height:10px}.content-skeleton-end{width:64px;height:12px}.content-skeleton-thumb,.content-skeleton-avatar{width:40px;height:40px;flex:0 0 40px;border-radius:8px}.content-skeleton-message{display:flex;gap:12px;max-width:80%;margin:16px 0 24px}.content-skeleton-message.is-reply{margin-left:auto;flex-direction:row-reverse}.content-skeleton-panel{background:var(--surface);border-radius:16px;padding:24px;display:grid;gap:16px}.content-skeleton-title{width:180px;height:24px}.content-skeleton-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.content-skeleton-metric{height:96px;border-radius:12px}.content-skeleton--workspace{padding:16px 0}@media(max-width:700px){.content-skeleton-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.content-skeleton-message{max-width:100%}}
</style>
