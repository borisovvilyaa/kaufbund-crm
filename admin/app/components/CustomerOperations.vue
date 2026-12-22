<script setup lang="ts">
import type { Client } from '~/utils/api/types'

import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'

const props = defineProps<{ client: Client; tab:string }>()
const emit = defineEmits<{ summary:[text:string] }>()
const auth = useAuthStore()
const http = useApiClient()
const { setError } = useFlash()
const base = '/operations/clients/' + props.client.id
const edit = auth.hasPermission('clients.update')
const pricing = auth.hasPermission('pricing.read')
const manage = edit && auth.hasPermission('pricing.update') && auth.hasPermission('discounts.configure')
const busy = ref(false)
const addresses = ref<{ id: string; address: string }[]>([])
const rates = ref<
  {
    productId: string
    product: { sku: string; name: string }
    percent: boolean
    amount: string
  }[]
>([])
const address = ref('')
const rate = reactive({ sku: '', amount: '', percent: false })
async function load(scope = '') {
  await Promise.all([
    scope !== 'rates' && http.get<typeof addresses.value>(base + '/addresses').then(data => addresses.value = data),
    pricing && props.client.type === 'BUSINESS' && scope !== 'addresses' &&
      http.get<typeof rates.value>(base + '/rates').then(data => rates.value = data),
  ])
}
async function run(action?: () => Promise<unknown>, scope = '') {
  if (busy.value) return
  busy.value = true
  try {
    await action?.()
    await load(scope)
  } catch (error) {
    setError(error)
  } finally {
    busy.value = false
  }
}
async function remove(path: string) {
  if (await ask('Remove this entry?')) void run(() => http.delete(base + path), path.startsWith('/rates/') ? 'rates' : 'addresses')
}
onMounted(() => run())
const ask = useConfirmation()
const addingAddress = ref(false)
const addingRate = ref(false)
const confirmDiscard = useUnsavedChanges(() => !!(address.value || rate.sku || rate.amount || rate.percent))
defineExpose({ confirmDiscard })
async function addAddress() {
  await http.post(base + '/addresses', { address: address.value })
  address.value = ''
  addingAddress.value = false
}
async function addRate() {
  await http.post(base + '/rates', { ...rate })
  Object.assign(rate, { sku: '', amount: '', percent: false })
  addingRate.value = false
}
</script>
<template>
  <AdminContentSkeleton
    v-if="['Pricing','Addresses'].includes(tab) && busy && !addresses.length && !rates.length"
    label="Loading customer details"
    :rows="2"
  />
  <CustomerHistory v-if="auth.hasPermission('orders.read')" :client="client" :visible="tab==='Orders'" @summary="emit('summary',$event)" />
  <div v-show="['Addresses','Pricing'].includes(tab)" class="options">
    <DetailCard v-show="tab==='Addresses'" >
      <header>
        <h2>Other delivery addresses</h2>
        <button
          v-if="edit && !addingAddress"
          class="btn btn-sm btn-outline-secondary"
          @click="addingAddress = true"
        >
          Add address
        </button>
      </header>
      <div v-for="item in addresses" :key="item.id" class="record-line">
        <address>{{ item.address }}<CopyValue :value="item.address" label="address" /></address>
        <button
          v-if="edit"
          class="btn btn-sm btn-outline-secondary"
          :disabled="busy"
          @click="remove('/addresses/' + item.id)"
        >
          Remove
        </button>
      </div>
      <p v-if="!addresses.length && !addingAddress" class="customer-muted">No additional addresses.</p>
      <form v-if="addingAddress && edit" @submit.prevent="run(addAddress, 'addresses')">
        <label
          >Delivery address<textarea
            v-model="address"
            required
            maxlength="500"
            class="form-control"
            rows="3"
          />
        </label>
        <div class="d-flex gap-2 flex-wrap">
          <AdminActionButton data-form-cancel
            :disabled="busy"
            @click="() => {
              addingAddress = false
              address = ''
            }"
            >Cancel</AdminActionButton
          >
          <AdminActionButton data-form-save type="submit" variant="primary" :disabled="busy || !address.trim()"
            >Save address</AdminActionButton
          >
        </div>
      </form>
    </DetailCard>
    <DetailCard v-if="pricing && client.type === 'BUSINESS'" v-show="tab==='Pricing'" >
      <header>
        <h2>Customer pricing</h2>
        <button
          v-if="manage && !addingRate"
          class="btn btn-sm btn-outline-secondary"
          @click="addingRate = true"
        >
          Add rate
        </button>
      </header>
      <div v-for="row in rates" :key="row.productId" class="record-line">
        <div>
          {{ row.product.name
          }}<small>{{ row.product.sku }} · {{ row.amount }}{{ row.percent ? '% off' : ' per unit' }}</small>
        </div>
        <button
          v-if="manage"
          class="btn btn-sm btn-outline-secondary"
          :disabled="busy"
          @click="remove('/rates/' + row.productId)"
        >
          Remove
        </button>
      </div>
      <p v-if="!rates.length && !addingRate" class="customer-muted">Standard business pricing applies.</p>
      <form v-if="manage && addingRate" @submit.prevent="run(addRate, 'rates')">
        <div class="rate-fields">
          <ProductSearchSelect v-model="rate.sku" />
          <label
            >Rate type<select v-model="rate.percent" class="form-select">
              <option :value="false">Unit price</option>
              <option :value="true">Discount (%)</option>
            </select></label
          >
          <label
            >Amount<input v-model="rate.amount" class="form-control" inputmode="decimal" required
          /></label>
        </div>
        <div class="d-flex gap-2 flex-wrap">
          <AdminActionButton data-form-cancel
            :disabled="busy"
            @click="() => {
              addingRate = false
              Object.assign(rate, { sku: '', amount: '', percent: false })
            }"
            >Cancel</AdminActionButton
          >
          <AdminActionButton data-form-save type="submit" variant="primary" :disabled="busy || !rate.sku">Save rate</AdminActionButton>
        </div>
      </form>
    </DetailCard>
  </div>
</template>
<style scoped>
.options {display:grid;gap:16px}
.options {
  grid-template-columns:minmax(0,1fr);
}
address {
  white-space: pre-line;
}
form,
.rate-fields {
  display: grid;
  gap: 12px;
}
.rate-fields {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
}
</style>
