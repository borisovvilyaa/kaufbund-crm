<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>
<template>
  <header class="admin-page-header">
    <div class="admin-page-heading">
      <nav v-if="$slots.breadcrumb" class="admin-page-breadcrumb" aria-label="Breadcrumb"><slot name="breadcrumb" /></nav>
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="description" class="page-subtitle">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="admin-page-actions"><slot name="actions" /></div>
  </header>
</template>
