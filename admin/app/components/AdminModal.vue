<script setup lang="ts">
import AdminActionGroup from '~/components/ui/actions/AdminActionGroup.vue'
const props = defineProps<{
  modelValue: boolean
  title: string
  description?: string
  size?: 'default' | 'wide'
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const panel = ref<HTMLElement | null>(null)
let previousFocus: HTMLElement | null = null

const changed = ref(false)
function dirty() {
  return props.modelValue && changed.value
}
function allowClose() {
  return !dirty() || window.confirm('Discard unsaved changes?')
}
function warn(event: BeforeUnloadEvent) {
  if (dirty()) { event.preventDefault(); event.returnValue = true }
}
function interceptCancel(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('[data-form-cancel]') && !allowClose()) {
    event.preventDefault()
    event.stopPropagation()
  }
}
onMounted(() => window.addEventListener('beforeunload', warn))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))
const unregister = useRouter().beforeEach(() => allowClose())
onBeforeUnmount(unregister)
function close() {
  if (!allowClose()) return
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
  changed.value = false
  if (open) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.classList.add('admin-modal-open')
    await nextTick()
    const firstInput = panel.value?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
    ;(firstInput || panel.value)?.focus()
  } else {
    document.body.classList.remove('admin-modal-open')
    previousFocus?.focus()
    previousFocus = null
  }
}, { flush: 'post' })

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.body.classList.remove('admin-modal-open')
  previousFocus?.focus()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="admin-modal">
      <div v-if="modelValue" class="admin-modal-backdrop" @click.self="close">
        <section
          ref="panel"
          class="admin-modal-panel"
          :class="`admin-modal-${size || 'default'}`"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-modal-title"
          tabindex="-1"
          @keydown="onKeydown"
          @input="changed = true"
          @change="changed = true"
          @click.capture="interceptCancel"
        >
          <header class="admin-modal-header">
            <div class="admin-modal-heading">
              <h2 id="admin-modal-title">{{ title }}</h2>
              <p v-if="description">{{ description }}</p>
            </div>
            <button type="button" class="admin-modal-close" aria-label="Close dialog" @click="close">
              <i class="bi bi-x-lg" />
            </button>
          </header>
          <div class="admin-modal-body"><slot /></div>
          <footer v-if="$slots.footer" class="admin-modal-footer"><AdminActionGroup aria-label="Dialog actions"><slot name="footer" /></AdminActionGroup></footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
