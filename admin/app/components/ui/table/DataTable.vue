<script setup lang="ts" generic="T extends { id: string }">
import AdminDrawer from '~/components/ui/drawer/AdminDrawer.vue'
import { floatingPanelPosition } from '~/utils/floating-panel'
import type { DataTableColumn, DataTableDensity } from '~/types/data-table'
import type { PaginatedMeta } from '~/utils/api/types'
import DataTableSkeleton from '~/components/ui/table/DataTableSkeleton.vue'
import DataTableEmptyState from '~/components/ui/table/DataTableEmptyState.vue'
import DataTablePagination from '~/components/ui/table/DataTablePagination.vue'

defineSlots<{
  [key: `cell-${string}`]: (props: { row: T; value: unknown }) => unknown
  toolbar?: () => unknown
  bulk?: () => unknown
  emptyAction?: () => unknown
  actions?: (props: { row: T }) => unknown
}>()

const props = withDefaults(defineProps<{
  columns: DataTableColumn<T>[]
  rows: T[]
  meta?: PaginatedMeta | null
  loading?: boolean
  error?: string | null
  density?: DataTableDensity
  tableId?: string
  actionsWidth?: number
  selectable?: boolean
  selectedIds?: string[]
  rowLabel?: (row: T) => string
  rowDisabled?: (row: T) => boolean
  rowExpanded?: (row: T) => boolean
  rowClass?: (row: T) => string | string[] | Record<string, boolean>
  emptyTitle?: string
  emptyDescription?: string
  noResultsTitle?: string
  noResultsDescription?: string
  hasActiveFilters?: boolean
  sorting?: string
  showPageSize?: boolean
}>(), {
  meta: null,
  loading: false,
  error: null,
  density: 'comfortable',
  actionsWidth: 64,
  selectable: false,
  selectedIds: () => [],
  emptyTitle: 'No records yet',
  emptyDescription: 'New records will appear here.',
  noResultsTitle: 'No matching results',
  noResultsDescription: 'Try adjusting your filters or search.',
  hasActiveFilters: false,
  sorting: '',
  showPageSize: true,
})

const emit = defineEmits<{
  'update:selectedIds': [ids: string[]]
  'update:density': [density: DataTableDensity]
  'row-activate': [row: T]
  'page-change': [page: number]
  'page-size-change': [size: number]
  sort: [key: string]
  retry: []
}>()

const currentDensity = ref<DataTableDensity>(props.density)
const hiddenColumns = ref<string[]>([])
const slots = useSlots()
const instance = getCurrentInstance()
const activatable = computed(() => !!instance?.vnode.props?.onRowActivate)
watch(() => props.density, value => { currentDensity.value = value })
const mobile = ref(false)
onMounted(() => {
  const media = matchMedia('(max-width:760px)')
  function sync() { mobile.value = media.matches; filtersOpen.value = false }
  sync()
  media.addEventListener('change', sync)
  onBeforeUnmount(() => media.removeEventListener('change', sync))
})
const filtersOpen = ref(false)
const toolbarId = useId()
const staff = useAuthStore()
const order = ref<string[]>([])
const widths = ref<Record<string, number>>({})
const ordered = computed(() => {
  const keys = [...new Set([...order.value, ...props.columns.map(c => c.key)])]
  return [...props.columns].sort((a,b) => keys.indexOf(a.key) - keys.indexOf(b.key))
})
function moveColumn(index:number, offset:number) {
  const keys = ordered.value.map(c => c.key)
  keys.splice(index + offset, 0, ...keys.splice(index, 1))
  order.value = keys
}
function resize(key:string, value:number) {
  const min = parseInt(props.columns.find(col=>col.key===key)?.minWidth || '64')
  if (Number.isFinite(value)) widths.value[key] = Math.max(min, Math.min(800, Math.round(value)))
}
function context(event:MouseEvent) {
  if ((event.target as Element).closest('a,input,button,select,textarea')) return
  const trigger = (event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('.data-table-menu-trigger')
  if (trigger && !trigger.disabled) { event.preventDefault(); trigger.dispatchEvent(new MouseEvent('contextmenu', {clientX:event.clientX,clientY:event.clientY})) }
}
const visibleColumns = computed(() => ordered.value.filter(column => !hiddenColumns.value.includes(column.key)))
const minimumWidth = computed(() => visibleColumns.value.reduce((sum, column) =>
  sum + (widths.value[column.key] || Number.parseFloat(column.minWidth || column.width || '140') || 140), (props.selectable ? 48 : 0) + (slots.actions ? props.actionsWidth : 0)))
const selectableRows = computed(() => props.rows.filter(row => !props.rowDisabled?.(row)))
const allVisibleSelected = computed(() => selectableRows.value.length > 0 && selectableRows.value.every(row => props.selectedIds.includes(row.id)))
const someVisibleSelected = computed(() => selectableRows.value.some(row => props.selectedIds.includes(row.id)) && !allVisibleSelected.value)
const preferenceKey = computed(() => props.tableId ? `mks:data-table:${staff.user?.id}:${props.tableId}` : null)

const viewDetails = ref<HTMLDetailsElement | null>(null)
const viewPanel = ref<HTMLElement | null>(null)
const viewPosition = ref({ left: '0px', top: '0px' })
async function positionViewMenu() {
  if (!viewDetails.value?.open) return
  await nextTick()
  const anchor = viewDetails.value.querySelector('summary')?.getBoundingClientRect()
  const panel = viewPanel.value?.getBoundingClientRect()
  if (anchor && panel) viewPosition.value = floatingPanelPosition(anchor, panel.width, panel.height, innerWidth, innerHeight, slots.toolbar ? 'end' : 'start')
}
function dismissViewMenu(event?: Event) {
  if (event?.target instanceof Node && viewPanel.value?.contains(event.target)) return
  if (viewDetails.value) viewDetails.value.open = false
}
function onViewKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && viewDetails.value?.open) {
    dismissViewMenu()
    viewDetails.value.querySelector('summary')?.focus()
  }
}
onMounted(() => { window.addEventListener('resize', positionViewMenu); window.addEventListener('scroll', positionViewMenu, true); document.addEventListener('keydown', onViewKey) })
onBeforeUnmount(() => { window.removeEventListener('resize', positionViewMenu); window.removeEventListener('scroll', positionViewMenu, true); document.removeEventListener('keydown', onViewKey) })

