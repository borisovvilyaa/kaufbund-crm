<script setup lang="ts">
import type { AuditLog } from '~/utils/api/types'
import { eventLabel } from '~/utils/activity'
import { formatDateTime } from '~/utils/format'
const props = defineProps<{ id: string }>()
const api = useApi()
const rows = ref<AuditLog[]>([])
const state = ref('loading')
async function load() {
  state.value = 'loading'
  try {
    rows.value = (await api.audit.list({ entityType: 'Client', entityId: props.id, limit: 25 })).data
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
onMounted(load)
</script>
<template>
  <DetailCard>
    <h2>Recent customer activity</h2>
    <AdminContentSkeleton v-if="state === 'loading'" label="Loading activity" :rows="3" />
    <p v-else-if="state === 'error'" role="alert">
      Activity unavailable. <button class="btn btn-sm" @click="load">Retry</button>
    </p>
    <p v-else-if="!rows.length">No recorded changes.</p>
    <div v-for="row in rows" :key="row.id" class="record-line">
      <span>{{ eventLabel(row.action) }} · {{ row.user?.email || 'System' }}</span>
      <time :datetime="row.createdAt">{{ formatDateTime(row.createdAt) }}</time>
    </div>
  </DetailCard>
</template>
