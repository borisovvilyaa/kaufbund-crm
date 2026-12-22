<script setup lang="ts">
defineProps<{ active: boolean }>()
</script>
<template><AdminStatusBadge :value="active ? 'ACTIVE' : 'INACTIVE'" /></template>