function savePreferences() {
  if (!import.meta.client || !preferenceKey.value) return
  try { localStorage.setItem(preferenceKey.value, JSON.stringify({ order:order.value, widths:widths.value, density: currentDensity.value, hiddenColumns: hiddenColumns.value })) } catch { /* Storage may be unavailable. */ }
}

onMounted(() => {
  if (!preferenceKey.value) return
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey.value) || '{}') as { order?:string[]; widths?:Record<string,number>; density?: DataTableDensity; hiddenColumns?: string[] }
    if (Array.isArray(saved.order)) order.value = saved.order.filter(key => props.columns.some(c => c.key === key))
    for (const c of props.columns) if (saved.widths?.[c.key]) resize(c.key, Number(saved.widths[c.key]))
    if (saved.density === 'compact' || saved.density === 'comfortable') currentDensity.value = saved.density
    const available = new Set<string>(props.columns.filter(column => column.hideable && !column.required).map(column => column.key))
    hiddenColumns.value = Array.isArray(saved.hiddenColumns) ? saved.hiddenColumns.filter(key => available.has(key)) : []
  } catch { /* Ignore malformed local table preferences. */ }
})

watch([currentDensity, hiddenColumns, order, widths], savePreferences, { deep: true })

function setDensity(value: DataTableDensity) {
  currentDensity.value = value
  emit('update:density', value)
}

function toggleColumn(key: string) {
  const column = props.columns.find(item => item.key === key)
  if (!column?.hideable || column.required) return
  hiddenColumns.value = hiddenColumns.value.includes(key)
    ? hiddenColumns.value.filter(item => item !== key)
    : [...hiddenColumns.value, key]
}

function resetView() {
  order.value = []
  widths.value = {}
  currentDensity.value = 'comfortable'
  hiddenColumns.value = []
  emit('update:density', currentDensity.value)
  savePreferences()
}

function togglePage(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const visible = selectableRows.value.map(row => row.id)
  emit('update:selectedIds', checked
    ? [...new Set([...props.selectedIds, ...visible])]
    : props.selectedIds.filter(id => !visible.includes(id)))
}

function toggleRow(row: T, event: Event) {
  if (props.rowDisabled?.(row)) return
  const checked = (event.target as HTMLInputElement).checked
  emit('update:selectedIds', checked
    ? [...new Set([...props.selectedIds, row.id])]
    : props.selectedIds.filter(id => id !== row.id))
}

function onRowClick(event: MouseEvent, row: T) {
  const target = event.target
  if (target instanceof Element && target.closest('a, button, input, select, textarea, label, [role="menu"], .data-table-actions')) return
  if (!props.rowDisabled?.(row)) emit('row-activate', row)
}

function onRowKeydown(event: KeyboardEvent, row: T) {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
  event.preventDefault()
  if (!props.rowDisabled?.(row)) emit('row-activate', row)
}

