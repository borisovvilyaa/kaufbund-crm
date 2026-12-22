<script setup lang="ts">
const props = defineProps<{ rows: Record<string, unknown>[]; expanded?: boolean }>()
const labels: Record<string, string> = {
  orderNumber: 'Order',
  companyName: 'Company',
  name: 'Name',
  productName: 'Product',
  sku: 'SKU',
  status: 'Status',
  quantity: 'Quantity',
  stockQuantity: 'Available',
  quantityAvailable: 'Available',
  price: 'Price',
  unitPrice: 'Unit price',
  totalAmount: 'Total',
  currency: 'Currency',
}
const columns = computed(() =>
  Object.keys(labels).filter((k) =>
    props.rows.some((row) => row[k] != null && ['number', 'string'].includes(typeof row[k])),
  ),
)
const metric = computed(() =>
  columns.value.find((k) => ['quantity', 'stockQuantity', 'quantityAvailable', 'totalAmount'].includes(k)),
)
const maximum = computed(() => Math.max(1, ...props.rows.map((r) => Number(r[metric.value || '']) || 0)))
const auth = useAuthStore()
function link(row: Record<string, unknown>) {
  const area = row.orderNumber ? 'orders' : row.sku ? 'products' : row.companyName ? 'clients' : ''
  const id = area === 'products' ? (row.productId ?? row.id) : row.id
  return area && auth.hasPermission(area + '.read') && typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)
    ? '/' + area + '/' + id
    : null
}
function exportRows(excel: boolean) {
  const data = [
    columns.value.map((k) => labels[k]),
    ...props.rows.map((r) => columns.value.map((k) => String(r[k] ?? ''))),
  ]
  const xml = (s = '') =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
  const csv = (s = '') => '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
  const content = excel
    ? '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Results"><Table>' +
      data
        .map(
          (row) =>
            '<Row>' +
            row.map((v) => '<Cell><Data ss:Type="String">' + xml(v) + '</Data></Cell>').join('') +
            '</Row>',
        )
        .join('') +
      '</Table></Worksheet></Workbook>'
    : '\uFEFF' + data.map((row) => row.map(csv).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([content], { type: excel ? 'application/xml' : 'text/csv;charset=utf-8' }),
  )
  a.download = 'Kaufbund-results.' + (excel ? 'xml' : 'csv')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
</script>
<template>
  <details v-if="columns.length" class="result-sheet" :open="expanded">
    <summary>{{ rows.length }} {{ rows.length === 1 ? "row" : "rows" }} · Table &amp; export</summary>
    <button type="button" @click="exportRows(false)">CSV</button>
    <button type="button" @click="exportRows(true)">Excel XML</button>
    <div class="table-responsive">
      <table class="table table-sm">
        <thead>
          <tr>
            <th v-for="k in columns" :key="k">{{ labels[k] }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i">
            <td v-for="(k, j) in columns" :key="k">
              <NuxtLink v-if="!j && link(r)" :to="link(r)!">{{ r[k] }}</NuxtLink
              ><template v-else>{{ r[k] }}</template>
              <meter
                v-if="k === metric && Number(r[k]) >= 0"
                :value="Number(r[k])"
                :max="maximum"
                :aria-label="labels[k]"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>
<style scoped>
.result-sheet {
  min-width: 0;
  max-width: 100%;
  font-size: 13px;
  margin: 12px 0;
}
button {
  color: var(--primary);
  background: var(--surface-soft);
  border: none;
  padding: 6px 12px;
  border-radius: 8px;
  margin: 8px 8px 8px 0;
}
td,
th {
  white-space: nowrap;
}
meter {
  display: block;
  width: 70px;
}
</style>
