<script setup lang="ts">
const props = defineProps<{
  modelValue: boolean
  title?: string
  description?: string
  width?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const panel = ref<HTMLElement | null>(null)
let previousFocus: HTMLElement | null = null

function close() {
  emit('update:modelValue', false)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (event.key !== 'Tab' || !panel.value) return
  const focusable = Array.from(panel.value.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )).filter(element => element.offsetParent !== null)
  if (!focusable.length) {
    event.preventDefault()
    panel.value.focus()
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(() => props.modelValue, async (open) => {
  if (!import.meta.client) return
  if (open) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.classList.add('admin-drawer-open')
    await nextTick()
    panel.value?.focus()
  } else {
    document.body.classList.remove('admin-drawer-open')
    previousFocus?.focus()
    previousFocus = null
  }
}, { flush: 'post' })

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.body.classList.remove('admin-drawer-open')
})
</script>

<template>
  <Teleport to="body">
    <Transition name="admin-drawer">
      <div v-if="modelValue" class="admin-drawer-backdrop" @click.self="close">
        <aside
          ref="panel"
          class="admin-drawer-panel"
          :style="{ '--drawer-width': width || '520px' }"
          role="dialog"
          aria-modal="true"
          :aria-label="title || 'Details'"
          tabindex="-1"
          @keydown="onKeydown"
        >
          <header class="admin-drawer-header">
            <div>
              <h2>{{ title }}</h2>
              <p v-if="description">{{ description }}</p>
            </div>
            <button type="button" class="admin-drawer-close" aria-label="Close drawer" @click="close">
              <i class="bi bi-x-lg" />
            </button>
          </header>
          <div class="admin-drawer-body">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="admin-drawer-footer">
            <slot name="footer" />
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
