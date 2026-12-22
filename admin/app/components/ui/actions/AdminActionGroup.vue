<script setup lang="ts">
withDefaults(defineProps<{ mobileColumns?: 1 | 2 }>(), { mobileColumns: 1 })
</script>

<template>
  <div class="kaufbund-action-group" :class="{ 'kaufbund-action-group--pair': mobileColumns === 2 }" role="group"><slot /></div>
</template>

<style scoped>
.kaufbund-action-group{display:inline-grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);align-items:stretch;gap:8px;width:max-content;max-width:100%;min-width:0}
.kaufbund-action-group :deep(> .kaufbund-action),.kaufbund-action-group :deep(> .btn){width:100%;height:100%;min-width:0}
.kaufbund-action-group :deep(> .btn){min-height:44px;padding:10px 16px;font-size:14px;line-height:1.4;border-width:1px;box-sizing:border-box}
@media(max-width:480px){.kaufbund-action-group{grid-auto-flow:row;grid-template-columns:minmax(0,1fr);width:100%}.kaufbund-action-group--pair{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
