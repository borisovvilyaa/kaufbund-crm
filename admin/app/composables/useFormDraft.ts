import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'

export function useFormDraft<T extends Record<string, unknown>>(key: string, state: T, hasExtraChanges: () => boolean = () => false) {
  const baseline = ref('')
  const ready = ref(false)
  const restored = ref(false)
  const status = ref('')
  const current = () => JSON.stringify(toRaw(state))
  const dirty = computed(() => ready.value && (current() !== baseline.value || hasExtraChanges()))
  let timer: ReturnType<typeof setTimeout> | undefined

  function restore(target: Record<string, unknown>, source: Record<string, unknown>) {
    for (const [field, value] of Object.entries(source)) {
      const existing = target[field]
      if (existing && value && typeof existing === 'object' && typeof value === 'object' && !Array.isArray(existing) && !Array.isArray(value)) {
        restore(existing as Record<string, unknown>, value as Record<string, unknown>)
      } else {
        target[field] = value
      }
    }
  }

  function initialize() {
    baseline.value = current()
    ready.value = true
    try {
      const saved = localStorage.getItem(key)
      if (!saved) return
      const data = JSON.parse(saved) as { value?: Partial<T>; savedAt?: number }
      if (!data.value || typeof data.value !== 'object') return
      if (window.confirm('A saved draft is available on this device. Restore it?')) {
        restore(state, data.value as Record<string, unknown>)
        restored.value = true
        status.value = 'Draft restored from this device'
      } else {
        localStorage.removeItem(key)
      }
    } catch {
      localStorage.removeItem(key)
    }
  }

  watch(state, () => {
    if (!ready.value) return
    if (!dirty.value) { status.value = ''; return }
    status.value = 'Unsaved changes'
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify({ value: toRaw(state), savedAt: Date.now() }))
        status.value = 'Draft saved on this device'
      } catch {
        status.value = 'Unsaved changes'
      }
    }, 700)
  }, { deep: true })

  function markSaved() {
    if (timer) clearTimeout(timer)
    baseline.value = current()
    ready.value = true
    status.value = ''
    restored.value = false
    localStorage.removeItem(key)
  }

  function discardDraft() {
    if (timer) clearTimeout(timer)
    localStorage.removeItem(key)
    baseline.value = current()
    status.value = ''
    restored.value = false
  }

  function confirmLeave() {
    return !dirty.value || window.confirm('You have unsaved changes. Leave this page and discard them?')
  }

  function handleBeforeUnload(event: BeforeUnloadEvent) {
    if (!dirty.value) return
    event.preventDefault()
    event.returnValue = ''
  }

  if (import.meta.client) window.addEventListener('beforeunload', handleBeforeUnload)
  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer)
    if (import.meta.client) window.removeEventListener('beforeunload', handleBeforeUnload)
  })

  return { dirty, status, restored, initialize, markSaved, discardDraft, confirmLeave }
}
