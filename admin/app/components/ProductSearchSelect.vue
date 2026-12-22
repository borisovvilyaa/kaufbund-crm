<script setup lang="ts">
type Option = { sku: string; name: string }
const sku = defineModel<string>({ required: true })
const api = useApi()
const allowed = useAuthStore().hasPermission('products.read')
const list = useId()
const input = ref<HTMLInputElement>()
const menu = ref<HTMLElement>()
const query = ref('')
const selected = ref<Option>()
const options = ref<Option[]>([])
const open = ref(false)
const active = ref(-1)
const busy = ref(false)
const failed = ref(false)
let page = 0
let more = false
let generation = 0

async function load() {
  const request = generation
  busy.value = true
  failed.value = false
  try {
    const result = await api.products.list({
      search: query.value.trim() || undefined, page: page + 1, limit: 25,
      sortBy: 'name', sortOrder: 'asc',
    })
    if (request !== generation) return
    options.value.push(...result.data)
    page++
    more = page < result.meta.totalPages
  } catch {
    if (request === generation) failed.value = true
  } finally {
    if (request === generation) {
      busy.value = false
      if (page === 1 && !failed.value) nextTick(() => menu.value?.scrollIntoView({ block: 'nearest' }))
    }
  }
}

watch([open, query], ([show, text], _, cleanup) => {
  generation++
  active.value = -1
  options.value = []
  page = 0
  more = false
  failed.value = false
  if (!show) return
  busy.value = true
  const timer = setTimeout(load, text ? 200 : 0)
  cleanup(() => clearTimeout(timer))
}, { flush: 'sync' })

function show() {
  if (open.value) return
  open.value = true
  nextTick(() => input.value?.select())
}
function search(event: Event) {
  selected.value = undefined
  sku.value = ''
  query.value = (event.target as HTMLInputElement).value
  open.value = true
}
function choose(product: Option) {
  selected.value = product
  sku.value = product.sku
  open.value = false
  query.value = ''
}
function scroll() {
  const el = menu.value
  if (el && more && !busy.value && !failed.value && el.scrollTop + el.clientHeight >= el.scrollHeight - 60) void load()
}
function key(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    open.value = false
  } else if (event.key === 'Enter' && open.value) {
    event.preventDefault()
    const item = options.value[active.value] ?? (options.value.length === 1 ? options.value[0] : undefined)
    if (item) choose(item)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    show()
    active.value = Math.min(options.value.length - 1, Math.max(0, active.value + (event.key === 'ArrowDown' ? 1 : -1)))
    nextTick(() => document.getElementById(list + '-' + active.value)?.scrollIntoView({block:'nearest'}))
  }
}
</script>

<template>
  <label v-if="!allowed">SKU<input v-model.trim="sku" class="form-control" required /></label>
  <div v-else class="picker">
    <label :for="list + '-input'">Product</label>
    <div class="field">
      <input :id="list + '-input'" ref="input" class="form-control" role="combobox" autocomplete="off"
        aria-autocomplete="list" :aria-expanded="open" :aria-controls="list"
        :aria-activedescendant="active >= 0 ? list + '-' + active : undefined"
        :value="selected ? selected.name + ' · ' + selected.sku : query"
        placeholder="Product name or SKU" required @focus="show" @click="show" @input="search"
        @blur="open = false" @keydown="key" />
      <i class="bi bi-chevron-down" aria-hidden="true" />
      <div v-show="open" :id="list" ref="menu" class="choices" role="listbox" aria-label="Products"
        @mousedown.prevent @scroll="scroll">
        <div v-for="(product,index) in options" :id="list + '-' + index" :key="product.sku"
          role="option" :aria-selected="product.sku === sku" :class="{active:index === active}"
          @click="choose(product)">
          {{ product.name }}<small>{{ product.sku }}</small>
        </div>
        <div v-if="busy" role="status">Loading products…</div>
        <div v-else-if="failed" role="status">Could not load products. Reopen to retry.</div>
        <div v-else-if="!options.length" role="status">No matching products.</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker { min-width:0; display:grid; gap:8px; align-content:start }
.field { position:relative; min-width:0 }
.field input { padding-right:34px; text-overflow:ellipsis }
.field i { position:absolute; right:12px; top:50%; transform:translateY(-50%); pointer-events:none; color:var(--text-secondary) }
.choices { position:absolute; z-index:20; top:calc(100% + 4px); left:0; width:max(100%, min(340px, 76vw)); max-height:min(260px, 40dvh); overflow:auto; overscroll-behavior:contain; background:var(--surface); color:var(--primary); border:1px solid var(--border); border-radius:10px; padding:4px; box-shadow:0 6px 20px #0001 }
.choices > div { padding:9px 12px; border-radius:6px; overflow-wrap:anywhere }
[role=option] { cursor:pointer }
[role=option]:hover, .active, [aria-selected=true] { background:var(--surface-hover) }
small { display:block; margin-top:2px; color:var(--text-secondary) }
@media(max-width:700px) { .picker { grid-column:1/-1 } .choices { width:100% } }
</style>
