<script setup lang="ts">
const auth = useAuthStore()
const route = useRoute()
const notifications = useNotifications()

const alertsOpen = ref(false)
const accountMenuOpen = ref(false)
const assistantOpen = ref(false)
const assistantAllowed = computed(() => auth.user?.permissions.includes('ai.use') && route.path !== '/ai')
watch(() => route.fullPath, () => { assistantOpen.value = false })
const commandOpen = ref(false)
const pinnedSidebar = ref(false)
const mobileSidebarOpen = ref(false)
const isMobileViewport = ref(false)
const menuToggle = ref<HTMLButtonElement>()
const menuClose = ref<HTMLButtonElement>()
watch(mobileSidebarOpen, async open => {
  await nextTick()
  if (open) menuClose.value?.focus({ preventScroll: true })
  else if (isMobileViewport.value) menuToggle.value?.focus({ preventScroll: true })
})
const layerRef = ref<HTMLElement | null>(null)

const primaryNav = computed(() => [
  { to: '/', label: 'Overview', icon: 'bi-grid' },
  { to: '/clients', label: 'Customers', icon: 'bi-people' },
  { to: '/orders', label: 'Orders', icon: 'bi-receipt' },
  ...(auth.hasPermission('orders.read') ? [{ to: '/analytics', label: 'Analytics', icon: 'bi-bar-chart' }] : []),
  { to: '/audit', label: 'Activity log', icon: 'bi-clock-history' },
])

const mobileNav = computed(() => [
  primaryNav.value[0]!,
  ...primaryNav.value.slice(1,3).filter(item => auth.hasPermission(item.to.slice(1) + '.read')),
  ...sideNav[0]!.items.filter(item => ['/products','/inventory'].includes(item.to) && auth.hasPermission(item.permission)),
])
const sideNav = [
  { section: 'Catalog', items: [
    { to: '/products', permission: 'products.read', label: 'Products', icon: 'bi-box-seam' },
    { to: '/categories', permission: 'products.read', label: 'Categories', icon: 'bi-folder' },
    { to: '/brands', permission: 'products.read', label: 'Brands', icon: 'bi-tags' },
    { to: '/inventory', permission: 'inventory.read', label: 'Inventory', icon: 'bi-boxes' },
  ] },
  { section: 'Intelligence', items: [
    { to: '/ai', permission: 'ai.use', label: 'Kaufbund AI', icon: 'bi-stars' },
    { to: '/ai/admin', permission: 'ai.manage', label: 'AI Administration', icon: 'bi-sliders' },
  ] },
  { section: 'Administration', items: [
    { to: '/users', permission: 'users.read', label: 'Users', icon: 'bi-person-gear' },
    { to: '/permissions', permission: 'permissions.manage', label: 'Roles & access', icon: 'bi-shield-lock' },
    { to: '/settings', permission: 'settings.manage', label: 'Settings', icon: 'bi-gear' },
  ] },
]

const visibleSideNav = computed(() => sideNav.map(group => ({
  ...group,
  items: group.items.filter((item) => {
    if (item.to === '/ai') return auth.user?.permissions.includes('ai.use') ?? false
    if (item.to === '/ai/admin') {
      return !!auth.user?.permissions.includes('ai.manage') && ['OWNER', 'CTO'].includes(auth.user.role)
    }
    return auth.hasPermission(item.permission)
  }),
})).filter(group => group.items.length))

function isPrimaryActive(to: string) {
  if (to === '/') return route.path === '/' && !route.hash
  return route.path === to || route.path.startsWith(`${to}/`)
}

function toggleSidebarPin() {
  pinnedSidebar.value = !pinnedSidebar.value
  if (import.meta.client) localStorage.setItem('admin.sidebar.pinned', pinnedSidebar.value ? '1' : '0')
}

function closeTransientLayers() {
  alertsOpen.value = false
  accountMenuOpen.value = false
}

function openCommand() {
  commandOpen.value = true
  closeTransientLayers()
}

