<script setup lang="ts">
import DashboardAssistant from '~/components/dashboard/DashboardAssistant.vue'
import DashboardMetricCard from '~/components/dashboard/DashboardMetricCard.vue'
import DashboardAttentionPanel from '~/components/dashboard/DashboardAttentionPanel.vue'
import DashboardInventoryOverview from '~/components/dashboard/DashboardInventoryOverview.vue'
import DashboardRecentOrders from '~/components/dashboard/DashboardRecentOrders.vue'
import DashboardActivityFeed from '~/components/dashboard/DashboardActivityFeed.vue'
import DashboardQuickActions from '~/components/dashboard/DashboardQuickActions.vue'
import { useDashboardData } from '~/composables/useDashboardData'

const auth = useAuthStore()
const { stale, lastSuccess, metrics, metricLoading, metricFailed, inventory, inventoryState, recentOrders, ordersState, activity, activityState, refresh, reloadInventory, reloadOrders, reloadActivity, refreshing } = useDashboardData()
let dashboardRefreshTimer: ReturnType<typeof setInterval> | undefined
function refreshVisibleDashboard() {
  if (document.visibilityState === 'visible' && auth.isAuthenticated && !refreshing.value) void refresh()
}
function onDashboardVisibilityChange() {
  if (document.visibilityState === 'visible') refreshVisibleDashboard()
}
onMounted(() => {
  dashboardRefreshTimer = setInterval(refreshVisibleDashboard, 5000)
  document.addEventListener('visibilitychange', onDashboardVisibilityChange)
})
onBeforeUnmount(() => {
  if (dashboardRefreshTimer) clearInterval(dashboardRefreshTimer)
  document.removeEventListener('visibilitychange', onDashboardVisibilityChange)
})

const dashboardNow = useState('dashboard-render-time', () => Date.now())
const dashboardDate = new Date(dashboardNow.value)
const displayDate = ref(dashboardDate)
const dateLabel = ref(new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(dashboardDate))
const newOrdersFrom = new Date(dashboardNow.value - 24 * 60 * 60 * 1000).toISOString()

const localHour = ref<number | null>(null)
let greetingTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  const updateHour = () => {
    const now = new Date()
    localHour.value = now.getHours()
    displayDate.value = now
    dateLabel.value = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(now)
  }
  updateHour()
  greetingTimer = setInterval(updateHour, 60_000)
})
onBeforeUnmount(() => { if (greetingTimer) clearInterval(greetingTimer) })
const greeting = computed(() => {
  const hour = localHour.value
  const salutation = hour === null ? 'Hello' : hour < 5 || hour >= 22 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const name = auth.user?.firstName?.trim()
  return name ? `${salutation}, ${name}` : salutation
})

const http = useApiClient()
const trends = ref<Record<string,number[]>>({})
let timer: ReturnType<typeof setInterval>
async function loadTrends() {
  if (document.hidden) return
  try { trends.value = await http.get<Record<string,number[]>>('/operations/trends') }
  catch { trends.value = {} }
}
const panels = ref(['Latest orders','Needs attention','Inventory health','Recent activity'])
onMounted(() => {
  void loadTrends()
  timer = setInterval(loadTrends,300000)
})
onUnmounted(()=>clearInterval(timer))

const cards = computed(() => [
  { key: 'newOrders' as const, label: 'New orders', note: 'Created in the last 24 hours', icon: 'bi-inbox', to: { path: '/orders', query: { dateFrom: newOrdersFrom } }, permission: 'orders.read' },
  { key: 'draftOrders' as const, label: 'Draft orders', note: 'Awaiting confirmation', icon: 'bi-file-earmark-text', to: '/orders?status=DRAFT', permission: 'orders.read' },
  { key: 'confirmedOrders' as const, label: 'Confirmed orders', note: 'Awaiting completion', icon: 'bi-check2-circle', to: '/orders?status=CONFIRMED', permission: 'orders.read' },
  { key: 'products' as const, label: 'Products', note: 'In your catalog', icon: 'bi-box-seam', to: '/products', permission: 'products.read' },
])
</script>

<template>
  <div class="store-dashboard">
    <header class="dashboard-header">
      <div>
        <h1 class="visually-hidden">Store overview</h1>
        <p class="dashboard-summary">{{ greeting }}</p>
        <time class="dashboard-date" :datetime="displayDate.toISOString()">{{ dateLabel }}</time>
      </div>
      <NuxtLink v-if="auth.hasPermission('orders.create')" to="/orders/new" class="btn dashboard-new-order">
        <i class="bi bi-plus-lg" aria-hidden="true" /> New order
      </NuxtLink>
    </header>
    <p v-if="stale && lastSuccess" role="status" class="small text-muted">Some data may be outdated. Last full update at {{ lastSuccess }}.</p>

    <DashboardAssistant v-if="auth.user?.permissions.includes('ai.use')" />

    <section class="dashboard-metrics" aria-label="Key store metrics">
      <DashboardMetricCard
        v-for="card in cards.filter(item => auth.hasPermission(item.permission))"
        :key="card.key"
        :trend="trends[card.key]"
        :label="card.label"
        :value="metrics[card.key]"
        :note="card.note"
        :icon="card.icon"
        :to="card.to"
        :loading="metricLoading[card.key]"
        :failed="metricFailed[card.key]"
      />
    </section>

    <DashboardQuickActions v-model="panels" />

    <div class="dashboard-layout">
      <template v-for="panel in panels" :key="panel">
      <DashboardRecentOrders
        v-if="panel==='Latest orders' && (auth.hasPermission('orders.read'))"
        class="dashboard-span-8"
        :orders="recentOrders"
        :state="ordersState"
        @retry="reloadOrders"
      />
      <DashboardAttentionPanel
        v-if="panel==='Needs attention' && (auth.hasPermission('orders.read') || auth.hasPermission('inventory.read'))"
        class="dashboard-span-4"
        :draft-count="metrics.draftOrders"
        :confirmed-count="metrics.confirmedOrders"
        :out-of-stock="inventory.outOfStock"
        :low-stock="inventory.lowStock"
        :inventory-state="inventoryState"
        :metric-loading="metricLoading.draftOrders || metricLoading.confirmedOrders"
        :metric-failed="metricFailed.draftOrders || metricFailed.confirmedOrders"
        @retry-inventory="reloadInventory"
        @retry-orders="reloadOrders"
      />
      <DashboardInventoryOverview
        v-if="panel==='Inventory health' && (auth.hasPermission('inventory.read'))"
        class="dashboard-span-5"
        :inventory="inventory"
        :state="inventoryState"
        @retry="reloadInventory"
      />
      <DashboardActivityFeed
        v-if="panel==='Recent activity' && (auth.hasPermission('audit.read'))"
        class="dashboard-span-4"
        :events="activity"
        :state="activityState"
        @retry="reloadActivity"
      />
      </template>
    </div>
  </div>
</template>
