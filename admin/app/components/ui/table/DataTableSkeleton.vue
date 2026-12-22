<script setup lang="ts">
withDefaults(defineProps<{ columns?: number; rows?: number; density?: 'comfortable' | 'compact' }>(), { columns: 5, rows: 6, density: 'comfortable' })
</script>

<template>
  <tbody aria-label="Loading table records" role="status">
    <tr v-for="row in rows" :key="row" aria-hidden="true" class="data-table-skeleton-row" :class="`is-${density}`">
      <td v-for="column in columns" :key="column">
        <span class="skeleton-shape data-table-skeleton-cell" />
      </td>
    </tr>
  </tbody>
</template>
