<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import { formatDateTime } from '~/utils/format'

import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { SettingsResponse, SystemSetting } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()

const settings = ref<SettingsResponse | null>(null)
const loading = ref(true)
const key = ref('')
const value = ref('')
const showForm = ref(false)
const editing = ref(false)
const saving = ref(false)
const aiProvider = ref<'ollama' | 'openai'>('ollama')
const aiSaving = ref(false)
const rowActivation = useTableRowActivation()

const overview = computed(() => {
  if (!settings.value) return []
  return [
    { label: 'Default currency', value: settings.value.defaultCurrency },
    { label: 'Max percent discount', value: settings.value.maxPercentDiscount },
    { label: 'Max fixed discount', value: settings.value.maxFixedDiscount },
    { label: 'Low-stock alert at', value: `${settings.value.lowStockThreshold} units`, key: 'low_stock_threshold' },
  ]
})

const stored = computed<SystemSetting[]>(() => settings.value?.stored ?? [])

async function load() {
  loading.value = true
  try {
    settings.value = await api.settings.list()
    aiProvider.value = settings.value.aiProvider === 'openai' ? 'openai' : 'ollama'
  } catch (e) {
    setError(e)
  } finally {
    loading.value = false
  }
}

async function saveAiProvider() {
  clear()
  aiSaving.value = true
  try {
    await api.settings.upsert({ key: 'ai_provider', value: aiProvider.value })
    setSuccess('AI provider saved')
    await load()
  } catch (e) {
    setError(e)
  } finally {
    aiSaving.value = false
  }
}

function edit(keyValue: string, settingValue: string) {
  editing.value = true
  key.value = keyValue
  value.value = settingValue
  showForm.value = true
}

function createSetting() {
  editing.value = false
  key.value = ''
  value.value = ''
  showForm.value = true
}

async function save() {
  clear()
  saving.value = true
  try {
    await api.settings.upsert({ key: key.value.trim(), value: value.value })
    setSuccess('Setting saved')
    key.value = ''
    value.value = ''
    showForm.value = false
    await load()
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

onNuxtReady(load)

const settingsColumns: DataTableColumn<{ id: string; key: string; value: string; updatedAt?: string }>[] = [
  { key: 'key', label: 'Key', minWidth: '260px' },
  { key: 'value', label: 'Value', minWidth: '260px' },
  { key: 'updatedAt', label: 'Updated', width: '190px' },
]
</script>

<template>
  <div>
    <AdminPageHeader title="Settings" description="Manage workspace settings."><template #actions><button type="button" class="btn btn-primary" :disabled="loading" @click="createSetting"><i class="bi bi-plus-lg me-1" /> New setting</button></template></AdminPageHeader>
    <FlashAlerts />

    <AdminPageSkeleton v-if="loading" variant="settings" />

    <template v-else>
      <div class="card border-0 shadow-sm mb-3">
        <div class="card-body d-flex flex-column flex-lg-row align-items-lg-end justify-content-between gap-3">
          <div class="flex-grow-1">
            <h2 class="h5 mb-1">Kaufbund AI provider</h2>
            <p class="text-muted mb-3">Choose whether assistant requests run locally or use OpenAI API.</p>
            <label for="ai-provider" class="form-label">Provider</label>
            <select id="ai-provider" v-model="aiProvider" class="form-select" style="max-width: 360px">
              <option value="ollama">Local Ollama</option>
              <option value="openai">OpenAI · {{ settings?.openAiModel || 'gpt-6.2-sol' }}</option>
            </select>
            <p v-if="aiProvider === 'openai'" class="small mt-2 mb-0" :class="settings?.openAiConfigured ? 'text-success' : 'text-danger'">
              {{ settings?.openAiConfigured ? 'OpenAI API key is configured on the backend.' : 'OPENAI_API_KEY is missing. Add it to the backend environment and restart the API.' }}
            </p>
            <p v-if="aiProvider === 'openai'" class="small text-muted mt-2 mb-0">
              Kaufbund AI messages and relevant conversation context will be sent to OpenAI. Product and order lookups remain in the CRM database.
            </p>
            <p v-else class="small text-muted mt-2 mb-0">
              Local model: {{ stored.find(item => item.key === 'ai_ollama_model')?.value || 'qwen3.5:9b' }}
            </p>
          </div>
          <button type="button" class="btn btn-primary" :disabled="aiSaving || aiProvider === settings?.aiProvider" @click="saveAiProvider">
            {{ aiSaving ? 'Saving…' : 'Save provider' }}
          </button>
        </div>
      </div>

      <div class="row g-3 mb-3">
        <div v-for="item in overview" :key="item.label" class="col-md-4">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-body">
              <div class="text-muted small">{{ item.label }}</div>
              <div class="fs-5 fw-semibold">{{ item.value }}</div>
              <button v-if="'key' in item && item.key" type="button" class="btn btn-sm btn-outline-secondary mt-2" @click="edit(item.key, String(settings?.lowStockThreshold ?? 5))">Change threshold</button>
            </div>
          </div>
        </div>
      </div>

      <div class="card border-0 shadow-sm data-table-card">
        <div class="card-header bg-white fw-semibold">Stored settings</div>
        <DataTable table-id="settings" :actions-width="88" :columns="settingsColumns" :rows="stored.map(s => ({ ...s, id: s.key }))" @row-activate="s => edit(s.key, s.value)" empty-title="No stored settings">
          <template #cell-key="{ row: s }"><code>{{ s.key }}</code></template>
          <template #cell-value="{ row: s }">{{ s.value }}</template>
          <template #cell-updatedAt="{ row: s }">
                  {{ s.updatedAt ? formatDateTime(s.updatedAt) : '—' }}
                </template>
          <template #actions="{ row: s }">
                  <button type="button" class="btn btn-sm btn-outline-primary" @click="edit(s.key, s.value)">Edit</button>
                </template>
        </DataTable>
      </div>

      <AdminModal v-model="showForm" :title="editing ? 'Edit setting' : 'New setting'" :description="editing ? 'Update the stored value for this setting.' : 'Add a setting to your store configuration.'">
        <form id="setting-form" class="admin-modal-form" @submit.prevent="save">
          <div class="admin-modal-field"><label for="setting-key" class="form-label">Key <span class="required-mark">*</span></label><input id="setting-key" v-model="key" class="form-control" required placeholder="e.g. default_currency" autocomplete="off"></div>
          <div class="admin-modal-field"><label for="setting-value" class="form-label">Value <span class="required-mark">*</span></label><input id="setting-value" v-model="value" class="form-control" required placeholder="Enter a value"></div>
        </form>
        <template #footer><AdminFormActions form="setting-form" :saving="saving" :submit-label="editing ? 'Save changes' : 'Create setting'" @cancel="showForm = false" /></template>
      </AdminModal>
    </template>
  </div>
</template>
