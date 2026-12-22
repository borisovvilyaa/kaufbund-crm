<script setup lang="ts">
import { formatDateOnly } from '~/utils/format'
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import AdminActionBar from '~/components/ui/actions/AdminActionBar.vue'
import type { Client, ClientType, UpdateClientPayload } from '~/utils/api/types'
import { US_STATES } from '~/utils/us-states'

const route = useRoute()
const api = useApi()
const auth = useAuthStore()
const client = ref<Client | null>(null)
const tab = ref('Overview')
const summary = ref('')
const tabs = computed(() => ['Overview', ...(auth.hasPermission('orders.read') ? ['Orders'] : []), 'Addresses',
  ...(client.value?.type==='BUSINESS' && auth.hasPermission('pricing.read') ? ['Pricing'] : []),
  ...(auth.hasPermission('audit.read') ? ['Activity'] : [])])
watch(tabs, values=>{ if (!values.includes(tab.value)) tab.value='Overview' })
const operations = ref<{confirmDiscard: () => boolean | Promise<boolean>} | null>(null)
const editing = ref(false)
const resetPassword = ref(false)
const initialAddress = ref({ streetAddress: '', unit: '', city: '', state: '', zipCode: '' })
function rememberAddress() {
  initialAddress.value = {
    streetAddress: form.streetAddress || '',
    unit: form.unit || '',
    city: form.city || '',
    state: form.state || '',
    zipCode: form.zipCode || '',
  }
}
const canUpdate = computed(() => auth.hasPermission('clients.update'))
const addressLines = computed(() => {
  const c = client.value
  if (!c) return []
  const street = c.streetAddress || c.address || ''
  const unit = c.unit && !street.toLocaleLowerCase().includes(c.unit.toLocaleLowerCase()) ? c.unit : ''
  const locality = [c.city, [c.state, c.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return [street, unit, locality].filter(Boolean)
})
const { setError, setSuccess, clear } = useFlash()

const id = computed(() => String(route.params.id))
const loading = ref(true)
const saving = ref(false)

const form = reactive<UpdateClientPayload & { password: string }>({
  type: 'RETAIL',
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
  internalNote: '',
  password: '',
})

const baseline = ref('')
const discard = useUnsavedChanges(() => (editing.value || resetPassword.value) && JSON.stringify(form) !== baseline.value)
function fillForm(record: Client) {
  Object.assign(form, {
    type: record.type,
    name: record.name,
    email: record.email || '',
    phone: record.phone || '',
    companyName: record.companyName || '',
    address: record.address || '',
    streetAddress: record.streetAddress || record.address || '',
    unit: record.unit || '',
    city: record.city || '',
    state: record.state || '',
    zipCode: record.zipCode || '',
    notes: record.notes || '',
    internalNote: record.internalNote || '',
    password: '',
  })
  rememberAddress()
  baseline.value = JSON.stringify(form)
}

async function cancelEdit() {
  if (!await discard()) return
  resetPassword.value = false
  if (client.value) fillForm(client.value)
  editing.value = false
  clear()
}

watch(() => form.type, type => {
  if (type !== 'BUSINESS') form.password = ''
})

async function load() {
  loading.value = true
  try {
    const record = await api.clients.get(id.value)
    client.value = record
    fillForm(record)
  } catch (e) {
    setError(e)
  } finally {
    loading.value = false
  }
}

async function submit() {
  if (saving.value || !canUpdate.value) return
  clear()
  saving.value = true
  try {
    const updated = await api.clients.update(
      id.value,
      resetPassword.value
        ? { password: form.password }
        : {
            type: form.type as ClientType,
            name: form.name,
            email: form.email || null,
            phone: form.phone || null,
            companyName: form.companyName || null,
            ...(form.streetAddress !== initialAddress.value.streetAddress
              ? { streetAddress: form.streetAddress || null }
              : {}),
            ...(form.unit !== initialAddress.value.unit ? { unit: form.unit || null } : {}),
            ...(form.city !== initialAddress.value.city ? { city: form.city || null } : {}),
            ...(form.state !== initialAddress.value.state ? { state: form.state || null } : {}),
            ...(form.zipCode !== initialAddress.value.zipCode ? { zipCode: form.zipCode || null } : {}),
            notes: form.notes || null,
            ...(form.internalNote !== (client.value?.internalNote || '') ? { internalNote: form.internalNote || null } : {}),
            ...(form.type === 'BUSINESS' && form.password ? { password: form.password } : {}),
          },
    )
    const passwordChanged = Boolean(form.password)
    updated.internalNote = form.internalNote
    client.value = updated
    fillForm(updated)
    editing.value = false
    resetPassword.value = false
    setSuccess(passwordChanged ? 'Business account password updated' : 'Customer updated')
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

const deleting = ref(false)

async function removeClient() {
  if (!canUpdate.value || !(await ask(`Permanently delete customer “${form.name}”?`))) return
  clear()
  deleting.value = true
  try {
    await api.clients.remove(id.value)
    setSuccess('Customer deleted')
    await navigateTo('/clients')
  } catch (e) {
    setError(e)
  } finally {
    deleting.value = false
  }
}

onNuxtReady(async () => {
  await load()
  if (route.query.edit === '1' && client.value && canUpdate.value) {
    editing.value = true
    const { edit, ...query } = route.query
    await navigateTo({ path: route.path, query }, { replace: true })
  }
})
const ask = useConfirmation()
</script>

<template>
  <div class="customer-record">
    <AdminPageHeader
      :title="
        editing
          ? 'Edit customer'
          : (client?.type === 'BUSINESS' ? client.companyName || client.name : client?.name) || 'Customer'
      "
    >
      <template #breadcrumb
        ><NuxtLink to="/clients" class="customer-back"
          ><i class="bi bi-arrow-left" aria-hidden="true" /> Customers</NuxtLink
        ></template
      >
      <template #actions
        >
        <RecordStar v-if="client && !editing" resource="clients" :id="client.id" :label="client.companyName || client.name" />
        <AdminActionButton v-if="client?.isActive && client.type === 'BUSINESS' && !editing && auth.hasPermission('orders.create')" :to="'/orders/new?customer=' + client.id" icon="bi-plus-lg">New order</AdminActionButton>
        <AdminActionButton
          v-if="client && !editing && canUpdate"
          variant="primary"
          icon="bi-pencil"
          :disabled="saving"
          @click="async () => {
            if (!await discard() || (operations && !await operations.confirmDiscard())) return
            resetPassword = false
            form.password = ''
            editing = true
          }"
          >Edit customer</AdminActionButton
        ></template
      >
    </AdminPageHeader>
    <FlashAlerts />
    <AdminPageSkeleton v-if="loading" variant="form" />
    <template v-else-if="client">
      <Transition name="customer-view">
        <div v-if="!editing" class="customer-overview">
          <div class="customer-muted">{{ client.type === 'BUSINESS' ? 'Business' : 'Retail' }} · {{ client.isActive ? 'Active' : 'Inactive' }}<span v-if="client.createdAt"> · Customer since {{ formatDateOnly(client.createdAt) }}</span></div>
          <strong v-if="summary" class="customer-summary">{{ summary }}</strong>
          <nav class="customer-tabs" aria-label="Customer sections">
            <button type="button" v-for="name in tabs" :key="name" :aria-current="tab===name?'page':undefined" @click="tab=name">{{ name }}</button>
          </nav>
          <div v-show="tab==='Overview'" class="customer-grid" :class="{ 'with-access': canUpdate }">
            <DetailCard>
              <h2>Contact</h2>
              <dl>
                <div>
                  <dt>{{ client.type === 'BUSINESS' ? 'Contact name' : 'Name' }}</dt>
                  <dd>{{ client.name || 'Not provided' }}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{{ client.phone || 'Not provided' }}<CopyValue v-if="client.phone" :value="client.phone" label="phone" /></dd>
                </div>
              </dl>
            </DetailCard>
            <DetailCard>
              <h2>Delivery address</h2>
              <address v-if="addressLines.length">
                <span v-for="(line, index) in addressLines" :key="index">{{ line }}<CopyValue v-if="index === 0" :value="addressLines.join('\n')" label="address" /></span>
              </address>
              <p v-else class="customer-muted">Not provided</p>
              <div v-if="client.notes">
                <h3>Delivery instructions</h3>
                <p class="customer-preserve">{{ client.notes }}</p>
              </div>
            </DetailCard>
            <DetailCard v-if="canUpdate" class="customer-access">
              <h2>Account access</h2>
              <dl>
                <div>
                  <dt>Login email</dt>
                  <dd>{{ client.email || 'Not provided' }}</dd>
                </div>
              </dl>
              <p class="customer-muted mt-2">{{ client.type !== 'BUSINESS' ? 'Business sign-in only' : !client.isActive ? 'Account inactive' : client.hasPassword ? 'Password set' : 'Password not set' }}</p>
              <button
                v-if="client.type === 'BUSINESS' && !resetPassword"
                type="button"
                class="btn btn-outline-secondary btn-sm mt-3"
                @click="resetPassword = true"
              >
                {{ client.hasPassword ? 'Reset password' : 'Set password' }}
              </button>
              <form v-if="resetPassword" class="password-form" @submit.prevent="submit">
                <CustomerPassword v-model="form.password" :exists="client.hasPassword" required />
                <AdminFormActions
                  :saving="saving"
                  :submit-label="client.hasPassword ? 'Update password' : 'Set password'"
                  @cancel="cancelEdit"
                />
              </form>
            </DetailCard>
          </div>
          <DetailCard v-if="client.internalNote && tab==='Overview'" >
            <h2>Internal note</h2><p class="customer-preserve">{{ client.internalNote }}</p>
          </DetailCard>
          <CustomerActivity v-if="tab==='Activity' && auth.hasPermission('audit.read')" :id="client.id" />
          <CustomerOperations :tab="tab" @summary="summary=$event" ref="operations" :key="client.id" :client="client" />
          <div v-if="canUpdate && tab==='Overview'" class="customer-delete">
            <button
              type="button"
              class="btn btn-outline-danger"
              :disabled="saving || deleting"
              @click="removeClient"
            >
              {{ deleting ? 'Deleting…' : 'Delete customer' }}
            </button>
          </div>
        </div>
        <form v-else class="customer-edit" @submit.prevent="submit">
          <DetailCard>
            <h2>Customer details</h2>
            <div class="customer-fields two">
              <label
                >Customer type<select v-model="form.type" class="form-select">
                  <option value="RETAIL">Retail</option>
                  <option value="BUSINESS">Business</option>
                </select></label
              ><label
                >Company name<input
                  v-model="form.companyName"
                  class="form-control"
                  :required="form.type === 'BUSINESS'" /></label
              ><label
                >{{ form.type === 'BUSINESS' ? 'Contact name' : 'Name'
                }}<input v-model="form.name" class="form-control" required /></label
              ><label>Phone<input v-model="form.phone" class="form-control" /></label>
            </div>
          </DetailCard>
          <DetailCard>
            <h2>Delivery address</h2>
            <div class="customer-fields address">
              <label class="street"
                >Street<input
                  v-model="form.streetAddress"
                  class="form-control"
                  autocomplete="address-line1" /></label
              ><label class="suite"
                >Suite<input v-model="form.unit" class="form-control" autocomplete="address-line2" /></label
              ><label
                >City<input v-model="form.city" class="form-control" autocomplete="address-level2" /></label
              ><label
                >State<select v-model="form.state" class="form-select">
                  <option value="">Select</option>
                  <option v-for="[code, name] in US_STATES" :key="code" :value="code">{{ name }}</option>
                </select></label
              ><label>ZIP<input v-model="form.zipCode" class="form-control" autocomplete="postal-code" /></label
              ><label class="instructions"
                >Delivery instructions<textarea v-model="form.notes" class="form-control" rows="3" />
              </label>
            </div>
          </DetailCard>
          <DetailCard>
            <h2>Account access</h2>
            <div class="customer-fields" :class="{ two: form.type === 'BUSINESS' }">
              <label>Login email
                <input v-model="form.email" type="email" class="form-control" autocomplete="email" placeholder="Optional" />
              </label>
              <CustomerPassword v-if="form.type === 'BUSINESS'" v-model="form.password" :exists="client.hasPassword" />
            </div>
            <p v-if="form.type !== 'BUSINESS'" class="customer-muted">Password sign-in is available for business customers only.</p>
            <p v-else-if="!form.email" class="customer-muted">Add a login email to enable sign-in.</p>
          </DetailCard>
          <DetailCard>
            <label>Internal note<textarea v-model="form.internalNote" maxlength="4000" rows="3" class="form-control" /></label>
            <small class="customer-muted">Visible to your team only</small>
          </DetailCard>
          <AdminActionBar
            ><AdminFormActions
              :saving="saving"
              :disabled="deleting"
              @cancel="cancelEdit"
          /></AdminActionBar>
        </form>
      </Transition>
    </template>
  </div>
</template>

<style>
.customer-tabs { display:flex; gap:4px; overflow:auto; border-bottom:1px solid var(--border) }
.customer-tabs button { font-size:14px; padding:10px 12px; color:var(--text-secondary); background:none; border:0; border-bottom:2px solid transparent }
.customer-tabs button:hover { background:var(--surface-hover) }
.customer-tabs button[aria-current] { border-color:currentColor; color:var(--primary); font-weight:500 }
.customer-summary { font-size:14px; font-weight:500; font-variant-numeric:tabular-nums }

@media (prefers-reduced-motion: no-preference) {
  .customer-record .customer-view-enter-active {
    transition: opacity 160ms ease-out, translate 180ms ease-out;
  }
  .customer-record .customer-view-enter-from {
    opacity: 0;
    translate: 0 5px;
  }
}
.customer-record {
  min-width: 0;
}
.customer-record .customer-back {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 14px;
}
.customer-record .customer-overview,
.customer-record .customer-edit {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.customer-record .customer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.customer-record .customer-grid.with-access {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.customer-record .detail-card h3,
.customer-record .detail-card dt {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 500;
  margin: 0 0 4px;
}
.customer-record .detail-card h3 {
  margin-top: 12px;
}
.customer-record .detail-card dl {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
  margin: 0;
}
.customer-record :is(dd, address, p) {
  margin: 0;
}
.customer-record address span {
  display: block;
}
.customer-record .customer-preserve {
  white-space: pre-wrap;
}
.customer-record .customer-muted {
  color: var(--text-secondary);
}
.customer-record .customer-delete {
  padding-top: 8px;
}
.customer-record .customer-fields {
  max-width: 920px;
  display: grid;
  gap: 16px;
}
.customer-record .customer-fields.two {
  grid-template-columns: 1fr 1fr;
}
.customer-record .customer-fields.address {
  grid-template-columns: 2fr 1fr 1fr;
}
.customer-record .customer-fields .street {
  grid-column: span 2;
}
.customer-record .customer-fields .instructions {
  grid-column: 1/-1;
}
.customer-record label {
  display: grid;
  gap: 8px;
  font-size: 14px;
  font-weight: 500;
  min-width: 0;
}
.customer-record .password-form {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}
@media (max-width: 1050px) {
  .customer-record .customer-grid.with-access {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .customer-record .customer-access {
    grid-column: 1/-1;
  }
}
@media (max-width: 700px) {
  .customer-record
    :is(.customer-grid, .customer-grid.with-access, .customer-fields.two, .customer-fields.address) {
    grid-template-columns: minmax(0, 1fr);
  }
  .customer-record .customer-fields :is(.street, .instructions) {
    grid-column: auto;
  }
}
.customer-record .customer-view-leave-active {
  display: none;
}
</style>
