<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import DataTableRowActions from '~/components/ui/table/DataTableRowActions.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { Client, ClientType, CreateClientPayload, PaginatedMeta } from '~/utils/api/types'
import { US_STATES } from '~/utils/us-states'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()

const tableColumns: DataTableColumn<Client>[] = [
  { key: 'name', label: 'Customer', width: '280px', minWidth: '220px', maxWidth: '360px' },
  { key: 'type', label: 'Type', width: '110px' },
  { key: 'email', label: 'Email', width: '220px' },
  { key: 'phone', label: 'Phone', width: '160px' },
  { key: 'isActive', label: 'Status', width: '100px' },
]
const items = ref<Client[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const page = ref(1)
const search = ref('')
useListReturn(loading, { page, search })
const showForm = ref(false)
const auth = useAuthStore()
const saving = ref(false)
function openCustomer(customer: Client) {
  return navigateTo('/clients/' + customer.id)
}

const form = reactive<CreateClientPayload & { password: string }>({
  type: 'BUSINESS',
  name: '',
  email: '',
  phone: '',
  companyName: '',
  address: '',
  streetAddress: '',
  unit: '',
  city: '',
  state: '',
  zipCode: '',
  notes: '',
  password: '',
})

const tableError = ref<string | null>(null)
watch([showForm, () => form.type], ([open, type]) => {
  if (!open || type !== 'BUSINESS') form.password = ''
})
let loadSequence = 0
async function load(silent = false) {
  const sequence = ++loadSequence
  tableError.value = null
  loading.value = true
  try {
    const res = await api.clients.list({
      page: page.value,
      limit: 20,
      search: search.value || undefined,
    })
    if (sequence !== loadSequence) return
    items.value = res.data
    meta.value = res.meta
  } catch (e) {
    if (sequence !== loadSequence) return
    tableError.value = e instanceof Error ? e.message : 'Unable to load records'
    if (!silent) setError(e)
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

function openCreate() {
  Object.assign(form, {
    type: 'BUSINESS' as ClientType,
    name: '',
    email: '',
    phone: '',
    companyName: '',
    address: '',
    streetAddress: '',
    unit: '',
    city: '',
    state: '',
    zipCode: '',
    notes: '',
    password: '',
  })
  showForm.value = true
}

async function save() {
  clear()
  saving.value = true
  try {
    await api.clients.create({
      type: form.type,
      name: form.name,
      email: form.email || undefined,
      phone: form.phone || undefined,
      companyName: form.companyName || undefined,
      streetAddress: form.streetAddress || undefined,
      unit: form.unit || undefined,
      city: form.city || undefined,
      state: form.state || undefined,
      zipCode: form.zipCode || undefined,
      notes: form.notes || undefined,
      password: form.type === 'BUSINESS' && form.password || undefined,
    })
    setSuccess(form.type === 'BUSINESS' ? 'Business account created' : 'Customer created')
    showForm.value = false
    await load(true)
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

async function toggle(c: Client) {
  try {
    await api.clients.updateStatus(c.id, { isActive: !c.isActive })
    await load()
  } catch (e) {
    setError(e)
  }
}

async function removeClient(c: Client) {
  if (!(await ask(`Permanently delete customer “${c.name}”?`))) return
  clear()
  try {
    await api.clients.remove(c.id)
    setSuccess('Customer deleted')
    await load()
  } catch (e) {
    setError(e)
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    void load()
  }, 300)
})
onBeforeUnmount(() => clearTimeout(searchTimer))
const route = useRoute()
watch(() => route.query.create, value => {
  if (value === '1' && auth.hasPermission('clients.create')) {
    openCreate()
    void navigateTo('/clients', {replace:true})
  }
}, { immediate:true })
onNuxtReady(load)
const ask = useConfirmation()
</script>

<template>
  <div>
    <AdminPageHeader title="Customers" description="Manage customer accounts and contact information."
      ><template #actions
        ><button
          v-if="auth.hasPermission('clients.create')"
          type="button"
          class="btn btn-primary btn-sm"
          @click="openCreate"
        >
          <i class="bi bi-plus-lg" /> Add customer
        </button></template
      ></AdminPageHeader
    >
    <FlashAlerts />

    <AdminModal
      v-model="showForm"
      size="wide"
      title="Add customer"
      description="Add a retail or business customer."
    >
      <form id="client-form" class="admin-modal-form" @submit.prevent="save">
        <div class="admin-modal-fields-grid">
          <div class="admin-modal-field">
            <label for="client-type" class="form-label">Customer type</label
            ><select id="client-type" v-model="form.type" class="form-select">
              <option value="RETAIL">Retail</option>
              <option value="BUSINESS">Business</option>
            </select>
          </div>
          <div class="admin-modal-field">
            <label for="client-name" class="form-label">Name <span class="required-mark">*</span></label
            ><input id="client-name" v-model="form.name" class="form-control" maxlength="200" required />
          </div>
          <div class="admin-modal-field">
            <label for="client-email" class="form-label"
              >Login email <span class="optional-mark">Optional</span></label
            ><input
              id="client-email"
              v-model="form.email"
              type="email"
              class="form-control"
              autocomplete="email"
            />
          </div>
          <div class="admin-modal-field">
            <label for="client-phone" class="form-label"
              >Phone <span class="optional-mark">Optional</span></label
            ><input id="client-phone" v-model="form.phone" type="tel" class="form-control" />
          </div>
          <div v-if="form.type === 'BUSINESS'" class="admin-modal-field">
            <label for="client-company" class="form-label"
              >Company name <span class="required-mark">*</span></label
            ><input
              id="client-company"
              v-model="form.companyName"
              class="form-control"
              :required="form.type === 'BUSINESS'"
            />
          </div>
          <div v-if="form.type === 'BUSINESS'" class="admin-modal-field">
            <CustomerPassword v-model="form.password" />
            <small class="field-hint">Optional. Leave blank for customers without online access.</small>
          </div>
          <div class="admin-modal-field admin-modal-field-wide">
            <label for="client-street" class="form-label"
              >Street address <span class="optional-mark">Optional</span></label
            ><input
              id="client-street"
              v-model="form.streetAddress"
              class="form-control"
              placeholder="Street address or P.O. Box"
            />
          </div>
          <div class="admin-modal-field admin-modal-field-wide">
            <label for="client-unit" class="form-label"
              >Unit or suite number <span class="optional-mark">Optional</span></label
            ><input
              id="client-unit"
              v-model="form.unit"
              class="form-control"
              placeholder="Apt, suite, unit, building, floor, etc."
            />
          </div>
          <div class="admin-modal-field">
            <label for="client-city" class="form-label"
              >City <span class="optional-mark">Optional</span></label
            ><input id="client-city" v-model="form.city" class="form-control" />
          </div>
          <div class="admin-modal-field">
            <label for="client-state" class="form-label"
              >State <span class="optional-mark">Optional</span></label
            ><select id="client-state" v-model="form.state" class="form-select">
              <option value="">Select</option>
              <option v-for="[code, name] in US_STATES" :key="code" :value="code">{{ name }}</option>
            </select>
          </div>
          <div class="admin-modal-field">
            <label for="client-zip" class="form-label"
              >ZIP Code <span class="optional-mark">Optional</span></label
            ><input id="client-zip" v-model="form.zipCode" class="form-control" autocomplete="postal-code" />
          </div>
          <div class="admin-modal-field admin-modal-field-wide">
            <label for="client-notes" class="form-label"
              >Delivery instructions <span class="optional-mark">Optional</span></label
            ><textarea
              id="client-notes"
              v-model="form.notes"
              class="form-control"
              rows="3"
              placeholder="Preferences, notes, access codes and more"
            />
          </div>
        </div>
      </form>
      <template #footer
        ><AdminFormActions
          form="client-form"
          :saving="saving"
          submit-label="Add customer"
          @cancel="showForm = false"
      /></template>
    </AdminModal>

    <DataTable
      table-id="clients"
      :columns="tableColumns"
      :rows="items"
      :meta="meta"
      :loading="loading"
      :has-active-filters="!!search"
      :error="tableError"
      @retry="load()"
      :show-page-size="false"
      @page-change="
        (p) => {
          page = p
          load()
        }
      "
      @row-activate="openCustomer"
    >
      <template #toolbar>
        <form
          class="data-table-filter-form"
          @submit.prevent="
            () => {
              page = 1
              load()
            }
          "
        >
          <label class="admin-table-search"
            ><i class="bi bi-search" aria-hidden="true" /><input
              v-model="search"
              type="search"
              class="form-control form-control-sm"
              placeholder="Search customers…"
              aria-label="Search customers"
          /></label>
          <button v-if="search" type="button" class="btn btn-sm btn-outline-secondary" @click="search = ''">
            Clear filters
          </button>
        </form>
      </template>
      <template #cell-name="{ row: c }">
        <NuxtLink class="customer-name" :to="'/clients/' + c.id">{{
          (c.type === 'BUSINESS' && c.companyName) || c.name
        }}</NuxtLink>
        <div
          v-if="c.type === 'BUSINESS' && c.companyName && c.name !== c.companyName"
          class="small text-muted"
        >
          {{ c.name }}
        </div>
      </template>
      <template #cell-type="{ row: c }"><AdminStatusBadge :value="c.type" kind="type" /></template>
      <template #cell-email="{ row: c }">{{ c.email || '—' }}</template>
      <template #cell-phone="{ row: c }">{{ c.phone || '—' }}</template>
      <template #cell-isActive="{ row: c }"><ActiveBadge :active="c.isActive" /></template>
      <template v-if="auth.hasPermission('clients.update')" #actions="{ row: c }"
        ><DataTableRowActions>
          <button
            type="button"
            class="btn btn-sm btn-outline-primary me-1"
            @click="navigateTo('/clients/' + c.id + '?edit=1')"
          >
            Edit
          </button>
          <button type="button" class="btn btn-sm btn-outline-secondary me-1" @click="toggle(c)">
            {{ c.isActive ? 'Deactivate' : 'Activate' }}
          </button>
          <button type="button" class="btn btn-sm btn-outline-danger" @click="removeClient(c)">Delete</button>
        </DataTableRowActions></template
      >
    </DataTable>
  </div>
</template>

<style scoped>
.customer-name {
  color: var(--primary);
  font-weight: 500;
  text-decoration: none;
}
.customer-name:hover,
.customer-name:focus-visible {
  text-decoration: underline;
}
</style>