function onGlobalClick(event: MouseEvent) {
  if (!layerRef.value) return
  if (!layerRef.value.contains(event.target as Node)) closeTransientLayers()
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j' && assistantAllowed.value) {
    event.preventDefault()
    if (!event.repeat && (assistantOpen.value || !document.querySelector('[role="dialog"]'))) assistantOpen.value = !assistantOpen.value
    return
  }
  const save = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's'
  if (save || event.key === 'Escape') {
    const dialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(el => el.getClientRects().length).at(-1)
    if (!dialog && (commandOpen.value || mobileSidebarOpen.value || accountMenuOpen.value || alertsOpen.value)) {
      if (save) return
    } else {
      const selector = save ? '[data-form-save]' : '[data-form-cancel]'
      const root = dialog || (event.target instanceof Element && event.target.closest('form')?.querySelector(selector)
        ? event.target.closest('form') : document)
      const actions = Array.from(root!.querySelectorAll<HTMLElement>(selector)).filter(el => el.getClientRects().length)
      if (actions.length === 1 && (save || !dialog)) {
        event.preventDefault()
        if (!event.repeat && !actions[0]?.matches(':disabled,[aria-disabled=true]')) actions[0]?.click()
        return
      }
    }
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
    if (document.querySelector('[role="dialog"]')) return
    event.preventDefault()
    openCommand()
    return
  }
  if (event.key === 'Escape') {
    commandOpen.value = false
    mobileSidebarOpen.value = false
    closeTransientLayers()
  }
}

function updateViewportMode() {
  isMobileViewport.value = window.matchMedia('(max-width: 760px)').matches
  if (!isMobileViewport.value) mobileSidebarOpen.value = false
}

watch(alertsOpen, (open) => { if (open) accountMenuOpen.value = false })
watch(accountMenuOpen, (open) => { if (open) alertsOpen.value = false })

watch(() => route.fullPath, () => {
  closeTransientLayers()
  mobileSidebarOpen.value = false
  commandOpen.value = false
})

watch(() => auth.isAuthenticated, (authenticated) => {
  if (authenticated) {
    if (import.meta.client) {
      onNuxtReady(() => {
        void notifications.refresh()
        notifications.startPolling()
      })
    }
  } else {
    notifications.resetForLogout()
  }
}, { immediate: true })

onMounted(() => {
  if (!import.meta.client) return
  pinnedSidebar.value = localStorage.getItem('admin.sidebar.pinned') === '1'
  updateViewportMode()
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.documentElement.classList.remove('sidebar-initializing', 'sidebar-preexpanded')
  }))
  window.addEventListener('resize', updateViewportMode)
  document.addEventListener('click', onGlobalClick)
  document.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  document.removeEventListener('click', onGlobalClick)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', updateViewportMode)
  notifications.stopPolling()
})
</script>

