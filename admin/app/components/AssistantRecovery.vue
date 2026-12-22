<script setup lang="ts">
import type { AiV2RunView, Order } from '~/utils/api/types'
import { formatMoney } from '~/utils/format'

const props = defineProps<{ run: AiV2RunView }>()
const auth = useAuthStore()
const api = useApi()
const search = ref('')
const orders = ref<Order[]>([])
const busy = ref(false)
const notice = ref('')
const unknown = computed(
  () =>
    props.run.status === 'OUTCOME_UNKNOWN' ||
    props.run.errorCode === 'AI_PROVIDER_OUTCOME_UNKNOWN',
)
const reasons: Record<string, string> = {
  AI_PROVIDER_PAYLOADS_NOT_APPROVED:
    'Data sharing is disabled. Your request was not sent to OpenAI.',
  AI_PROVIDER_CONFIGURATION:
    'OpenAI is not configured. Your request was not sent.',
  AI_PROVIDER_CREDITS_EXHAUSTED: 'OpenAI has reached its quota.',
  AI_FINANCIAL_LIMIT: 'The spending limit was reached.',
  AI_TOOL_FAILURE: 'I couldn’t verify the final result with the CRM.',
  AI_AUTHORIZATION: 'Your current access does not allow this request.',
}
async function findOrders() {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  orders.value = []
  try {
    orders.value = (
      await api.orders.list({
        search: search.value.trim() || undefined,
        limit: 5,
      })
    ).data
    if (!orders.value.length)
      notice.value =
        'No matching orders. Try the customer name or order number.'
  } catch {
    notice.value = 'Search is unavailable. Open Orders to check the record.'
  } finally {
    busy.value = false
  }
}
async function download(id: string) {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  try {
    await api.orders.downloadInvoice(id)
  } catch {
    notice.value = 'Open the order to try downloading the invoice again.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="recovery" aria-label="CRM options">
    <strong>Kaufbund · CRM</strong>
    <p role="status">
      {{
        unknown
          ? 'I can’t confirm the outcome. Check the record before repeating any action.'
          : reasons[run.errorCode || ''] ||
            'I couldn’t finish this request. Check the relevant record before retrying.'
      }}
    </p>
    <form v-if="auth.hasPermission('orders.read')" @submit.prevent="findOrders">
      <label
        >Find an order or download its invoice
        <input
          v-model="search"
          class="form-control"
          placeholder="Customer or order number"
          maxlength="80"
        />
      </label>
      <button class="btn btn-outline-secondary" :disabled="busy">
        {{ search.trim() ? 'Search orders' : 'Recent orders' }}
      </button>
    </form>
    <p v-if="notice" role="status">{{ notice }}</p>
    <div v-for="order in orders" :key="order.id" class="result">
      <NuxtLink :to="'/orders/' + order.id"
        >{{ order.orderNumber }} ·
        {{ order.client?.companyName || order.client?.name }} ·
        {{ order.status }} ·
        {{
          formatMoney(
            order.totalAmount ?? order.total ?? order.subtotal,
            order.currency,
          )
        }}</NuxtLink
      >
      <button
        class="btn btn-sm btn-outline-secondary"
        :disabled="busy"
        @click="download(order.id)"
      >
        {{ order.status === 'DRAFT' ? 'Draft PDF' : 'Invoice PDF' }}
      </button>
    </div>
    <nav>
      <NuxtLink v-if="auth.hasPermission('orders.read')" to="/orders"
        >Orders</NuxtLink
      >
      <NuxtLink v-if="auth.hasPermission('clients.read')" to="/clients"
        >Customers</NuxtLink
      >
      <NuxtLink v-if="auth.hasPermission('products.read')" to="/products"
        >Products</NuxtLink
      >
      <NuxtLink v-if="auth.hasPermission('inventory.read')" to="/inventory"
        >Inventory</NuxtLink
      >
      <button
        v-if="!unknown"
        class="btn btn-sm btn-outline-secondary"
        @click="$emit('restore')"
      >
        Restore question
      </button>
    </nav>
  </section>
</template>
<style scoped>
.recovery {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  font-size: 14px;
  min-width: 0;
}
p {
  margin: 0;
}
form,
nav,
.result {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
form {
  align-items: end;
}
label,
.result a {
  flex: 1 1 190px;
  min-width: 0;
  overflow-wrap: anywhere;
}
input {
  margin-top: 6px;
}
.result {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
</style>
