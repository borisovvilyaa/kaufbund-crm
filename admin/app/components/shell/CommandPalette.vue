<script setup lang="ts">
const open = defineModel<boolean>({ default: false })

const auth = useAuthStore()
const api = useApi()
const query = ref('')
const activeIndex = ref(0)
const loading = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)
const ready = ref(false)
let searchSequence = 0
let debounceTimer: ReturnType<typeof setTimeout> | undefined

onNuxtReady(() => { ready.value = true })

type CommandItem = {
  id: string
  group: string
  label: string
  hint?: string | null
  icon: string
  run: () => unknown
}

const { recent, stars, path } = useRecordLinks()
const saved = ref<CommandItem[]>([])
const cachedLabels = new Map<string,string>()
watch(open, async (visible, _, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  if (!visible) { saved.value = []; return }
  const commands: CommandItem[] = []
  for (const url of stars.value) {
    if (cancelled || !open.value) return
    const [,resource,id] = url.split('/')
    if (!id || !auth.hasPermission(resource+'.read')) continue
    try {
      const known = recent.value.find(r => path(r)===url)
      const label = known?.label || cachedLabels.get(url) || (resource==='orders' ? (await api.orders.get(id)).orderNumber :
        resource==='products' ? (await api.products.get(id)).name :
        await api.clients.get(id).then(c=>c.companyName||c.name))
      if (cancelled) return
      if (label) cachedLabels.set(url,label)
      commands.push({id:url,group:'Favorites',label:label || 'Order',icon:'bi-star',run:()=>navigateTo(url)})
      if (open.value) saved.value = [...commands]
    } catch { /* Deleted or inaccessible */ }
  }
})
const records = computed(() => [...saved.value.filter(c=>stars.value.includes(c.id)), ...recent.value
  .filter(r=>auth.hasPermission(r.resource+'.read') && !stars.value.includes(path(r))).slice(0,5)
  .map(r=>({id:path(r),label:r.label,icon:'bi-clock-history',group:'Recently opened',run:()=>navigateTo(path(r))}))])

const navigation = computed<CommandItem[]>(() => {
  const items: CommandItem[] = [
    { id: 'nav-overview', group: 'Navigation', label: 'Overview', icon: 'bi-speedometer2', run: () => navigateTo('/') },
  ]
  if (auth.hasPermission('orders.read')) items.push({ id: 'nav-orders', group: 'Navigation', label: 'Orders', icon: 'bi-receipt', run: () => navigateTo('/orders') })
  if (auth.hasPermission('clients.read')) items.push({ id: 'nav-clients', group: 'Navigation', label: 'Customers', icon: 'bi-people', run: () => navigateTo('/clients') })
  if (auth.hasPermission('products.read')) items.push({ id: 'nav-products', group: 'Navigation', label: 'Products', icon: 'bi-box-seam', run: () => navigateTo('/products') })
  if (auth.hasPermission('inventory.read')) items.push({ id: 'nav-inventory', group: 'Navigation', label: 'Inventory', icon: 'bi-boxes', run: () => navigateTo('/inventory') })
  if (auth.user?.permissions.includes('ai.use')) items.push({ id: 'nav-ai', group: 'Navigation', label: 'Kaufbund AI', icon: 'bi-stars', run: () => navigateTo('/ai') })
  for (const [section,label,permission,icon] of [
    ['analytics','Analytics','orders.read','bi-bar-chart'],
    ['categories','Categories','products.read','bi-folder'],
    ['brands','Brands','products.read','bi-tags'],
    ['users','Users','users.read','bi-person-gear'],
    ['permissions','Roles & access','permissions.manage','bi-shield-lock'],
    ['audit','Activity log','audit.read','bi-clock-history'],
  ] as const) {
    if (auth.hasPermission(permission)) items.push({id:'nav-'+section,group:'Navigation',label,icon,run:()=>navigateTo('/'+section)})
  }
  if (auth.hasPermission('settings.manage')) items.push({ id: 'nav-settings', group: 'Navigation', label: 'Settings', icon: 'bi-gear', run: () => navigateTo('/settings') })
  return items
})

const actions = computed<CommandItem[]>(() => {
  const items: CommandItem[] = []
  if (auth.hasPermission('orders.create')) {
    items.push({ id: 'action-new-order', group: 'Actions', label: 'Create a new order', icon: 'bi-plus-lg', run: () => navigateTo('/orders/new') })
  }
  if (auth.hasPermission('products.create')) items.push({id:'action-product', group:'Actions',label:'Add product',icon:'bi-plus-lg',run:()=>navigateTo('/products/new')})
  if (auth.hasPermission('orders.read')) items.push({id:'action-drafts',group:'Actions',label:'Review draft orders',icon:'bi-receipt',run:()=>navigateTo('/orders?status=DRAFT')})
  if (auth.hasPermission('clients.create')) {
    items.push({ id: 'action-new-client', group: 'Actions', label: 'Create a customer', icon: 'bi-person-plus', run: () => navigateTo('/clients?create=1') })
  }
  return items
})

const asyncResults = ref<CommandItem[]>([])

const filteredStatic = computed(() => {
  const q = query.value.trim().toLowerCase()
  const source = [...actions.value, ...navigation.value]
  if (!q) return [...records.value, ...source]
  return source.filter(item => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q))
})

