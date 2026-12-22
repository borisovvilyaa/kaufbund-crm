<script setup lang="ts">
import ToastItem from '~/components/ui/toast/ToastItem.vue'

const { toasts, dismiss } = useToast()
const ready = ref(false)

onNuxtReady(() => { ready.value = true })
</script>

<template>
  <Teleport v-if="ready" to="body">
    <div class="premium-toast-viewport" aria-live="polite" aria-relevant="additions text" aria-atomic="false">
      <TransitionGroup name="premium-toast">
        <ToastItem
          v-for="toast in toasts"
          :key="toast.id"
          :toast="toast"
          @dismiss="dismiss"
        />
      </TransitionGroup>
    </div>
  </Teleport>
</template>
