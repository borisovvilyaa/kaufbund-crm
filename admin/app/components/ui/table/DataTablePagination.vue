<script setup lang="ts">
import type { PaginatedMeta } from '~/utils/api/types'

const props = withDefaults(defineProps<{ meta: PaginatedMeta; disabled?: boolean; showPageSize?: boolean; pageSizes?: number[] }>(), {
  showPageSize: true,
  pageSizes: () => [10, 20, 50, 100],
})
const emit = defineEmits<{ change: [page: number]; 'page-size-change': [size: number] }>()
const start = computed(() => props.meta.total ? (props.meta.page - 1) * props.meta.limit + 1 : 0)
const end = computed(() => Math.min(props.meta.total, props.meta.page * props.meta.limit))
const pages = computed(() => {
  if (props.meta.totalPages <= 1) return []
  const first = Math.max(1, props.meta.page - 1)
  const last = Math.min(props.meta.totalPages, first + 2)
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
})
</script>

<template>
  <footer class="data-table-pagination" aria-label="Table pagination">
    <span class="data-table-range">{{ start }}–{{ end }} <span>of {{ meta.total.toLocaleString('en-US') }}</span></span>
    <label v-if="showPageSize" class="data-table-page-size"><span>Rows</span><select :value="meta.limit" :disabled="disabled" aria-label="Rows per page" @change="emit('page-size-change', Number(($event.target as HTMLSelectElement).value))"><option v-for="size in pageSizes" :key="size" :value="size">{{ size }}</option></select></label>
    <div v-if="meta.totalPages > 1" class="data-table-page-controls">
      <button type="button" aria-label="Previous page" :disabled="disabled || meta.page <= 1" @click="emit('change', meta.page - 1)"><i class="bi bi-chevron-left" aria-hidden="true" /></button>
      <button v-for="page in pages" :key="page" type="button" :disabled="disabled" :aria-label="`Page ${page}`" :aria-current="page === meta.page ? 'page' : undefined" :class="{ 'is-current': page === meta.page }" @click="emit('change', page)">{{ page }}</button>
      <button type="button" aria-label="Next page" :disabled="disabled || meta.page >= meta.totalPages" @click="emit('change', meta.page + 1)"><i class="bi bi-chevron-right" aria-hidden="true" /></button>
    </div>
    <span v-else class="data-table-page-total">Page {{ meta.page }} of {{ Math.max(1, meta.totalPages) }}</span>
  </footer>
</template>
