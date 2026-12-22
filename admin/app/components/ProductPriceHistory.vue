<script setup lang="ts">
import { formatDateTime, formatMoney } from '~/utils/format'
const props = defineProps<{ id: string; currency: string }>()
const api = useApi()
const busy = ref(false)
const loaded = ref(false)
const page = ref(0)
const pages = ref(1)
const rows = ref<{ key:string; date:string; label:string; before:string; after:string }[]>([])
const { setError } = useFlash()
async function load() {
  if (busy.value || page.value >= pages.value) return
  busy.value = true
  try {
    const result = await api.audit.list({ entityId:props.id, entityType:'Product', action:'product.update', page:page.value + 1, limit:50 })
    for (const event of result.data) {
      const changes = (event.metadata as {changes?:Record<string,{before:string;after:string}>} | null)?.changes
      for (const field of ['retailPrice','businessPrice']) {
        const change = changes?.[field]
        if (!change || change.before === change.after) continue
        rows.value.push({key:event.id + field,date:event.createdAt,label:field === 'retailPrice' ? 'Retail' : 'Business',
          before:change.before == null ? '—' : formatMoney(change.before, props.currency),after:change.after == null ? '—' : formatMoney(change.after, props.currency)})
      }
    }
    page.value++
    pages.value = result.meta.totalPages
    loaded.value = true
  } catch (error) { setError(error) } finally { busy.value = false }
}
</script>
<template>
  <details class="card p-3 my-3" @toggle="!loaded && load()">
    <summary class="h6 mb-0">Price history</summary>
    <div v-for="row in rows" :key="row.key" class="d-flex flex-wrap gap-3 py-2 border-top">
      <time>{{ formatDateTime(row.date) }}</time>{{ row.label }} <strong>{{ row.before }} → {{ row.after }}</strong>
    </div>
    <AdminContentSkeleton v-if="busy" label="Loading price changes" :rows="2" />
    <p v-else-if="loaded && !rows.length" class="text-secondary mt-2">No price changes in the loaded updates.</p>
    <button v-if="page < pages" type="button" class="btn btn-outline-secondary mt-2" :disabled="busy" @click="load">Load updates</button>
  </details>
</template>
