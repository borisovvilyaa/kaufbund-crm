import { eventLabel } from '~/utils/activity'
import type { Order } from '~/utils/api/types'

export type AdminNotificationCategory =
  | 'orders'
  | 'inventory'
  | 'customers'
  | 'documents'
  | 'ai'
  | 'system'
  | 'team'

export type AdminNotification = {
  id: string
  category: AdminNotificationCategory
  title: string
  description: string
  href?: string
  createdAt?: string
  read: boolean
  icon: string
}

type StoredReadMap = Record<string, boolean>

const READ_STORAGE_KEY = 'admin.notifications.read'
const MAX_ITEMS = 40

function iconFor(category: AdminNotificationCategory) {
  const map: Record<AdminNotificationCategory, string> = {
    orders: 'bi-receipt',
    inventory: 'bi-boxes',
    customers: 'bi-people',
    documents: 'bi-file-earmark-text',
    ai: 'bi-stars',
    system: 'bi-gear',
    team: 'bi-person-gear',
  }
  return map[category]
}

function loadReadMap(): StoredReadMap {
  if (!import.meta.client) return {}
  try {
    const raw = localStorage.getItem(READ_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as StoredReadMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveReadMap(map: StoredReadMap) {
  if (!import.meta.client) return
  localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(map))
}

function formatRelative(iso?: string) {
  if (!iso) return 'Just now'
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function useNotifications() {
  const auth = useAuthStore()
  const http = useApiClient()
  const toast = useToast()

  const items = useState<AdminNotification[]>('admin-notifications', () => [])
  const loading = useState('admin-notifications-loading', () => false)
  const error = useState<string | null>('admin-notifications-error', () => null)
  const connection = useState<'connected' | 'reconnecting' | 'offline'>('admin-notifications-connection', () => 'connected')
  const knownIds = useState<string[]>('admin-notifications-known', () => [])
  const bootstrapped = useState('admin-notifications-bootstrapped', () => false)

  let pollTimer: ReturnType<typeof setInterval> | undefined
  let backoffMs = 30_000

  const unreadCount = computed(() => items.value.filter(item => !item.read).length)

  const grouped = computed(() => {
    const today: AdminNotification[] = []
    const yesterday: AdminNotification[] = []
    const earlier: AdminNotification[] = []
    const now = new Date()
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const startYesterday = startToday - 86_400_000
    for (const item of items.value) {
      if (!item.createdAt) {
        earlier.push(item)
        continue
      }
      const created = new Date(item.createdAt).getTime()
      if (created >= startToday) today.push(item)
      else if (created >= startYesterday) yesterday.push(item)
      else earlier.push(item)
    }
    return { today, yesterday, earlier }
  })

  function applyReadState(list: AdminNotification[]) {
    const map = loadReadMap()
    return list.map(item => ({ ...item, read: map[item.id] ?? item.read }))
  }

  function persistRead(id: string, read = true) {
    const map = loadReadMap()
    map[id] = read
    saveReadMap(map)
  }

  function upsertNotifications(next: AdminNotification[], announce = false) {
    const merged = new Map(items.value.map(item => [item.id, item]))
    for (const item of next) {
      const existing = merged.get(item.id)
      if (existing) merged.set(item.id, { ...existing, ...item, read: existing.read && item.read ? true : existing.read || item.read })
      else merged.set(item.id, item)
    }
    items.value = applyReadState([...merged.values()]
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, MAX_ITEMS))

    if (announce) {
      for (const item of next) {
        if (!knownIds.value.includes(item.id) && !item.read) {
          toast.info({
            title: item.title,
            description: item.description,
            dedupeKey: `notification:${item.id}`,
            action: item.href ? {
              label: 'Open',
              onClick: () => { void navigateTo(item.href!) },
            } : undefined,
          })
        }
      }
    }
    knownIds.value = [...new Set([...knownIds.value, ...next.map(item => item.id)])].slice(0, 200)
  }

  function fromOrder(order: Order): AdminNotification {
    const customer = order.client?.companyName || order.client?.name || 'New customer'
    const orderNumber = order.orderNumber || order.id.slice(0, 8)
    return {
      id: `order:${order.id}`,
      category: 'orders',
      title: `${eventLabel('order.create')} · ${orderNumber}`,
      description: customer,
      href: `/orders/${order.id}`,
      createdAt: order.createdAt,
      read: false,
      icon: iconFor('orders'),
    }
  }

  async function refresh(options?: { silent?: boolean; announce?: boolean }) {
    if (!auth.isAuthenticated) return
    if (!auth.hasPermission('orders.read') && !auth.hasPermission('settings.manage')) {
      items.value = []
      connection.value = 'connected'
      return
    }
    if (!options?.silent) loading.value = true
    error.value = null
    try {
      const actor = auth.user?.id
      const response = await http.get<{orders:Order[];alerts:{key:string;createdAt:string;description:string}[]}>('/operations/notifications')
      if (!actor || actor !== auth.user?.id) return
      const next = response.orders.map(fromOrder)
      for (const alert of response.alerts) {
        next.push({id:'system:'+alert.key+':'+alert.createdAt, category:'system', title:'System alert',
          createdAt:alert.createdAt, description:alert.description, read:false, icon:'bi-exclamation-triangle'})
      }
      const active = new Set(next.map(item=>item.id))
      items.value = items.value.filter(item=>item.category !== 'system' || active.has(item.id))
      const announce = Boolean(options?.announce && bootstrapped.value)
      if (!bootstrapped.value) {
        knownIds.value = next.map(item => item.id)
        bootstrapped.value = true
        upsertNotifications(applyReadState(next.map(item => ({ ...item, read: item.category !== 'system' }))), false)
      } else {
        upsertNotifications(next, announce)
      }
      connection.value = 'connected'
      backoffMs = 30_000
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Unable to load notifications'
      connection.value = navigator.onLine === false ? 'offline' : 'reconnecting'
      backoffMs = Math.min(backoffMs * 1.5, 120_000)
    } finally {
      loading.value = false
    }
  }

  function markAsRead(id: string) {
    items.value = items.value.map(item => item.id === id ? { ...item, read: true } : item)
    persistRead(id, true)
  }

  function markAllAsRead() {
    items.value = items.value.map(item => ({ ...item, read: true }))
    const map = loadReadMap()
    for (const item of items.value) map[item.id] = true
    saveReadMap(map)
  }

  let onVisibility: (() => void) | undefined
  let onOnline: (() => void) | undefined
  let onOffline: (() => void) | undefined

  function startPolling() {
    if (!import.meta.client || pollTimer) return
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      connection.value = connection.value === 'offline' ? 'offline' : (error.value ? 'reconnecting' : 'connected')
      void refresh({ silent: true, announce: true })
    }
    pollTimer = setInterval(tick, 30_000)
    onVisibility = tick
    onOnline = () => {
      connection.value = 'reconnecting'
      void refresh({ silent: true, announce: true })
    }
    onOffline = () => { connection.value = 'offline' }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = undefined
    if (!import.meta.client) return
    if (onVisibility) document.removeEventListener('visibilitychange', onVisibility)
    if (onOnline) window.removeEventListener('online', onOnline)
    if (onOffline) window.removeEventListener('offline', onOffline)
    onVisibility = undefined
    onOnline = undefined
    onOffline = undefined
  }

  function resetForLogout() {
    stopPolling()
    items.value = []
    knownIds.value = []
    bootstrapped.value = false
    error.value = null
    connection.value = 'connected'
  }

  return {
    items,
    loading,
    error,
    connection,
    unreadCount,
    grouped,
    formatRelative,
    refresh,
    markAsRead,
    markAllAsRead,
    startPolling,
    stopPolling,
    resetForLogout,
  }
}
