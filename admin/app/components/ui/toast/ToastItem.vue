<script setup lang="ts">
import type { ToastItem as ToastModel } from '~/types/toast'

const props = defineProps<{ toast: ToastModel }>()
const emit = defineEmits<{ dismiss: [id: string] }>()

const { dismiss } = useToast()
let dismissTimer: ReturnType<typeof setTimeout> | undefined
let timerStartedAt = 0
let remainingMs = 0
const isPaused = ref(false)
const isHovered = ref(false)
const isFocused = ref(false)
const dismissDuration = ref(0)

function clearTimer() {
  if (dismissTimer) {
    clearTimeout(dismissTimer)
    dismissTimer = undefined
  }
}

function startTimer() {
  clearTimer()
  if (isPaused.value || props.toast.duration == null || !import.meta.client) return
  timerStartedAt = Date.now()
  dismissTimer = setTimeout(() => emit('dismiss', props.toast.id), remainingMs)
}

function pauseTimer() {
  if (isPaused.value || props.toast.duration == null) return
  isPaused.value = true
  if (dismissTimer) {
    clearTimeout(dismissTimer)
    dismissTimer = undefined
    remainingMs = Math.max(0, remainingMs - (Date.now() - timerStartedAt))
  }
}

function syncPauseState() {
  if (isHovered.value || isFocused.value) pauseTimer()
  else if (isPaused.value) {
    isPaused.value = false
    startTimer()
  }
}

function onFocusOut(event: FocusEvent) {
  isFocused.value = event.currentTarget instanceof HTMLElement
    && !!event.relatedTarget
    && event.currentTarget.contains(event.relatedTarget as Node)
  syncPauseState()
}

function runAction() {
  const action = props.toast.action || props.toast.undo
  if (!action) return
  if (action.onClick) action.onClick()
  else if (action.id && import.meta.client) {
    window.dispatchEvent(new CustomEvent('flash-toast-action', { detail: { id: action.id } }))
  }
  dismiss(props.toast.id)
}

watch(() => props.toast, (next) => {
  clearTimer()
  remainingMs = next.duration ?? 0
  dismissDuration.value = remainingMs
  isPaused.value = isHovered.value || isFocused.value
  startTimer()
}, { immediate: true, deep: true })

onBeforeUnmount(clearTimer)
</script>

<template>
  <div
    class="premium-toast"
    :class="[`premium-toast-${toast.type}`, { 'is-paused': isPaused }]"
    :role="toast.type === 'error' ? 'alert' : 'status'"
    @mouseenter="isHovered = true; syncPauseState()"
    @mouseleave="isHovered = false; syncPauseState()"
    @focusin="isFocused = true; syncPauseState()"
    @focusout="onFocusOut"
  >
    <span class="premium-toast-icon" aria-hidden="true">
      <i class="bi" :class="[toast.icon, { 'is-spinning': toast.type === 'loading' }]" />
    </span>
    <div class="premium-toast-copy">
      <strong>{{ toast.title }}</strong>
      <span v-if="toast.description">{{ toast.description }}</span>
      <div v-if="toast.progress != null" class="premium-toast-progress-track" aria-hidden="true">
        <span class="premium-toast-progress-fill" :style="{ width: `${Math.max(0, Math.min(100, toast.progress))}%` }" />
      </div>
    </div>
    <button
      v-if="toast.action || toast.undo"
      type="button"
      class="premium-toast-action"
      @click="runAction"
    >
      {{ (toast.action || toast.undo)?.label }}
    </button>
    <button
      type="button"
      class="premium-toast-close"
      aria-label="Dismiss notification"
      title="Dismiss"
      @click="emit('dismiss', toast.id)"
    >
      <i class="bi bi-x-lg" />
    </button>
    <span
      v-if="toast.duration != null"
      class="premium-toast-countdown"
      :style="{ '--toast-duration': `${dismissDuration}ms` }"
      aria-hidden="true"
    />
  </div>
</template>
