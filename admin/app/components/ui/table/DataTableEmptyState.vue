<script setup lang="ts">
defineProps<{
  title: string
  description?: string
  icon?: string
}>()
</script>

<template>
  <div class="data-table-empty">
    <span class="data-table-empty-icon"><i class="bi" :class="icon || 'bi-inbox'" /></span>
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
    <div v-if="$slots.action" class="data-table-empty-action"><slot name="action" /></div>
  </div>
</template>
