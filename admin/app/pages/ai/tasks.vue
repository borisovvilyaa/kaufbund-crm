<script setup lang="ts">
await navigateTo('/ai/admin', { replace: true })
</script>

<template>
  <p class="redirect-state">Opening the shared AI administration workspace…</p>
</template>

<style scoped>
.redirect-state {
  padding: 24px;
  color: #737970;
  font-size: 12px;
}
</style>
