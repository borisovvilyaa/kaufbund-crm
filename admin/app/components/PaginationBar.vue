<script setup lang="ts">
import type { PaginatedMeta } from '~/utils/api/types'

const props = defineProps<{
  meta: PaginatedMeta | null
}>()

const emit = defineEmits<{
  change: [page: number]
}>()

const pages = computed(() => {
  if (!props.meta || props.meta.totalPages <= 1) return []
  const total = props.meta.totalPages
  const current = props.meta.page
  const start = Math.max(1, current - 2)
  const end = Math.min(total, current + 2)
  const list: number[] = []
  for (let i = start; i <= end; i++) list.push(i)
  return list
})
</script>

<template>
  <nav v-if="meta && meta.totalPages > 1" class="d-flex justify-content-between align-items-center mt-3">
    <small class="text-muted">
      Page {{ meta.page }} of {{ meta.totalPages }} · {{ meta.total }} total
    </small>
    <ul class="pagination pagination-sm mb-0">
      <li class="page-item" :class="{ disabled: meta.page <= 1 }">
        <button type="button" class="page-link" @click="emit('change', meta.page - 1)">Prev</button>
      </li>
      <li
        v-for="p in pages"
        :key="p"
        class="page-item"
        :class="{ active: p === meta.page }"
      >
        <button type="button" class="page-link" @click="emit('change', p)">{{ p }}</button>
      </li>
      <li class="page-item" :class="{ disabled: meta.page >= meta.totalPages }">
        <button type="button" class="page-link" @click="emit('change', meta.page + 1)">Next</button>
      </li>
    </ul>
  </nav>
</template>
