<script setup lang="ts">
import { statusLabel } from '~/utils/format'

const props = defineProps<{ value: string }>()
const code = computed(() => props.value.toUpperCase())
</script>

<template>
  <span class="order-status" :data-status="code">
    <span class="order-status-dot" aria-hidden="true" />
    {{ statusLabel(value) }}
  </span>
</template>

<style scoped>
.order-status {
  display:inline-flex;
  align-items:center;
  gap:8px;
  color:var(--primary);
  font-size:13px;
  font-weight:400;
  line-height:1.4;
  white-space:nowrap;
}
.order-status-dot {
  flex:0 0 7px;
  height:7px;
  border-radius:50%;
  background:var(--order-status-dot, var(--text-secondary, #71717a));
}
.order-status[data-status="CONFIRMED"] { --order-status-dot:var(--info, #4075dc); }
.order-status[data-status="COMPLETED"] { --order-status-dot:var(--success, #16805b); }
.order-status[data-status="CANCELLED"] { --order-status-dot:var(--error, #dc5252); }
.order-status[data-status="PENDING"] { --order-status-dot:var(--warning, #d97706); }
</style>
