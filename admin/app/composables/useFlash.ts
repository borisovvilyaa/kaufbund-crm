/**
 * Compatibility bridge over the global toast engine.
 * Existing pages continue calling setSuccess/setError while UI is rendered by ToastViewport.
 */
export function useFlash() {
  const toast = useToast()

  // Kept for any residual template bindings; ToastViewport is the source of truth.
  const error = useState<string>('flash-error', () => '')
  const success = useState<string>('flash-success', () => '')
  const successTitle = useState<string>('flash-success-title', () => 'Success')
  const successAction = useState<{ label: string; id: string } | null>('flash-success-action', () => null)

  function clear() {
    error.value = ''
    success.value = ''
    successTitle.value = 'Success'
    successAction.value = null
  }

  function setError(message: unknown) {
    success.value = ''
    successTitle.value = 'Success'
    successAction.value = null
    const text = message instanceof Error
      ? message.message
      : String(message || 'Something went wrong')
    error.value = text
    toast.error({
      title: 'Error',
      description: text,
      dedupeKey: `error:${text}`,
      persistent: true,
    })
  }

  function setSuccess(message: string, options?: { title?: string; actionLabel?: string; actionId?: string }) {
    error.value = ''
    success.value = message
    successTitle.value = options?.title || 'Success'
    successAction.value = options?.actionLabel && options.actionId
      ? { label: options.actionLabel, id: options.actionId }
      : null
    toast.success({
      title: options?.title || 'Success',
      description: message,
      dedupeKey: `success:${options?.title || 'Success'}:${message}`,
      action: options?.actionLabel && options.actionId
        ? { label: options.actionLabel, id: options.actionId }
        : undefined,
    })
  }

  return { error, success, successTitle, successAction, clear, setError, setSuccess }
}
