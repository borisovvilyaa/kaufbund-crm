export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading'

export type ToastAction = {
  label: string
  onClick?: () => void
  /** Legacy flash bridge: dispatches `flash-toast-action` with this id */
  id?: string
}

export type ToastInput = {
  id?: string
  type?: ToastType
  title?: string
  description?: string
  duration?: number | null
  persistent?: boolean
  progress?: number | null
  dedupeKey?: string
  action?: ToastAction
  undo?: ToastAction
  icon?: string
}

export type ToastItem = {
  id: string
  type: ToastType
  title: string
  description?: string
  duration: number | null
  persistent: boolean
  progress: number | null
  dedupeKey?: string
  action?: ToastAction
  undo?: ToastAction
  icon: string
  createdAt: number
}

export type ToastPromiseMessages<T> = {
  loading: string | ToastInput
  success: string | ToastInput | ((value: T) => string | ToastInput)
  error: string | ToastInput | ((error: unknown) => string | ToastInput)
}
