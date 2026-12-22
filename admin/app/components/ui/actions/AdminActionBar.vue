<script setup lang="ts">
withDefaults(defineProps<{ position?: 'inline' | 'sticky' | 'fixed' }>(), { position: 'inline' })
</script>

<template>
  <footer class="kaufbund-action-bar" :class="`kaufbund-action-bar--${position}`">
    <div v-if="$slots.leading" class="kaufbund-action-bar__leading"><slot name="leading" /></div>
    <div v-if="$slots.status" class="kaufbund-action-bar__status"><slot name="status" /></div>
    <div class="kaufbund-action-bar__controls"><slot /></div>
  </footer>
</template>

<style scoped>
.kaufbund-action-bar{grid-column:1/-1;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--border);border-radius:13px;background:var(--surface);box-shadow:0 5px 22px #10110f12}
.kaufbund-action-bar--sticky{position:sticky;bottom:12px;z-index:10}
.kaufbund-action-bar--fixed{position:fixed;bottom:16px;left:calc((100% + var(--page-sidebar-width,0px))/2);transform:translateX(-50%);width:min(calc(var(--page-max-width) - 2*var(--page-gutter)),calc(100% - var(--page-sidebar-width,0px) - 2*var(--page-gutter)));transition:left var(--dur-sidebar) var(--ease-layout),width var(--dur-sidebar) var(--ease-layout);z-index:10}
.kaufbund-action-bar__leading{min-width:0;margin-right:auto}
.kaufbund-action-bar__status{min-width:0;margin-left:auto;color:var(--text-secondary);font-size:12px}
.kaufbund-action-bar__status :deep(p){margin:0;max-width:440px}
.kaufbund-action-bar__status :deep([role=alert]){color:var(--error)}
.kaufbund-action-bar__controls{margin-left:auto;min-width:0}
.kaufbund-action-bar__status+.kaufbund-action-bar__controls{margin-left:0}
.kaufbund-action-bar__leading :deep(.action-total){display:grid;gap:2px}
.kaufbund-action-bar__leading :deep(.action-total span){font-size:12px;color:var(--text-secondary)}
.kaufbund-action-bar__leading :deep(.action-total strong){font-size:20px;font-variant-numeric:tabular-nums}
@media(max-width:760px){.kaufbund-action-bar--fixed{bottom:max(8px,env(safe-area-inset-bottom))}
.kaufbund-action-bar__leading :deep(.action-total){display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px}
.kaufbund-action-bar__leading :deep(.action-total strong){font-size:16px;overflow-wrap:anywhere}
.kaufbund-action-bar__controls :deep(.kaufbund-action){padding:6px 8px;font-size:13px}}
@media(max-width:480px){.kaufbund-action-bar{padding:10px;gap:8px}.kaufbund-action-bar__status{flex-basis:100%;margin-left:0;order:-1}.kaufbund-action-bar__controls{width:100%;margin-left:0}.kaufbund-action-bar__leading{width:100%}}
@media(prefers-reduced-motion:reduce){.kaufbund-action-bar--fixed{transition:none}}
</style>
