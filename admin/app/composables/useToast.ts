import type { ToastInput, ToastItem, ToastPromiseMessages, ToastType } from '~/types/toast'

const MAX_VISIBLE = 3
const DEFAULT_DURATIONS: Record<ToastType, number | null> = {
  success: 4000,
  info: 5000,
  warning: 6000,
  error: null,
  loading: null,
}

const DEFAULT_ICONS: Record<ToastType, string> = {
  success: 'bi-check2',
  error: 'bi-exclamation-lg',
  warning: 'bi-exclamation-triangle',
  info: 'bi-info-lg',
  loading: 'bi-arrow-repeat',
}

const DEFAULT_TITLES: Record<ToastType, string> = {
  success: 'Success',
  error: 'Error',
  warning: 'Warning',
  info: 'Information',
  loading: 'Working',
}

function createId() {
  return `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function normalizeInput(type: ToastType, input: string | ToastInput): ToastInput {
  if (typeof input === 'string') return { type, description: input, title: DEFAULT_TITLES[type] }
  return { ...input, type: input.type || type }
}

function toItem(type: ToastType, input: string | ToastInput): ToastItem {
  const normalized = normalizeInput(type, input)
  const persistent = normalized.persistent ?? (normalized.duration === null || type === 'loading' || type === 'error')
  const duration = persistent
    ? null
    : (normalized.duration ?? DEFAULT_DURATIONS[type])
  return {
    id: normalized.id || createId(),
    type,
    title: normalized.title || DEFAULT_TITLES[type],
    description: normalized.description,
    duration,
    persistent,
    progress: normalized.progress ?? null,
    dedupeKey: normalized.dedupeKey,
    action: normalized.action,
    undo: normalized.undo,
    icon: normalized.icon || DEFAULT_ICONS[type],
    createdAt: Date.now(),
  }
}

export function useToast() {
  const toasts = useState<ToastItem[]>('admin-toasts', () => [])
  const queue = useState<ToastItem[]>('admin-toast-queue', () => [])

  function promoteQueue() {
    while (toasts.value.length < MAX_VISIBLE && queue.value.length) {
      const next = queue.value.shift()
      if (next) toasts.value = [...toasts.value, next]
    }
  }

  function upsert(item: ToastItem) {
    if (item.dedupeKey) {
      const existingVisible = toasts.value.find(toast => toast.dedupeKey === item.dedupeKey)
      if (existingVisible) {
        toasts.value = toasts.value.map(toast => toast.id === existingVisible.id ? { ...item, id: existingVisible.id } : toast)
        return existingVisible.id
      }
      const existingQueued = queue.value.find(toast => toast.dedupeKey === item.dedupeKey)
      if (existingQueued) {
        queue.value = queue.value.map(toast => toast.id === existingQueued.id ? { ...item, id: existingQueued.id } : toast)
        return existingQueued.id
      }
    }

    if (toasts.value.length >= MAX_VISIBLE) {
      queue.value = [...queue.value, item]
      return item.id
    }

    toasts.value = [...toasts.value, item]
    return item.id
  }

  function push(type: ToastType, input: string | ToastInput) {
    return upsert(toItem(type, input))
  }

  function success(input: string | ToastInput) {
    return push('success', input)
  }

  function error(input: string | ToastInput) {
    return push('error', input)
  }

  function warning(input: string | ToastInput) {
    return push('warning', input)
  }

  function info(input: string | ToastInput) {
    return push('info', input)
  }

  function loading(input: string | ToastInput) {
    return push('loading', typeof input === 'string'
      ? { description: input, persistent: true }
      : { ...input, persistent: true, duration: null })
  }

  function update(id: string, input: Partial<ToastInput> & { type?: ToastType }) {
    const apply = (toast: ToastItem): ToastItem => {
      const type = input.type || toast.type
      const persistent = input.persistent ?? (input.duration === null || type === 'loading' || type === 'error')
      return {
        ...toast,
        type,
        title: input.title ?? toast.title,
        description: input.description ?? toast.description,
        duration: persistent ? null : (input.duration ?? toast.duration ?? DEFAULT_DURATIONS[type]),
        persistent,
        progress: input.progress === undefined ? toast.progress : input.progress,
        action: input.action === undefined ? toast.action : input.action,
        undo: input.undo === undefined ? toast.undo : input.undo,
        icon: input.icon || DEFAULT_ICONS[type],
        dedupeKey: input.dedupeKey ?? toast.dedupeKey,
        createdAt: Date.now(),
      }
    }

    if (toasts.value.some(toast => toast.id === id)) {
      toasts.value = toasts.value.map(toast => toast.id === id ? apply(toast) : toast)
      return id
    }
    if (queue.value.some(toast => toast.id === id)) {
      queue.value = queue.value.map(toast => toast.id === id ? apply(toast) : toast)
      return id
    }
    return upsert(toItem(input.type || 'info', { ...input, id }))
  }

  function dismiss(id: string) {
    toasts.value = toasts.value.filter(toast => toast.id !== id)
    queue.value = queue.value.filter(toast => toast.id !== id)
    promoteQueue()
  }

  function dismissAll() {
    toasts.value = []
    queue.value = []
  }

  async function promise<T>(work: Promise<T> | (() => Promise<T>), messages: ToastPromiseMessages<T>) {
    const pending = typeof work === 'function' ? work() : work
    const loadingId = loading(messages.loading)
    try {
      const value = await pending
      const successInput = typeof messages.success === 'function' ? messages.success(value) : messages.success
      update(loadingId, {
        ...normalizeInput('success', successInput),
        type: 'success',
        persistent: false,
        duration: DEFAULT_DURATIONS.success,
      })
      return value
    } catch (err) {
      const errorInput = typeof messages.error === 'function' ? messages.error(err) : messages.error
      update(loadingId, {
        ...normalizeInput('error', errorInput),
        type: 'error',
        persistent: true,
        duration: null,
      })
      throw err
    }
  }

  return {
    toasts,
    queue,
    success,
    error,
    warning,
    info,
    loading,
    promise,
    update,
    dismiss,
    dismissAll,
    MAX_VISIBLE,
  }
}
