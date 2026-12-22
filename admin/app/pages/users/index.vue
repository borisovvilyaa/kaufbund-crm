<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import DataTableRowActions from '~/components/ui/table/DataTableRowActions.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { CreateUserPayload, PaginatedMeta, RoleName, RoleWithPermissions, User } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()

const tableColumns: DataTableColumn<User>[] = [
  { key: 'firstName', label: 'Name', minWidth: '220px' },
  { key: 'email', label: 'Email', width: '240px' },
  { key: 'role', label: 'Role', width: '130px' },
  { key: 'isActive', label: 'Status', width: '100px' },
]
const items = ref<User[]>([])
const roles = ref<RoleWithPermissions[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const page = ref(1)
const showForm = ref(false)
const saving = ref(false)
const previewUser = ref<User | null>(null)
const previewOpen = ref(false)
const rowActivation = useTableRowActivation()

const form = reactive<CreateUserPayload>({
  email: '',
  password: '',
  firstName: '',
  lastName: '',
  role: 'WORKER',
})

const tableError = ref<string | null>(null)
let loadSequence = 0
async function load() {
  const sequence = ++loadSequence
  tableError.value = null
  loading.value = true
  try {
    const [res, roleList] = await Promise.all([
      api.users.list({ page: page.value, limit: 20 }),
      api.permissions.listRoles().catch(() => [] as RoleWithPermissions[]),
    ])
    if (sequence !== loadSequence) return
    items.value = res.data
    meta.value = res.meta
    roles.value = roleList
    if (!roles.value.some(role => role.name === 'WORKER')) {
      roles.value = [{ id: 'worker-fallback', name: 'WORKER', rolePermissions: [] }, ...roles.value]
    }
  } catch (e) {
    if (sequence !== loadSequence) return
    tableError.value = e instanceof Error ? e.message : 'Unable to load records'
    setError(e)
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

function openCreate() {
  Object.assign(form, {
    email: '',
    password: '',
    firstName: '',
    lastName: '',
    role: (roles.value.find(role => role.name === 'WORKER')?.name || roles.value[0]?.name || 'WORKER') as RoleName,
  })
  showForm.value = true
}

async function save() {
  clear()
  saving.value = true
  try {
    await api.users.create({ ...form })
    setSuccess('User created')
    showForm.value = false
    await load()
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

async function toggle(u: User) {
  try {
    await api.users.updateStatus(u.id, { isActive: !u.isActive })
    await load()
  } catch (e) {
    setError(e)
  }
}

function roleName(u: User) {
  return u.role?.name || '—'
}

onNuxtReady(load)
</script>

<template>
  <div>
    <AdminPageHeader title="Users" description="Manage staff accounts and access."><template #actions><button type="button" class="btn btn-primary btn-sm" @click="openCreate">
        <i class="bi bi-plus-lg" /> New user
      </button></template></AdminPageHeader>
    <FlashAlerts />

    <AdminModal v-model="previewOpen" title="User details" :description="previewUser ? `${previewUser.firstName} ${previewUser.lastName}` : 'Staff account'">
      <div v-if="previewUser" class="order-preview-overview"><div><span>Name</span><strong>{{ previewUser.firstName }} {{ previewUser.lastName }}</strong></div><div><span>Email</span><strong>{{ previewUser.email }}</strong></div><div><span>Role</span><strong>{{ roleName(previewUser) }}</strong></div><div><span>Status</span><strong>{{ previewUser.isActive ? 'Active' : 'Inactive' }}</strong></div></div>
      <template #footer><button type="button" class="btn btn-outline-secondary" @click="previewOpen = false">Close</button></template>
    </AdminModal>

    <AdminModal v-model="showForm" title="New staff user" description="Create an account for someone on your team.">
      <form id="user-form" class="admin-modal-form" @submit.prevent="save">
        <div class="admin-modal-fields-grid">
          <div class="admin-modal-field"><label for="user-first-name" class="form-label">First name <span class="required-mark">*</span></label><input id="user-first-name" v-model="form.firstName" class="form-control" required></div>
          <div class="admin-modal-field"><label for="user-last-name" class="form-label">Last name <span class="required-mark">*</span></label><input id="user-last-name" v-model="form.lastName" class="form-control" required></div>
          <div class="admin-modal-field admin-modal-field-wide"><label for="user-email" class="form-label">Email <span class="required-mark">*</span></label><input id="user-email" v-model="form.email" type="email" class="form-control" autocomplete="email" required></div>
          <div class="admin-modal-field admin-modal-field-wide"><label for="user-password" class="form-label">Temporary password <span class="required-mark">*</span></label><input id="user-password" v-model="form.password" type="password" class="form-control" autocomplete="new-password" minlength="8" required><small class="field-hint">Use at least 8 characters.</small></div>
          <div class="admin-modal-field"><label for="user-role" class="form-label">Role</label><select id="user-role" v-model="form.role" class="form-select"><option v-for="role in roles" :key="role.id" :value="role.name">{{ role.name }}</option></select></div>
        </div>
      </form>
      <template #footer><AdminFormActions form="user-form" :saving="saving" :submit-label="'Create user'" busy-label="Creating…" @cancel="showForm = false" /></template>
    </AdminModal>

    <DataTable table-id="users" :columns="tableColumns" :rows="items" :meta="meta" :loading="loading" :error="tableError" @retry="load()" :show-page-size="false" @page-change="(p) => { page = p; load() }" @row-activate="(u) => { previewUser = u; previewOpen = true }">
      <template #cell-firstName="{ row: u }">{{ u.firstName }} {{ u.lastName }}</template>
      <template #cell-email="{ row: u }">{{ u.email }}</template>
      <template #cell-role="{ row: u }"><span class="badge text-bg-secondary">{{ roleName(u) }}</span></template>
      <template #cell-isActive="{ row: u }"><ActiveBadge :active="u.isActive" /></template>
      <template #actions="{ row: u }"><DataTableRowActions>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="toggle(u)">
                  {{ u.isActive ? 'Deactivate' : 'Activate' }}
                </button>
              </DataTableRowActions></template>
    </DataTable>
  </div>
</template>