const changed = shallowRef(new Set<string>())
watch(() => props.rows, (rows, previous, cleanup) => {
  const prior = new Map(previous.map(row => [row.id, row]))
  const keys = new Set<string>()
  for (const row of rows) {
    const old = prior.get(row.id)
    if (!old) continue
    for (const column of props.columns) {
      const field = column.key as keyof T
      if (typeof row[field] !== 'object' && row[field] !== old[field]) keys.add(row.id + ':' + column.key)
    }
  }
  changed.value = keys
  if (keys.size) {
    const timer = setTimeout(() => { changed.value = new Set() }, 500)
    cleanup(() => clearTimeout(timer))
  }
})

function cellValue(column: DataTableColumn<T>, row: T) {
  if (column.accessor) return column.accessor(row)
  return (row as Record<string, unknown>)[column.key]
}

function sortIndicator(key: string) {
  if (!props.sorting.startsWith(`${key}:`)) return ''
  return props.sorting.endsWith(':asc') ? 'ascending' : 'descending'
}
</script>

<template>
  <div class="data-table-shell" :data-density="currentDensity" :data-table-id="tableId">
    <div class="data-table-controls">
      <button v-if="$slots.toolbar" type="button" class="btn btn-outline-secondary mobile-filter-toggle"
        :aria-expanded="filtersOpen" :aria-controls="toolbarId" @click="filtersOpen = !filtersOpen">
        <i class="bi bi-funnel" aria-hidden="true" />{{ hasActiveFilters ? 'Filters applied' : 'Search & filters' }}
        <i :class="filtersOpen ? 'bi bi-chevron-up' : 'bi bi-chevron-down'" aria-hidden="true" />
      </button>
      <AdminDrawer v-if="mobile && $slots.toolbar" v-model="filtersOpen" title="Search & filters">
        <div :id="toolbarId" class="data-table-toolbar is-open" @submit="filtersOpen = false"><slot name="toolbar" /></div>
        <template #footer><button class="btn btn-primary w-100" type="button" @click="filtersOpen = false">Done</button></template>
      </AdminDrawer>
      <div v-else-if="$slots.toolbar" :id="toolbarId" class="data-table-toolbar" :class="{ 'is-open': filtersOpen }"><slot name="toolbar" /></div>
    <details v-if="tableId" ref="viewDetails" class="data-table-settings" @toggle="positionViewMenu">
      <summary aria-label="Table view settings" title="Table view settings"><i class="bi bi-sliders2" aria-hidden="true" /></summary>
      <div ref="viewPanel" class="data-table-settings-menu" :style="viewPosition">
        <fieldset><legend>Row density</legend><label><input type="radio" :checked="currentDensity === 'comfortable'" @change="setDensity('comfortable')"> Comfortable</label><label><input type="radio" :checked="currentDensity === 'compact'" @change="setDensity('compact')"> Compact</label></fieldset>
        <fieldset v-if="columns.some(column => column.hideable && !column.required)"><legend>Visible columns</legend><label v-for="column in columns.filter(item => item.hideable && !item.required)" :key="column.key"><input type="checkbox" :checked="!hiddenColumns.includes(column.key)" @change="toggleColumn(column.key)">{{ column.label }}</label></fieldset>
        <fieldset v-if="!mobile"><legend>Column order & width (px)</legend>
          <div class="column-setting" v-for="(col,i) in ordered" :key="col.key">
            <span>{{ col.label }}</span>
            <input type="number" :min="parseInt(col.minWidth || '64')" max="800" :aria-label="col.label + ' width'" :value="widths[col.key] || parseInt(col.minWidth || col.width || '140')" @change="resize(col.key, Number(($event.target as HTMLInputElement).value))">
            <button type="button" :disabled="!i" :aria-label="'Move '+col.label+' left'" @click="moveColumn(i,-1)">←</button>
            <button type="button" :disabled="i===ordered.length-1" :aria-label="'Move '+col.label+' right'" @click="moveColumn(i,1)">→</button>
          </div>
        </fieldset>
        <button type="button" class="data-table-reset-view" @click="resetView">Reset preferences</button>
      </div>
    </details>
    </div>
    <div v-if="$slots.bulk && selectedIds.length" class="data-table-bulk" role="region" aria-label="Selected row actions"><slot name="bulk" /></div>
    <div class="data-table-frame">
      <div class="data-table-scroll">
        <table class="table data-table" :aria-busy="loading || undefined" :style="{ minWidth: minimumWidth + 'px' }" :aria-label="tableId ? `${tableId} table` : 'Data table'">
          <colgroup>
            <col v-if="selectable" class="data-table-selection-column">
            <col v-for="column in visibleColumns" :key="column.key" :style="widths[column.key] ? {width: widths[column.key]+'px'} : column.width ? { width: column.width } : undefined">
            <col v-if="$slots.actions" class="data-table-actions-column" :style="{ width: actionsWidth + 'px' }">
          </colgroup>
          <thead>
            <tr>
              <th v-if="selectable" class="data-table-select-cell">
                <label class="table-select-page"><input type="checkbox" class="form-check-input" aria-label="Select all rows on this page" :checked="allVisibleSelected" :indeterminate="someVisibleSelected" @change="togglePage"><span>Select all</span></label>
              </th>
              <th v-for="column in visibleColumns" :key="column.key" :class="[column.headerClassName, column.align ? `is-${column.align}` : '']" :aria-sort="column.sortable ? sortIndicator(column.key) || 'none' : undefined">
                <button v-if="column.sortable" type="button" class="data-table-sort" :aria-label="`Sort by ${column.label}`" @click="emit('sort', column.key)">
                  {{ column.label }}<i class="bi" :class="sortIndicator(column.key) === 'ascending' ? 'bi-arrow-up' : sortIndicator(column.key) === 'descending' ? 'bi-arrow-down' : 'bi-arrow-down-up'" aria-hidden="true" />
                </button>
                <span v-else>{{ column.label }}</span>
              </th>
              <th v-if="$slots.actions" class="data-table-actions-heading"><span class="visually-hidden">Actions</span></th>
            </tr>
          </thead>

          <DataTableSkeleton v-if="loading && !rows.length" :columns="visibleColumns.length + (selectable ? 1 : 0) + ($slots.actions ? 1 : 0)" :density="currentDensity" />

          <tbody v-else-if="error">
            <tr><td :colspan="visibleColumns.length + (selectable ? 1 : 0) + ($slots.actions ? 1 : 0)"><DataTableEmptyState title="Unable to load records" :description="error" icon="bi-exclamation-triangle"><template #action><button type="button" class="btn btn-sm btn-outline-secondary" @click="emit('retry')">Retry</button></template></DataTableEmptyState></td></tr>
          </tbody>

          <tbody v-else-if="!rows.length">
            <tr><td :colspan="visibleColumns.length + (selectable ? 1 : 0) + ($slots.actions ? 1 : 0)"><DataTableEmptyState :title="hasActiveFilters ? noResultsTitle : emptyTitle" :description="hasActiveFilters ? noResultsDescription : emptyDescription" :icon="hasActiveFilters ? 'bi-search' : 'bi-inbox'"><template v-if="$slots.emptyAction" #action><slot name="emptyAction" /></template></DataTableEmptyState></td></tr>
          </tbody>

          <TransitionGroup v-else tag="tbody" name="record">
            <tr v-for="row in rows" :key="row.id" class="data-table-row" @contextmenu="context" :class="[rowClass?.(row), { 'is-selected': selectedIds.includes(row.id), 'is-disabled': rowDisabled?.(row), 'is-expanded': rowExpanded?.(row), 'is-activatable': activatable && !rowDisabled?.(row) }]" :aria-disabled="rowDisabled?.(row) || undefined" :aria-expanded="rowExpanded ? rowExpanded(row) : undefined" :tabindex="activatable && !rowDisabled?.(row) ? 0 : undefined" :role="activatable ? 'button' : undefined" :aria-label="activatable ? (rowLabel?.(row) || 'Open row') : undefined" @click="onRowClick($event, row)" @keydown="onRowKeydown($event, row)">
              <td v-if="selectable" class="data-table-select-cell" @click.stop><input type="checkbox" class="form-check-input" :disabled="rowDisabled?.(row)" :aria-label="`Select ${rowLabel?.(row) || row.id}`" :checked="selectedIds.includes(row.id)" @change="toggleRow(row, $event)"></td>
              <td v-for="column in visibleColumns" :key="column.key" :data-key="column.key" :data-label="column.label" :style="widths[column.key] ? undefined : { minWidth: column.minWidth, maxWidth: column.maxWidth }" :class="[{ 'cell-changed': changed.has(row.id + ':' + column.key) }, column.className, column.align ? `is-${column.align}` : '']"><slot :name="`cell-${column.key}`" :row="row" :value="cellValue(column, row)">{{ cellValue(column, row) }}</slot></td>
              <td v-if="$slots.actions" class="data-table-actions" @click.stop><slot name="actions" :row="row" /></td>
            </tr>
          </TransitionGroup>
        </table>
      </div>
      <DataTablePagination v-if="meta" :meta="meta" :disabled="loading" :show-page-size="showPageSize" @change="page => emit('page-change', page)" @page-size-change="size => emit('page-size-change', size)" />
    </div>

  </div>
</template>
