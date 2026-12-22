<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import type { Permission, RoleName, RoleWithPermissions } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()

const allPermissions = ref<Permission[]>([])
const roles = ref<RoleWithPermissions[]>([])
const selectedRole = ref<RoleName>('WORKER')
const selected = ref<string[]>([])
const loading = ref(true)
const saving = ref(false)
const showRoleForm = ref(false)
const creatingRole = ref(false)
const newRoleName = ref('')
const newRoleDescription = ref('')

function isFixedRole(role: RoleName) {
  return role === 'OWNER' || role === 'CTO'
}

async function load() {
  loading.value = true
  try {
    const [perms, roleList] = await Promise.all([
      api.permissions.list(),
      api.permissions.listRoles(),
    ])
    allPermissions.value = perms
    roles.value = roleList
    syncSelection()
  } catch (e) {
    setError(e)
  } finally {
    loading.value = false
  }
}

function syncSelection() {
  const role = roles.value.find((r) => r.name === selectedRole.value)
  selected.value = role
    ? role.rolePermissions.map((rp) => rp.permission.code)
    : []
}

watch(selectedRole, syncSelection)

function toggle(code: string) {
  if (selected.value.includes(code)) {
    selected.value = selected.value.filter((c) => c !== code)
  } else {
    selected.value = [...selected.value, code]
  }
}

async function save() {
  clear()
  saving.value = true
  try {
    roles.value = await api.permissions.setRole(selectedRole.value, {
      permissionCodes: selected.value,
    })
    setSuccess(`Permissions updated for ${selectedRole.value}`)
    syncSelection()
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

function openRoleForm() {
  newRoleName.value = ''
  newRoleDescription.value = ''
  showRoleForm.value = true
}

async function createRole() {
  const name = newRoleName.value.trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(name)) {
    setError('Use 2–32 characters: uppercase letters, numbers and underscores; start with a letter.')
    return
  }
  clear()
  creatingRole.value = true
  try {
    const role = await api.permissions.createRole({ name, description: newRoleDescription.value.trim() || undefined })
    roles.value = await api.permissions.listRoles()
    selectedRole.value = role.name
    syncSelection()
    showRoleForm.value = false
    setSuccess(`Role ${role.name} created. Choose its permissions below.`)
  } catch (e) {
    setError(e)
  } finally {
    creatingRole.value = false
  }
}

onNuxtReady(load)
</script>

<template>
  <div>
    <AdminPageHeader title="Roles &amp; access" description="Manage staff roles and permissions."><template #actions><button type="button" class="btn btn-primary" :disabled="loading" @click="openRoleForm"><i class="bi bi-plus-lg me-1" /> Add role</button></template></AdminPageHeader>
    <FlashAlerts />
    <p class="text-muted small mb-3">
      OWNER and CTO always have full access and cannot be changed. New roles start with no permissions.
    </p>

    <AdminPageSkeleton v-if="loading" variant="permissions" />

    <template v-else>
      <div class="mb-3" style="max-width: 240px">
        <label class="form-label">Role</label>
        <select v-model="selectedRole" class="form-select form-select-sm">
          <option v-for="role in roles" :key="role.id" :value="role.name">{{ role.name }}</option>
        </select>
      </div>

      <div class="card border-0 shadow-sm">
        <div class="card-body">
          <div class="row g-2">
            <div
              v-for="p in allPermissions"
              :key="p.code"
              class="col-md-6 col-lg-4"
            >
              <div class="form-check">
                <input
                  :id="p.code"
                  class="form-check-input"
                  type="checkbox"
                  :checked="selected.includes(p.code)"
                  :disabled="isFixedRole(selectedRole)"
                  @change="toggle(p.code)"
                >
                <label class="form-check-label" :for="p.code">
                  <code class="small">{{ p.code }}</code>
                  <div v-if="p.description" class="text-muted" style="font-size: 0.75rem">
                    {{ p.description }}
                  </div>
                </label>
              </div>
            </div>
          </div>
        </div>
        <div class="card-footer bg-white">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="saving || isFixedRole(selectedRole)"
            @click="save"
          >
            {{ saving ? 'Saving…' : 'Save role permissions' }}
          </button>
        </div>
      </div>
    </template>

    <AdminModal v-model="showRoleForm" title="Add role" description="Create a role, then choose the permissions it should have.">
      <form id="role-form" class="admin-modal-form" @submit.prevent="createRole">
        <div class="admin-modal-field"><label for="role-name" class="form-label">Role name <span class="required-mark">*</span></label><input id="role-name" v-model="newRoleName" class="form-control role-name-input" maxlength="32" required placeholder="e.g. SALES_MANAGER" autocomplete="off"><small class="field-hint">2–32 characters. Use uppercase letters, numbers and underscores.</small></div>
        <div class="admin-modal-field"><label for="role-description" class="form-label">Description <span class="optional-mark">Optional</span></label><textarea id="role-description" v-model="newRoleDescription" class="form-control" rows="3" maxlength="250" placeholder="What can this role do?" /></div>
      </form>
      <template #footer><AdminFormActions form="role-form" :saving="creatingRole" :submit-label="'Create role'" busy-label="Creating…" @cancel="showRoleForm = false" /></template>
    </AdminModal>
  </div>
</template>
