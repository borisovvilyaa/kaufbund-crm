<script setup lang="ts">
import { formatMoney } from '~/utils/format'
import {
  offsetDate,
  summarize,
  downloadSales,
  type SalesReport,
} from '~/utils/salesReport'

definePageMeta({
  title: 'Analytics',
  middleware: () => {
    if (!useAuthStore().hasPermission('orders.read')) return navigateTo('/')
  },
})
const http = useApiClient()
const from = ref(''),
  to = ref(''),
  error = ref(''),
  loading = ref(false)
const data = shallowRef<SalesReport>()
const currency = ref(''),
  group = ref(''),
  page = ref(0)
const report = computed(() =>
  data.value?.reports.find((item) => item.currency === currency.value),
)
const days = computed(
  () => (Date.parse(to.value) - Date.parse(from.value)) / 86400000 + 1,
)
const valid = computed(() => days.value >= 1 && days.value <= 366)
async function load() {
  if (!valid.value || loading.value) return
  loading.value = true
  error.value = ''
  data.value = undefined
  try {
    const result = await http.get<SalesReport>('/operations/analytics', {
      from: from.value,
      to: to.value,
    })
    data.value = result
    if (!result.reports.some((r) => r.currency === currency.value))
      currency.value = result.reports[0]!.currency
    if (!result.groups.includes(group.value))
      group.value = result.groups[0] ?? ''
    page.value = 0
  } catch {
    error.value = 'Sales data is unavailable. Please try again.'
  } finally {
    loading.value = false
  }
}
function preset(n: number) {
  to.value = new Date().toISOString().slice(0, 10)
  from.value = offsetDate(to.value, 1 - n)
  void load()
}
onMounted(() => preset(30))
const daily = computed(
  () => report.value?.rows.filter((r) => r.section === 'Daily') ?? [],
)
const current = computed(() =>
  summarize(daily.value.filter((r) => r.label >= data.value!.from)),
)
const prior = computed(() =>
  summarize(daily.value.filter((r) => r.label < data.value!.from)),
)
const metrics = [
  ['revenue', 'Revenue'],
  ['orders', 'Completed orders'],
  ['average', 'Average order'],
  ['units', 'Units sold'],
] as const
function display(key: string, n: number) {
  return ['average', 'revenue'].includes(key)
    ? formatMoney(n, currency.value)
    : n.toLocaleString('en-US')
}
function change(n: number, p: number) {
  if (!p) return n ? 'New' : 'No change'
  return ((n - p) / p).toLocaleString('en-US', {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  })
}
const chart = computed(() => {
  if (!data.value) return []
  const { from, to, previous } = data.value
  const length = (Date.parse(to) - Date.parse(from)) / 86400000 + 1
  const span = Math.ceil(length / 31)
  const values = new Map(
    daily.value.map((row) => [row.label, Number(row.revenue)]),
  )
  function bucket(date: string, i: number) {
    const count = Math.min(span, length - i)
    const start = offsetDate(date, i)
    const label =
      count === 1 ? start : start + ' – ' + offsetDate(start, count - 1)
    let amount = 0
    for (let j = 0; j < count; j++)
      amount += values.get(offsetDate(start, j)) ?? 0
    return { amount, label }
  }
  return Array.from(
    { length: Math.ceil(length / span) },
    (_, i) => [bucket(from, i * span), bucket(previous, i * span)] as const,
  )
})
const max = computed(() =>
  Math.max(1, ...chart.value.flat().map((b) => b.amount)),
)
const rows = computed(
  () =>
    report.value?.rows
      .filter((r) => r.section === group.value)
      .sort((a, b) => Number(b.revenue) - Number(a.revenue)) ?? [],
)
const turnover = computed(() => data.value?.stock && group.value === 'Products')
watch([group, currency], () => {
  page.value = 0
})
const size = 20
const printing = ref(false)
const beforePrint = () => {
  printing.value = true
}
const afterPrint = () => {
  printing.value = false
}
onMounted(() => {
  window.addEventListener('beforeprint', beforePrint)
  window.addEventListener('afterprint', afterPrint)
})
onUnmounted(() => {
  window.removeEventListener('beforeprint', beforePrint)
  window.removeEventListener('afterprint', afterPrint)
})
const visibleRows = computed(() =>
  printing.value
    ? rows.value
    : rows.value.slice(page.value * size, (page.value + 1) * size),
)
async function printReport() {
  beforePrint()
  await nextTick()
  window.print()
}
useAiPageContext(() => ({
  filters: data.value
    ? 'Completed orders created ' +
      data.value.from +
      ' to ' +
      data.value.to +
      ' UTC, ' +
      current.value.orders +
      ' orders, ' +
      current.value.units +
      ' units, revenue ' +
      currency.value +
      ' ' +
      current.value.revenue
    : undefined,
}))
</script>
<template>
  <div class="analytics">
    <AdminPageHeader
      title="Analytics"
      description="Completed orders by creation date · UTC"
    >
      <template v-if="report && data" #actions>
        <button
          class="btn btn-outline-secondary"
          @click="downloadSales(data, report)"
        >
          <i class="bi bi-download" /> Export Excel
        </button>
        <button class="btn btn-outline-secondary" @click="printReport">
          <i class="bi bi-printer" /> Print / PDF
        </button>
      </template>
    </AdminPageHeader>
    <form @submit.prevent="load">
      <fieldset :disabled="loading">
        <button
          v-for="n in [7, 30, 90]"
          :key="n"
          type="button"
          class="btn btn-outline-secondary"
          @click="preset(n)"
        >
          {{ n }} days
        </button>
        <label>From <input v-model="from" required type="date" /></label>
        <label>To <input v-model="to" required type="date" /></label>
        <button class="btn btn-dark" :disabled="!valid">Apply</button>
        <select
          v-if="data && data.reports.length > 1"
          v-model="currency"
          aria-label="Currency"
        >
          <option v-for="r in data.reports" :key="r.currency">
            {{ r.currency }}
          </option>
        </select>
      </fieldset>
      <small v-if="!loading && !valid" role="alert"
        >Select a range of 1 to 366 days.</small
      >
    </form>
    <AdminContentSkeleton
      v-if="loading"
      label="Loading sales"
      variant="workspace"
    />
    <div v-else-if="error" role="alert">
      {{ error }}
      <button class="btn btn-outline-secondary" @click="load">Retry</button>
    </div>
    <template v-else-if="report && data">
      <div class="period">
        {{ data.from }} – {{ data.to }} · {{ currency }}
        <span
          >compared with {{ data.previous }} –
          {{ offsetDate(data.from, -1) }}</span
        >
      </div>
      <div class="metrics">
        <section v-for="[key, title] in metrics" :key="key">
          <h2>{{ title }}</h2>
          <strong>{{ display(key, current[key]) }}</strong>
          <small
            >{{ change(current[key], prior[key]) }} · Previous
            {{ display(key, prior[key]) }}</small
          >
        </section>
      </div>
      <div class="overview">
        <section class="trend">
          <header>
            <h2>Revenue</h2>
            <small
              ><span class="key">Selected</span>
              <span class="key">Previous</span></small
            >
          </header>
          <div v-if="current.orders || prior.orders" class="plot">
            <div
              v-for="pair in chart"
              :key="pair[0].label"
              class="pair"
              tabindex="0"
              :aria-label="
                pair
                  .map((b) => b.label + ' ' + formatMoney(b.amount, currency))
                  .join(', ')
              "
            >
              <div
                v-for="b in pair"
                :key="b.label"
                class="bar"
                :style="{ height: (b.amount / max) * 100 + '%' }"
              />
              <div class="tip">
                <div v-for="b in pair" :key="b.label">
                  {{ b.label }} · {{ formatMoney(b.amount, currency) }}
                </div>
              </div>
            </div>
          </div>
          <p v-else>No completed orders in either period.</p>
          <header>
            <small>{{ data.from }}</small
            ><small>{{ data.to }}</small>
          </header>
        </section>
        <section v-if="data.groups.includes('Customers')" class="retention">
          <h2>Customer retention</h2>
          <template v-if="report.retention?.previous">
            <strong>{{
              (
                report.retention.returning / report.retention.previous
              ).toLocaleString('en-US', {
                style: 'percent',
                maximumFractionDigits: 1,
              })
            }}</strong>
            <p>
              {{ report.retention.returning }} of
              {{ report.retention.previous }} customers from the previous period
              ordered again.
            </p>
          </template>
          <p v-else>
            No customers with completed orders in the previous period.
          </p>
        </section>
      </div>
      <section v-if="group">
        <header>
          <h2>Sales breakdown · {{ group }}</h2>
          <div class="controls">
            <button
              v-for="g in data.groups"
              :key="g"
              class="btn btn-outline-secondary"
              :aria-pressed="group === g"
              @click="group = g"
            >
              {{ g }}
            </button>
          </div>
        </header>
        <p v-if="!rows.length">No completed orders for this period.</p>
        <template v-else>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>{{ group }}</th>
                  <th>Orders</th>
                  <th>Units</th>
                  <th v-if="turnover">Turnover</th>
                  <th>Revenue</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in visibleRows" :key="i">
                  <td>
                    {{ row.label }}<small v-if="row.sku">{{ row.sku }}</small>
                  </td>
                  <td data-label="Orders">{{ row.orders }}</td>
                  <td data-label="Units">{{ row.units }}</td>
                  <td data-label="Turnover" v-if="turnover">
                    {{ row.turnover === null ? '—' : row.turnover + '×' }}
                  </td>
                  <td data-label="Revenue">
                    {{ formatMoney(row.revenue, currency) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <small v-if="turnover"
            >Turnover uses units sold divided by average opening and closing
            stock. A dash means the recorded balances are missing or average
            zero.</small
          >
          <small v-if="group === 'Employees'"
            >Sales are attributed to the order creator.</small
          >
          <small v-if="group === 'Brands'"
            >Brands reflect the current catalog.</small
          >
          <footer v-if="rows.length > size">
            <button
              class="btn btn-outline-secondary"
              :disabled="!page"
              @click="page--"
            >
              Previous</button
            >{{ page + 1 }} / {{ Math.ceil(rows.length / size)
            }}<button
              class="btn btn-outline-secondary"
              :disabled="(page + 1) * size >= rows.length"
              @click="page++"
            >
              Next
            </button>
          </footer>
        </template>
      </section>
    </template>
  </div>
</template>
<style scoped>
.analytics {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  font-variant-numeric: tabular-nums;
}
fieldset,
header,
.controls,
footer,
label,
.period {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
fieldset {
  padding: 0;
  margin: 0;
  border: none;
  min-width: 0;
}
label {
  margin: 0 0 0 6px;
}
input,
select {
  height: 40px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: inherit;
}
.period,
fieldset,
small,
p {
  font-size: 13px;
}
.period span,
small,
p,
th,
label,
.metrics h2 {
  color: var(--text-secondary);
}
.metrics,
.overview {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.overview {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
}
section {
  padding: 20px;
  background: var(--surface);
  border-radius: var(--radius-panel);
  min-width: 0;
}
header {
  justify-content: space-between;
}
h2 {
  font-size: 18px;
  font-weight: 500;
  margin: 0;
}
.metrics h2 {
  font-size: 14px;
}
strong {
  font-size: clamp(23px, 2vw, 34px);
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: -0.04em;
  display: block;
  margin: 12px 0;
  overflow-wrap: anywhere;
}
.trend:only-child {
  grid-column: 1/-1;
}
.plot {
  display: flex;
  height: 150px;
  position: relative;
  margin: 16px 0 8px;
  border-bottom: 1px solid var(--border);
  print-color-adjust: exact;
}
.pair {
  flex: 1;
  display: flex;
  align-items: end;
  justify-content: center;
  gap: 4%;
}
.bar {
  width: 37%;
  max-width: 38px;
  background: var(--charcoal);
  border-radius: 3px 3px 0 0;
}
.key::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin: 0 6px 0 10px;
  background: var(--charcoal);
}
.key + .key::before,
.bar + .bar {
  background: var(--border-strong);
}
.tip {
  display: none;
  position: absolute;
  top: 0;
  left: 0;
  max-width: 100%;
  padding: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 12px;
  pointer-events: none;
}
.pair:hover .tip,
.pair:focus-visible .tip {
  display: block;
}
.pair:focus-visible {
  outline: 2px solid var(--focus-ring);
}
.controls [aria-pressed='true'] {
  background: var(--surface-active);
  color: var(--charcoal);
}
.scroll {
  overflow: auto;
  margin: 12px 0;
}
table {
  width: 100%;
  font-size: 14px;
}
td,
th {
  text-align: right;
  white-space: nowrap;
  padding: 12px 8px;
  border-bottom: 1px solid var(--border);
}
th {
  font-size: 13px;
  font-weight: 500;
}
td:first-child,
th:first-child {
  text-align: left;
  padding-left: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  min-width: 150px;
}
td:last-child {
  font-weight: 500;
}
td small {
  display: block;
}
footer {
  justify-content: end;
  margin-top: 12px;
}
@media (max-width: 1100px) {
  .metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 760px) {
  .overview {
    grid-template-columns: 100%;
  }
  section {
    padding: 14px;
  }
  .metrics {
    gap: 8px;
  }
  label {
    margin: 0;
  }
  fieldset {
    gap: 6px;
  }
  .controls .btn {
    font-size: 12px;
    padding-inline: 8px;
  }
}
@media (max-width: 480px) {
  .metrics {
    grid-template-columns: 100%;
  }
  strong {
    margin: 6px 0;
  }
}
@media screen and (max-width: 640px) {
  table,
  tbody {
    display: block;
  }
  thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  tbody tr {
    display: flex;
    align-items: start;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 0;
    border-bottom: 1px solid var(--border);
  }
  td {
    border: 0;
    padding: 0;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
    min-width: 0;
    font-size: 13px;
  }
  td:first-child {
    width: 100%;
    font-size: 14px;
    font-weight: 500;
  }
  td[data-label]::before {
    content: attr(data-label);
    display: block;
    font-size: 12px;
    color: var(--text-secondary);
    font-weight: 400;
  }
  td:last-child {
    margin-left: auto;
    text-align: right;
  }
}
@media print {
  :global(
    .admin-shell:has(.analytics)
      :is(.admin-sidebar, .admin-topbar, .admin-page-actions)
  ),
  form,
  .controls,
  footer {
    display: none !important;
  }
  :global(.admin-shell:has(.analytics)),
  :global(.admin-main:has(.analytics)),
  .analytics,
  .scroll {
    display: block !important;
    overflow: visible !important;
    height: auto !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  tr,
  .overview,
  .metrics {
    break-inside: avoid;
  }
}
</style>
