<script setup lang="ts">
import { statusLabel } from '~/utils/format'
const props = withDefaults(defineProps<{ value: string; kind?: 'status' | 'type' }>(), { kind: 'status' })
const code = computed(() => props.value.toUpperCase().replaceAll(' ', '_'))
const tone = computed(() => {
  if (props.kind === 'type') return 'neutral'
  if (['COMPLETED', 'ACTIVE', 'IN_STOCK', 'SUCCEEDED'].includes(code.value)) return 'success'
  if (code.value === 'CONFIRMED') return 'info'
  if (['CANCELLED', 'FAILED', 'OUT_OF_STOCK'].includes(code.value)) return 'danger'
  if (['PENDING', 'LOW_STOCK'].includes(code.value)) return 'warning'
  return 'neutral'
})
const label = computed(() => props.kind === 'type'
  ? (code.value === 'BUSINESS' ? 'Business' : code.value === 'RETAIL' ? 'Personal' : statusLabel(props.value))
  : statusLabel(props.value))
</script>
<template><span class="admin-status" :data-tone="tone" :data-kind="kind">{{ label }}</span></template>
