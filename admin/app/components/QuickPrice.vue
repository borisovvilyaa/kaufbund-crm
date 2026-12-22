<script setup lang="ts">
import type { Product } from '~/utils/api/types'
import { formatMoney } from '~/utils/format'
const props = defineProps<{ product: Product; field: 'retailPrice' | 'businessPrice' }>()
const emit = defineEmits<{ saved: [price: string] }>()
const auth = useAuthStore()
const api = useApi()
const { setError, setSuccess } = useFlash()
const price = computed(() => props.product[props.field])
const editing = ref(false)
const saving = ref(false)
const amount = ref('')
const input = ref<HTMLInputElement>()
async function edit() {
  amount.value = price.value
  editing.value = true
  await nextTick()
  input.value?.select()
}
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const updated = await api.products.update(props.product.id, { [props.field]: amount.value })
    emit('saved', updated[props.field])
    editing.value = false
    setSuccess('Price updated')
  } catch (error) {
    setError(error)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <form v-if="editing" @submit.prevent="save" @click.stop @keydown.stop @keydown.esc="editing = false">
    <input
      ref="input"
      v-model="amount"
      :disabled="saving"
      type="number"
      step=".01"
      min="0"
      required
      aria-label="Price"
    />
    <button :disabled="saving" aria-label="Save price">✓</button>
    <button type="button" :disabled="saving" aria-label="Cancel" @click="editing = false">×</button>
  </form>
  <button
    type="button"
    class="price-button"
    v-else-if="auth.hasPermission('products.update') && auth.hasPermission('pricing.update')"
    :title="'Edit ' + (field === 'retailPrice' ? 'retail' : 'business') + ' price'"
    @click.stop="edit"
  >
    {{ formatMoney(price, product.currency) }}
  </button>
  <template v-else>{{ formatMoney(price, product.currency) }}</template>
</template>
<style scoped>
button,
input {
  background: transparent;
  color: inherit;
  border: 0;
  padding: 2px;
  min-height: 30px;
}
.price-button:hover,
.price-button:focus-visible {
  text-decoration: underline dotted;
  text-underline-offset: 4px;
}
@media (max-width: 760px) {
  form button,
  .price-button {
    min-height: 40px;
  }
  form {
    width: 100%;
  }
}
button:hover {
  background: var(--surface-hover);
}
form {
  display: flex;
}
form button {
  min-width: 25px;
}
input {
  min-width: 0;
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 6px;
}
</style>
