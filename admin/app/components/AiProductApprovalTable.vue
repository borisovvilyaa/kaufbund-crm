<script setup lang="ts">
type Row = Record<string, unknown>
const props = defineProps<{ items: Row[] }>()
const expanded = ref(new Set<number>())
function toggle(index: number) {
  if (expanded.value.has(index)) expanded.value.delete(index)
  else expanded.value.add(index)
}
function cents(value: unknown) {
  if (value == null || !/^\d{1,10}(\.\d{1,2})?$/.test(String(value))) return null
  return BigInt(Math.round(Number(value) * 100))
}
function amount(value: bigint | null) {
  return value == null ? '—' : String(value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}
const rows = computed(() => props.items.map(item => {
  const cost = cents(item.purchasePrice)
  const qty = Number(item.initialQuantity ?? 0)
  return {
    item, qty, unit: String(item.unit || 'pcs'), currency: String(item.currency || ''),
    total: cost == null ? null : cost * BigInt(qty),
  }
}))
const totals = computed(() => {
  const units = new Map<string, number>()
  const sums = new Map<string, bigint>()
  let missing = 0
  for (const { qty, unit, currency, total } of rows.value) {
    units.set(unit, (units.get(unit) ?? 0) + qty)
    if (total == null || !currency) missing++
    else sums.set(currency, (sums.get(currency) ?? 0n) + total)
  }
  return { units, sums, missing }
})
</script>

<template>
  <div class="receipt">
    <div class="scroll" tabindex="0" role="region" aria-label="Products to add">
      <table>
        <thead><tr>
          <th>Product / SKU</th><th>Qty</th><th>Weight</th><th>Purchase</th><th>Business</th><th>Retail</th><th>Cost total</th>
        </tr></thead>
        <tbody v-for="({ item, qty, unit, currency, total }, i) in rows" :key="i">
          <tr>
            <th scope="row">
              <button type="button" :aria-expanded="expanded.has(i)" @click="toggle(i)">
                <i class="bi" :class="expanded.has(i) ? 'bi-chevron-down' : 'bi-chevron-right'" aria-hidden="true" />
                <span>{{ item.name }}<small>{{ item.sku || 'Auto SKU' }} · {{ currency || 'Default currency' }}</small></span>
              </button>
            </th>
            <td>{{ qty }} {{ unit }}</td>
            <td>{{ item.weightGrams ? item.weightGrams + ' g' : '—' }}</td>
            <td>{{ amount(cents(item.purchasePrice)) }}</td>
            <td>{{ item.businessPrice }}</td><td>{{ item.retailPrice }}</td>
            <td><strong>{{ amount(total) }}</strong></td>
          </tr>
          <tr v-if="expanded.has(i)" class="details">
            <td colspan="7">
              <dl>
                <dt>Category</dt><dd>{{ item.category || item.categoryId || 'Unassigned' }}</dd>
                <template v-if="item.categoryNote"><dt>Note</dt><dd>{{ item.categoryNote }}</dd></template>
                <dt>Brand</dt><dd>{{ item.brand || item.brandId || '—' }}</dd>
                <dt>Barcode</dt><dd>{{ item.barcode || '—' }}</dd>
                <dt>Slug</dt><dd>{{ item.slug || 'Auto' }}</dd>
                <dt>Description</dt><dd>{{ item.description || '—' }}</dd>
              </dl>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer>
      <span v-for="[unit, qty] in totals.units" :key="unit">{{ qty }} {{ unit }}</span>
      <strong>{{ totals.missing ? 'Known cost' : 'Total cost' }}
        <span v-for="[currency, sum] in totals.sums" :key="currency">{{ currency }} {{ amount(sum) }}</span>
        <span v-if="!totals.sums.size">—</span>
      </strong>
      <small v-if="totals.missing">Excluded from cost total due to missing price or currency ({{ totals.missing }})</small>
    </footer>
  </div>
</template>

<style scoped>
.receipt { border:1px solid var(--admin-border,#e3e4e8); border-radius:12px; overflow:hidden; font-size:.8rem; font-variant-numeric:tabular-nums }
.scroll { overflow:auto }
table { width:100%; border-collapse:collapse; color:inherit; font-size:inherit }
th,td { padding:8px; text-align:right; white-space:nowrap; border-bottom:1px solid var(--admin-border,#e3e4e8) }
th:first-child { text-align:left; min-width:185px; white-space:normal }
thead,footer,.details,tbody:hover { background:var(--admin-surface-muted,#f6f7f9) }
thead th,dt,small { font-size:.73rem; color:var(--admin-muted,#686d78); font-weight:500 }
button { display:flex; align-items:center; gap:8px; text-align:left; padding:0; border:0; background:none; color:inherit; font:inherit; cursor:pointer; overflow-wrap:anywhere; width:100% }
small { display:block; margin-top:2px }
dl { display:grid; grid-template-columns:auto 1fr; text-align:left; gap:4px 14px; white-space:normal; margin:4px 20px; overflow-wrap:anywhere }
dd { margin:0 }
footer { display:flex; flex-wrap:wrap; gap:6px 12px; align-items:center; padding:12px }
footer strong { margin-left:auto; display:flex; flex-wrap:wrap; gap:8px }
footer small { width:100% }
</style>
