<script setup lang="ts">
const config = useRuntimeConfig()
</script>

<template>
  <NuxtLink to="/" class="kaufbund-brand" :aria-label="`${config.public.appName} home`" :title="String(config.public.appName)">
    <img class="brand-mark" src="/favicon.svg?v=kaufbund-5" alt="" width="32" height="32" />
    <span class="brand-copy" aria-hidden="true">
      <img src="/kaufbund-wordmark-charcoal.svg" alt="" width="95" height="16" />
    </span>
  </NuxtLink>
</template>
