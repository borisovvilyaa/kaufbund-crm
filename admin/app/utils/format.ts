/** Keep currency identity explicit, including in multi-currency lists. */
export function formatMoney(value: string | number, currency = 'USD') {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code' }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

/** Preserve the instant and the browser's local timezone, with explicit English copy. */
export function formatDateTime(value: string | number | Date | null | undefined) {
  if (value == null || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date)
}

export function statusLabel(value: unknown) {
  if (typeof value !== 'string' || !value) return 'Unavailable'
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll('_', ' ')
}

export function formatDateOnly(value: string | number | Date | null | undefined) {
  if (value == null || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}
