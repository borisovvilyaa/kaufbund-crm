<script setup lang="ts">
const props = defineProps<{ value: string; label: string }>()
const toast = useToast()
async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
    toast.success(props.label + ' copied')
  } catch {
    toast.error('Clipboard unavailable. Select the text to copy it.')
  }
}
</script>
<template>
  <button type="button" class="copy-value" :aria-label="'Copy ' + label" :title="'Copy ' + label" @click.stop="copy">
    <i class="bi bi-copy" aria-hidden="true" />
  </button>
</template>
<style scoped>
.copy-value { background: transparent; border: 0; color: var(--text-secondary); font-size: 13px; padding: 4px 7px; border-radius: 6px }
.copy-value:hover { color: var(--primary); background: var(--surface-hover) }
</style>
