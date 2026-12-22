<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import DataTableRowActions from '~/components/ui/table/DataTableRowActions.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { Brand, PaginatedMeta } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()

const tableColumns: DataTableColumn<Brand>[] = [
  { key: 'name', label: 'Brand', minWidth: '220px' },
  { key: 'slug', label: 'Slug', width: '200px' },
  { key: 'isActive', label: 'Status', width: '100px' },
]
const items = ref<Brand[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const page = ref(1)
const showForm = ref(false)
const editing = ref<Brand | null>(null)
const name = ref('')
const description = ref('')
const saving = ref(false)
const rowActivation = useTableRowActivation()

const tableError = ref<string | null>(null)
let loadSequence = 0
async function load() {
  const sequence = ++loadSequence
  tableError.value = null
  loading.value = true
  try {
    const res = await api.brands.list({ page: page.value, limit: 50 })
    if (sequence !== loadSequence) return
    items.value = res.data
    meta.value = res.meta
  } catch (e) {
    if (sequence !== loadSequence) return
    tableError.value = e instanceof Error ? e.message : 'Unable to load records'
    setError(e)
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

function openCreate() {
  editing.value = null
  name.value = ''
  description.value = ''
  showForm.value = true
}

function openEdit(b: Brand) {
  editing.value = b
  name.value = b.name
  description.value = b.description || ''
  showForm.value = true
}

async function save() {
  clear()
  saving.value = true
  try {
    if (editing.value) {
      await api.brands.update(editing.value.id, {
        name: name.value,
        description: description.value || null,
      })
      setSuccess('Brand updated')
    } else {
      await api.brands.create({
        name: name.value,
        description: description.value || undefined,
      })
      setSuccess('Brand created')
    }
    showForm.value = false
    await load()
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

async function toggle(b: Brand) {
  try {
    await api.brands.updateStatus(b.id, { isActive: !b.isActive })
    await load()
  } catch (e) {
    setError(e)
  }
}

async function removeBrand(b: Brand) {
  if (!await ask(`Permanently delete brand “${b.name}”?`)) return
  clear()
  try {
    await api.brands.remove(b.id)
    setSuccess('Brand deleted')
    await load()
  } catch (e) {
    setError(e)
  }
}

onNuxtReady(load)
const ask = useConfirmation()
</script>

<template>
  <div>
    <AdminPageHeader title="Brands" description="Manage product brands."><template #actions><button type="button" class="btn btn-primary btn-sm" @click="openCreate">
        <i class="bi bi-plus-lg" /> New brand
      </button></template></AdminPageHeader>
    <FlashAlerts />

    <AdminModal v-model="showForm" :title="editing ? 'Edit brand' : 'New brand'" :description="editing ? 'Update the brand information shown in your catalog.' : 'Add a brand for your products.'">
      <form id="brand-form" class="admin-modal-form" @submit.prevent="save">
        <div class="admin-modal-field"><label for="brand-name" class="form-label">Name <span class="required-mark">*</span></label><input id="brand-name" v-model="name" class="form-control" maxlength="100" required placeholder="e.g. MustHave"></div>
        <div class="admin-modal-field"><label for="brand-description" class="form-label">Description <span class="optional-mark">Optional</span></label><textarea id="brand-description" v-model="description" class="form-control" rows="3" maxlength="500" placeholder="A short note about this brand" /></div>
      </form>
      <template #footer><AdminFormActions form="brand-form" :saving="saving" :submit-label="editing ? 'Save changes' : 'Create brand'" @cancel="showForm = false" /></template>
    </AdminModal>

    <DataTable table-id="brands" :columns="tableColumns" :rows="items" :meta="meta" :loading="loading" :error="tableError" @retry="load()" :show-page-size="false" @page-change="(p) => { page = p; load() }" @row-activate="openEdit">
      <template #cell-name="{ row: b }">{{ b.name }}</template>
      <template #cell-slug="{ row: b }"><code>{{ b.slug }}</code></template>
      <template #cell-isActive="{ row: b }"><ActiveBadge :active="b.isActive" /></template>
      <template #actions="{ row: b }"><DataTableRowActions>
                <button type="button" class="btn btn-sm btn-outline-primary me-1" @click="openEdit(b)">Edit</button>
                <button type="button" class="btn btn-sm btn-outline-secondary me-1" @click="toggle(b)">
                  {{ b.isActive ? 'Deactivate' : 'Activate' }}
                </button>
                <button type="button" class="btn btn-sm btn-outline-danger" @click="removeBrand(b)">
                  Delete
                </button>
              </DataTableRowActions></template>
    </DataTable>
  </div>
</template>
