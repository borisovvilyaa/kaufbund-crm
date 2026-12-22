<script setup lang="ts">
import type { RecordLink } from '../composables/useRecordLinks'
const props = defineProps<RecordLink>()
const { visit, path, stars, toggle } = useRecordLinks()
const marked = computed(() => stars.value.includes(path(props)))
watch(
  () => [props.id, props.label],
  () => {
    if (props.id && props.label) visit({ ...props })
  },
  { immediate: true },
)
const toast = useToast()
function change() {
  const record = { ...props }
  toggle(record)
  if (!marked.value)
    toast.info({
      description: 'Removed from favorites',
      undo: {
        label: 'Undo',
        onClick: () => {
          if (!stars.value.includes(path(record))) toggle(record)
        },
      },
    })
}
</script>
<template>
  <button
    type="button"
    class="btn btn-sm"
    aria-label="Favorite"
    :aria-pressed="marked"
    :title="marked ? 'Remove from favorites' : 'Add to favorites'"
    @click="change"
  >
    <i class="bi" :class="marked ? 'bi-star-fill' : 'bi-star'" aria-hidden="true" />
  </button>
</template>
