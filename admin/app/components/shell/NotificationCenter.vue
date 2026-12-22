<script setup lang="ts">
const open = defineModel<boolean>({ default: false })

const {
  grouped,
  unreadCount,
  loading,
  error,
  connection,
  formatRelative,
  markAsRead,
  markAllAsRead,
  refresh,
} = useNotifications()

const tab = ref<'all' | 'unread'>('all')
const panel = ref<HTMLElement | null>(null)
let previousFocus: HTMLElement | null = null

const filteredGroups = computed(() => {
  if (tab.value === 'all') return grouped.value
  const filter = <T extends { read: boolean }>(list: T[]) => list.filter(item => !item.read)
  return {
    today: filter(grouped.value.today),
    yesterday: filter(grouped.value.yesterday),
    earlier: filter(grouped.value.earlier),
  }
})

const isEmpty = computed(() =>
  !filteredGroups.value.today.length
  && !filteredGroups.value.yesterday.length
  && !filteredGroups.value.earlier.length,
)

watch(open, async (isOpen) => {
  if (!import.meta.client) return
  if (isOpen) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    panel.value?.querySelector<HTMLElement>('button, a')?.focus()
    void refresh({ silent: true })
  } else {
    previousFocus?.focus()
    previousFocus = null
  }
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    open.value = false
  }
}

function onItemClick(id: string) {
  markAsRead(id)
  open.value = false
}
</script>

<template>
  <div class="admin-alerts">
    <button
      type="button"
      class="admin-alerts-trigger"
      :aria-expanded="open"
      aria-haspopup="dialog"
      aria-label="Notifications"
      title="Notifications"
      @click="open = !open"
    >
      <i class="bi bi-bell" aria-hidden="true" />
      <span v-if="unreadCount" class="admin-alerts-count">{{ unreadCount }}</span>
    </button>

    <Transition name="fade-slide">
      <div
        v-if="open"
        ref="panel"
        class="admin-alerts-popover admin-popover"
        role="dialog"
        aria-label="Notification center"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <div class="admin-alerts-heading">
          <div>
            <strong>Notifications</strong>
            <small class="admin-alerts-connection" :data-state="connection">{{ connection }}</small>
          </div>
          <button type="button" class="btn btn-sm btn-link text-decoration-none" :disabled="!unreadCount" @click="markAllAsRead">
            Mark all read
          </button>
        </div>

        <div class="admin-alerts-tabs">
          <button type="button" class="btn btn-sm" :class="tab === 'all' ? 'btn-dark' : 'btn-outline-secondary'" @click="tab = 'all'">All</button>
          <button type="button" class="btn btn-sm" :class="tab === 'unread' ? 'btn-dark' : 'btn-outline-secondary'" @click="tab = 'unread'">
            Unread ({{ unreadCount }})
          </button>
        </div>

        <div v-if="loading && !grouped.today.length && !grouped.yesterday.length && !grouped.earlier.length" class="admin-alerts-loading">
          <span v-for="n in 4" :key="n" class="skeleton-shape admin-alerts-skeleton" />
        </div>

        <div v-else-if="error" class="admin-alerts-empty">
          <i class="bi bi-wifi-off" />
          <strong>Unable to load notifications</strong>
          <span>{{ error }}</span>
          <button type="button" class="btn btn-sm btn-outline-secondary mt-2" @click="refresh()">Retry</button>
        </div>

        <div v-else-if="isEmpty" class="admin-alerts-empty is-polished">
          <i class="bi bi-check2-circle admin-alerts-empty-icon" />
          <strong>You're all caught up</strong>
          <span>New activity and important updates will appear here.</span>
        </div>

        <div v-else class="admin-alerts-list">
          <section v-for="(group, name) in filteredGroups" :key="name">
            <p v-if="group.length" class="admin-alert-group-title">{{ name }}</p>
            <NuxtLink
              v-for="item in group"
              :key="item.id"
              :to="item.href || '/'"
              class="admin-alert-item"
              :class="{ 'is-unread': !item.read }"
              @click="onItemClick(item.id)"
            >
              <span class="admin-alert-icon"><i class="bi" :class="item.icon" /></span>
              <span class="admin-alert-copy">
                <strong>{{ item.title }}</strong>
                <small>{{ item.description }} · {{ formatRelative(item.createdAt) }}</small>
              </span>
              <span v-if="!item.read" class="admin-alert-unread-dot" aria-hidden="true" />
            </NuxtLink>
          </section>
        </div>
      </div>
    </Transition>
  </div>
</template>