<template>
  <div class="admin-shell" :class="{ 'sidebar-expanded': pinnedSidebar && !isMobileViewport, 'mobile-sidebar-open': mobileSidebarOpen }">
    <NuxtLoadingIndicator color="#161616" :height="2" :throttle="180" :duration="450" />

    <aside id="admin-sidebar" class="admin-sidebar" aria-label="Admin navigation" :inert="isMobileViewport && !mobileSidebarOpen">
      <button ref="menuClose" class="mobile-menu-close" type="button" aria-label="Close navigation" @click="mobileSidebarOpen = false">
        <i class="bi bi-x-lg" aria-hidden="true" />
      </button>
      <KaufbundBrand class="brand" />
      <nav class="admin-rail-nav" :aria-busy="!auth.sessionChecked">
        <template v-if="auth.sessionChecked">
          <div v-if="mobileSidebarOpen" class="admin-nav-group" role="group" aria-label="Primary navigation">
            <NuxtLink v-for="item in primaryNav" :key="item.to" :to="item.to" @click="mobileSidebarOpen = false">
              <i :class="['bi', item.icon]" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </NuxtLink>
            <div v-if="visibleSideNav.length" class="admin-nav-divider" aria-hidden="true" />
          </div>
          <div v-for="(group, index) in visibleSideNav" :key="group.section" class="admin-nav-group" role="group" :aria-label="group.section">
            <div v-if="index > 0" class="admin-nav-divider" aria-hidden="true" />
            <NuxtLink v-for="item in group.items" :key="item.to" :to="item.to" :aria-label="item.label" :title="item.label" @click="mobileSidebarOpen = false">
              <i :class="['bi', item.icon]" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </NuxtLink>
          </div>
        </template>
        <div v-else class="admin-nav-skeleton" role="status" aria-label="Loading menu">
          <div v-for="(group, index) in (auth.user ? visibleSideNav : sideNav)" :key="group.section" class="admin-nav-skeleton-group">
            <div v-if="index > 0" class="admin-nav-divider" aria-hidden="true" />
            <div v-for="item in group.items" :key="item.to" class="admin-nav-skeleton-row">
              <span class="skeleton-shape admin-nav-skeleton-icon" />
              <span class="skeleton-shape admin-nav-skeleton-label" />
            </div>
          </div>
        </div>
      </nav>
    </aside>
    <Transition name="nav-scrim">
      <button v-if="mobileSidebarOpen" class="mobile-sidebar-backdrop" type="button" tabindex="-1" aria-hidden="true" @click="mobileSidebarOpen = false" />
    </Transition>

    <div class="admin-main" :inert="mobileSidebarOpen">
      <header class="admin-topbar">
        <button ref="menuToggle" type="button" class="btn btn-sm btn-outline-secondary mobile-navigation-toggle" :aria-expanded="mobileSidebarOpen" aria-controls="admin-sidebar" :aria-label="mobileSidebarOpen ? 'Close navigation' : 'Open navigation'" @click="mobileSidebarOpen = !mobileSidebarOpen">
          <i class="bi" :class="mobileSidebarOpen ? 'bi-x-lg' : 'bi-list'" />
        </button>
        <NuxtLink to="/" class="mobile-home" aria-label="Kaufbund home"><img src="/kaufbund-wordmark-charcoal.svg" alt="" width="95" height="16" /></NuxtLink>
        <nav class="topbar-navigation" aria-label="Primary navigation">
          <NuxtLink v-for="item in primaryNav" :key="item.to" :to="item.to" :class="{ active: isPrimaryActive(item.to) }">{{ item.label }}</NuxtLink>
        </nav>
        <div ref="layerRef" class="topbar-actions">
          <button v-if="assistantAllowed" type="button" class="btn btn-sm btn-outline-secondary" title="Kaufbund AI (Cmd/Ctrl + J)" aria-label="Open Kaufbund AI" @click="assistantOpen=true"><i class="bi bi-stars" /></button>
          <button type="button" class="btn btn-sm btn-outline-secondary" title="Command palette (Cmd/Ctrl + K)" @click="openCommand">
            <i class="bi bi-search" />
          </button>
          <button type="button" class="btn btn-sm btn-outline-secondary" :aria-expanded="pinnedSidebar" aria-controls="admin-sidebar" :title="pinnedSidebar ? 'Unpin sidebar' : 'Pin sidebar'" @click="toggleSidebarPin">
            <i class="bi" :class="pinnedSidebar ? 'bi-layout-sidebar-inset-reverse' : 'bi-layout-sidebar-inset'" />
          </button>
          <ShellNotificationCenter v-model="alertsOpen" />
          <ShellAccountMenu v-model="accountMenuOpen" />
        </div>
      </header>
      <main class="admin-content">
        <div class="workspace-page"><slot /></div>
      </main>
      <nav class="mobile-dock" aria-label="Mobile shortcuts">
        <NuxtLink v-for="item in mobileNav" :key="item.to" :to="item.to" :class="{ active: isPrimaryActive(item.to) }">
          <i class="bi" :class="item.icon" aria-hidden="true" />{{ item.label }}
        </NuxtLink>
      </nav>
    </div>

    <LazyAssistantPanel v-if="assistantAllowed && assistantOpen" v-model="assistantOpen" />
    <ShellCommandPalette v-model="commandOpen" />
  </div>
</template>