const results = computed(() => {
  const merged = [...asyncResults.value, ...filteredStatic.value]
  const seen = new Set<string>()
  return merged.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
})

const groups = computed(() => {
  const map = new Map<string, CommandItem[]>()
  for (const item of results.value) {
    const list = map.get(item.group) || []
    list.push(item)
    map.set(item.group, list)
  }
  return [...map.entries()]
})

async function searchEntities(term: string) {
  const sequence = ++searchSequence
  if (!term) {
    asyncResults.value = []
    loading.value = false
    return
  }
  loading.value = true
  try {
    const tasks: Promise<CommandItem[]>[] = []
    if (auth.hasPermission('orders.read')) {
      tasks.push(api.orders.list({ page: 1, limit: 5, search: term }).then(res => res.data.map(order => ({
        id: `order-${order.id}`,
        group: 'Orders',
        label: order.orderNumber || order.id.slice(0, 8),
        hint: order.client?.companyName || order.client?.name,
        icon: 'bi-receipt',
        run: () => navigateTo(`/orders/${order.id}`),
      }))))
    }
    if (auth.hasPermission('clients.read')) {
      tasks.push(api.clients.list({ page: 1, limit: 5, search: term }).then(res => res.data.map(client => ({
        id: `client-${client.id}`,
        group: 'Customers',
        label: client.companyName || client.name,
        hint: client.email,
        icon: 'bi-people',
        run: () => navigateTo(`/clients/${client.id}`),
      }))))
    }
    if (auth.hasPermission('products.read')) {
      tasks.push(api.products.list({ page: 1, limit: 5, search: term }).then(res => res.data.map(product => ({
        id: `product-${product.id}`,
        group: 'Products',
        label: product.name,
        hint: product.sku,
        icon: 'bi-box-seam',
        run: () => navigateTo(`/products/${product.id}`),
      }))))
    }
    const chunks = await Promise.all(tasks.map(task => task.catch(() => [])))
    if (sequence !== searchSequence) return
    asyncResults.value = chunks.flat()
  } catch {
    if (sequence === searchSequence) asyncResults.value = []
  } finally {
    if (sequence === searchSequence) loading.value = false
  }
}

watch(query, (value) => {
  activeIndex.value = 0
  searchSequence++
  asyncResults.value = []
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => void searchEntities(value.trim()), 280)
})

watch(open, async (isOpen) => {
  if (!isOpen) {
    searchSequence++
    loading.value=false
    query.value = ''
    asyncResults.value = []
    activeIndex.value = 0
    return
  }
  await nextTick()
  inputEl.value?.focus()
})

async function activate(item: CommandItem) {
  open.value = false
  await item.run()
}

watch(activeIndex, () => {
  void nextTick(() => document.querySelector('.command-palette-item.active')?.scrollIntoView({block:'nearest'}))
})
function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key==='Tab') {
    const controls = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('input,button'))
    if (event.shiftKey && document.activeElement===controls[0]) {
      event.preventDefault()
      controls.at(-1)?.focus()
    } else if (!event.shiftKey && document.activeElement===controls.at(-1)) {
      event.preventDefault()
      controls[0]?.focus()
    }
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    open.value = false
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = Math.min(activeIndex.value + 1, Math.max(results.value.length - 1, 0))
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = Math.max(activeIndex.value - 1, 0)
  }
  if (event.key === 'Enter' && event.target === inputEl.value) {
    event.preventDefault()
    const item = results.value[activeIndex.value]
    if (item) void activate(item)
  }
}

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})
</script>

<template>
  <Teleport v-if="ready" to="body">
    <Transition name="fade-slide">
      <div v-if="open" class="command-palette-backdrop" @click.self="open = false">
        <section class="command-palette admin-popover" role="dialog" aria-modal="true" aria-label="Command palette" @keydown="onKeydown">
          <label class="command-palette-search">
            <i class="bi bi-search" />
            <input ref="inputEl" v-model="query" type="search" placeholder="Search orders, customers, products…" aria-label="Search commands">
            <kbd>esc</kbd>
          </label>
          <div class="command-palette-meta">
            <span v-if="loading">Searching…</span>
            <span v-else>Search commands and records</span>
          </div>
          <div class="command-palette-list">
            <template v-if="results.length">
              <div v-for="[group, items] in groups" :key="group" class="command-palette-group">
                <p class="command-palette-group-title">{{ group }}</p>
                <button
                  v-for="item in items"
                  :key="item.id"
                  type="button"
                  class="command-palette-item"
                  :class="{ active: results[activeIndex]?.id === item.id }"
                  @focus="activeIndex = results.findIndex(entry => entry.id === item.id)"
                  @mouseenter="activeIndex = results.findIndex(entry => entry.id === item.id)"
                  @click="activate(item)"
                >
                  <i class="bi" :class="item.icon" />
                  <span>
                    <strong >{{ item.label }}</strong>
                    <small v-if="item.hint">{{ item.hint }}</small>
                  </span>
                </button>
              </div>
            </template>
            <AdminContentSkeleton v-else-if="loading" label="Searching commands" :rows="3" /><p v-else class="text-secondary small p-3 mb-0">No matching commands</p>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
