<script setup lang="ts">
import { eventLabel, recordTypeLabel } from '~/utils/activity'
import { formatDateTime } from '~/utils/format'

import type { AuditLog } from '~/utils/api/types'
defineProps<{ events: AuditLog[]; state: 'loading' | 'ready' | 'failed' }>()
defineEmits<{ retry: [] }>()

function title(event: AuditLog) { return eventLabel(event.action) }
function actor(event: AuditLog) { return event.user ? [event.user.firstName, event.user.lastName].filter(Boolean).join(' ') || event.user.email : 'System' }
function entityName(event: AuditLog) {
  if (!event.metadata || typeof event.metadata !== 'object' || Array.isArray(event.metadata)) return ''
  const data = event.metadata as Record<string, unknown>
  for (const key of ['productName', 'orderNumber', 'clientName', 'entityName', 'name']) if (typeof data[key] === 'string') return data[key] as string
  return ''
}
function routeFor(event: AuditLog) {
  if (!event.entityId) return undefined
  if (event.entityType === 'Product') return `/products/${event.entityId}`
  if (event.entityType === 'Client') return `/clients/${event.entityId}`
  if (event.entityType === 'Order') return `/orders/${event.entityId}`
  return undefined
}
function iconFor(event: AuditLog) {
  if (event.action.startsWith('order.')) return 'bi-receipt'
  if (event.action.startsWith('product.image')) return 'bi-image'
  if (event.action.startsWith('product.')) return 'bi-box-seam'
  if (event.action.startsWith('inventory.')) return 'bi-boxes'
  if (event.action.startsWith('ai.')) return 'bi-stars'
  if (event.action.startsWith('client.')) return 'bi-person'
  return 'bi-activity'
}
function relativeDate(value: string) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]
  const [unit, size] = units.find(([, size]) => Math.abs(seconds) >= size) ?? ['second', 1]
  return new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' }).format(Math.round(seconds / size), unit)
}
</script>

<template>
  <section class="dashboard-panel dashboard-activity" aria-labelledby="dashboard-activity-title">
    <header class="dashboard-panel-header"><div><h2 id="dashboard-activity-title">Recent activity</h2><p class="dashboard-panel-caption">Latest team changes</p></div><NuxtLink to="/audit" class="dashboard-text-link">View activity <i class="bi bi-arrow-right" aria-hidden="true" /></NuxtLink></header>
    <div v-if="state === 'loading' && !events.length" class="dashboard-panel-state" role="status"><span v-for="n in 3" :key="n" class="dashboard-skeleton dashboard-state-line" /></div>
    <div v-else-if="state === 'failed' && !events.length" class="dashboard-panel-state"><p>Activity is unavailable.</p><button class="dashboard-retry" type="button" @click="$emit('retry')">Try again</button></div>
    <div v-else-if="!events.length" class="dashboard-empty"><span class="dashboard-empty-icon"><i class="bi bi-clock-history" aria-hidden="true" /></span><strong>No recorded activity</strong><span>Changes will appear here.</span></div>
    <ul v-else class="dashboard-activity-list">
      <li v-for="event in events" :key="event.id" class="dashboard-activity-row">
        <span class="dashboard-activity-icon"><i :class="['bi', iconFor(event)]" aria-hidden="true" /></span>
        <NuxtLink v-if="routeFor(event)" :to="routeFor(event)!" class="dashboard-activity-copy"><strong>{{ title(event) }}</strong><small>{{ entityName(event) || recordTypeLabel(event.entityType) }} · {{ actor(event) }}</small></NuxtLink>
        <span v-else class="dashboard-activity-copy"><strong>{{ title(event) }}</strong><small>{{ entityName(event) || recordTypeLabel(event.entityType) }} · {{ actor(event) }}</small></span>
        <time :datetime="event.createdAt" :title="formatDateTime(event.createdAt)" :aria-label="formatDateTime(event.createdAt)">{{ relativeDate(event.createdAt) }}</time>
      </li>
    </ul>
  </section>
</template>
