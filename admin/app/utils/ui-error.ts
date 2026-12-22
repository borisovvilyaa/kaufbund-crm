const messages: Record<string, string> = {
  NETWORK_ERROR: 'Unable to connect. Check your connection and try again.',
  UNAUTHORIZED: 'Your session has expired. Sign in again.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  NOT_FOUND: 'This record is no longer available.',
  VALIDATION_ERROR: 'Check the highlighted fields and try again.',
  BAD_REQUEST: 'Check the details and try again.',
  CONFLICT: 'This record has changed. Refresh it before trying again.',
  IDEMPOTENCY_PAYLOAD_MISMATCH: 'This request has already been submitted with different details. Review the order before trying again.',
  INSUFFICIENT_STOCK: 'There is not enough stock to complete this order.',
  TOO_MANY_REQUESTS: 'Too many requests. Wait a moment and try again.',
  AI_AUTHORIZATION: 'You do not have permission to use this AI feature.',
  AI_PROVIDER_FAILURE: 'The AI provider could not complete the request. Please try again.',
  AI_GLOBAL_EMERGENCY_SHUTDOWN: 'AI is currently paused by an administrator.',
}

/** Present authored English copy while the original API body stays available for diagnostics. */
export function apiErrorMessage(status: number, body: { code?: string; message?: unknown; error?: string }) {
  if (body.code && messages[body.code]) return messages[body.code]!
  const original = Array.isArray(body.message) ? body.message.join(' ') : String(body.message ?? '')
  if (/insufficient stock|not enough stock/i.test(original)) return messages.INSUFFICIENT_STOCK!
  if (/last active.*admin/i.test(original)) return 'Keep at least one active administrator.'
  if (/email.*(already|use)/i.test(original)) return 'This email address is already in use.'
  if (/stale|changed since|updated by another/i.test(original)) return messages.CONFLICT!
  if (/password|credentials/i.test(original) && status === 401) return 'The email or password is incorrect.'
  const statusMessages: Record<number, string> = {
    400: messages.BAD_REQUEST!, 401: messages.UNAUTHORIZED!, 403: messages.FORBIDDEN!,
    404: messages.NOT_FOUND!, 409: messages.CONFLICT!,
    413: 'The file is too large. Choose a smaller file.',
    422: messages.VALIDATION_ERROR!, 429: messages.TOO_MANY_REQUESTS!,
  }
  return statusMessages[status] ?? 'Something went wrong. Please try again.'
}
