<script setup lang="ts">
withDefaults(defineProps<{
  columns: number
  rows?: number
  thumbnail?: boolean
  thumbnailColumn?: number
}>(), {
  rows: 6,
  thumbnail: false,
  thumbnailColumn: 1,
})
</script>

<template>
  <tr v-for="row in rows" :key="row" class="skeleton-table-row" aria-hidden="true">
    <td v-for="column in columns" :key="column">
      <span v-if="thumbnail && column === thumbnailColumn" class="skeleton-shape skeleton-thumb" />
      <span v-else class="skeleton-shape skeleton-line" :class="`skeleton-line-${(row + column) % 3}`" />
    </td>
  </tr>
</template>
