<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import AdminActionBar from '~/components/ui/actions/AdminActionBar.vue'
import AdminDrawer from '~/components/ui/drawer/AdminDrawer.vue'
import { formatMoney as displayMoney } from '~/utils/format'
import type { Brand, Category, Client, Order, OrderStatus, Product, UpdateOrderPayload } from '~/utils/api/types'

const route = useRoute()
const api = useApi()
const {clipboard,pending,paste,lookup:useLinesLookup} = useOrderLines()
const { setError, setSuccess, successAction, clear } = useFlash()
type DraftLine = { productId: string; quantity: number }
type PricedDraftLine = { product: Product; quantity: number; unitPrice: number | null; total: number | null }

const orderId = computed(() => String(route.params.id))
const anotherEditor=ref(false)
const http=useApiClient()
let presenceTimer:ReturnType<typeof setInterval>
async function presence(){
  if(document.hidden||!existingOrder.value) return
  try { anotherEditor.value=(await http.post<{other:boolean}>('/operations/orders/'+orderId.value+'/presence')).other } catch { /* optimistic concurrency still applies */ }
}
onMounted(()=>{presenceTimer=setInterval(presence,15000)})
onBeforeUnmount(()=>clearInterval(presenceTimer))
const existingOrder = ref<Order | null>(null)
const reservedQtyByProduct = ref<Record<string, number>>({})
const clients = ref<Client[]>([])
const products = ref<Product[]>([])
const productMap = ref<Record<string, Product>>({})
const categories = ref<Category[]>([])
const brands = ref<Brand[]>([])
const clientSearch = ref('')
const productSearch = ref('')
const selectedCategory = ref('')
const selectedBrand = ref('')
const availability = ref('')
const sortBy = ref('name-asc')
const bulkSelection = ref<string[]>([])
const quickSku = ref('')
const quickSkuLoading = ref(false)
const quickSkuFeedback = ref('')
const quickSkuError = ref('')
const activeProductIndex = ref(-1)
const catalogOpen = ref(false)
async function openCatalog() { catalogOpen.value = true; await nextTick(); setTimeout(focusProductSearch, 0) }
const productPage = ref(1)
const productTotal = ref(0)
const hasLoadedProducts = ref(false)
const clientLoading = ref(false)
const productLoading = ref(false)
const loadingMore = ref(false)
const loading = ref(true)
const saving = ref(false)
const clientId = ref('')
const { unitPriceFor, pricingReady } = useCustomerPrice(clientId)
const notes = ref('')
const lines = ref<DraftLine[]>([])
const recentlyAddedId = ref('')
const undoState = ref<{ id: string; product: Product; before: number; after: number; kind: 'add' | 'increment' | 'remove'; revision: number } | null>(null)
const customerOpen = ref(false)
const selectedCustomer = ref<Client | null>(null)
const customerError = ref('')
const submitAttempted = ref(false)
const catalogError = ref('')
const submitError = ref('')
const clientIndex = ref(-1)
const showCustomerResults = computed(() => customerOpen.value && (!selectedClient.value || clientSearch.value.trim().length > 0))
let clientTimer: ReturnType<typeof setTimeout> | undefined
let productTimer: ReturnType<typeof setTimeout> | undefined
let clientRequest = 0
let productRequest = 0
let undoSequence = 0
const cartVersions: Record<string, number> = {}
const quantityEditStart: Record<string, number> = {}
let undoTimer: ReturnType<typeof setTimeout> | undefined
let highlightTimer: ReturnType<typeof setTimeout> | undefined

const selectedClient = computed(() => selectedCustomer.value?.id === clientId.value ? selectedCustomer.value : null)
const selectedLines = computed<PricedDraftLine[]>(() => lines.value.flatMap((line) => {
  const product = productMap.value[line.productId]
  if (!product) return []
  // The order API resolves price from ClientType; this picker only allows active BUSINESS clients.
  const unitPrice = selectedClient.value ? unitPriceFor(product) : null
  return [{ product, quantity: line.quantity, unitPrice, total: unitPrice === null ? null : unitPrice * line.quantity }]
}))
const subtotal = computed(() => selectedLines.value.reduce((sum, line) => sum + (line.total ?? 0), 0))
const estimatedDiscount = computed(() => {
  const value = Number(existingOrder.value?.orderDiscountValue || 0)
  return existingOrder.value?.orderDiscountType === 'PERCENT' ? Math.round(subtotal.value * value) / 100 : existingOrder.value?.orderDiscountType === 'FIXED' ? value : 0
})
const estimatedTotal = computed(() => subtotal.value - estimatedDiscount.value)
const totalQuantity = computed(() => selectedLines.value.reduce((sum, line) => sum + line.quantity, 0))
const currency = computed(() => selectedLines.value[0]?.product.currency || products.value[0]?.currency || existingOrder.value?.currency || 'USD')
const canSubmit = computed(() => !pending.value && pricingReady.value && !!selectedClient.value && selectedLines.value.length > 0 && selectedLines.value.every(line => line.unitPrice !== null && Number.isInteger(line.quantity) && line.quantity > 0))
const hasMoreProducts = computed(() => products.value.length < productTotal.value)
const visibleSelectedCount = computed(() => products.value.filter(product => bulkSelection.value.includes(product.id)).length)
const orderStatus = computed<OrderStatus | null>(() => existingOrder.value?.status ?? null)
const statusLabel = computed(() => {
  if (orderStatus.value === 'CONFIRMED') return 'Confirmed'
  if (orderStatus.value === 'DRAFT') return 'Draft'
  return orderStatus.value || 'Order'
})
const sortOptions = [
  { value: 'name-asc', label: 'Name: A–Z' },
  { value: 'name-desc', label: 'Name: Z–A' },
  { value: 'businessPrice-asc', label: 'Price: low to high' },
  { value: 'businessPrice-desc', label: 'Price: high to low' },
  { value: 'createdAt-desc', label: 'Recently added' },
]

function formatMoney(amount: number) {
  return displayMoney(amount, currency.value)
}
function productImage(product: Product) { return product.mainImage?.urls.thumb.webp || product.mainImage?.urls.thumb.jpeg || '' }
function quantityInOrder(productId: string) { return lines.value.find(line => line.productId === productId)?.quantity || 0 }
function reservedFor(productId: string) { return reservedQtyByProduct.value[productId] || 0 }
function stockFor(product: Product) {
  if (product.inventory?.quantity == null) return null
  // Confirmed orders already deducted stock; count that reserved qty as still available for this edit.
  return product.inventory.quantity + reservedFor(product.id)
}
function isOutOfStock(product: Product) {
  const stock = stockFor(product)
  if (stock === null) return false
  return stock <= 0 && quantityInOrder(product.id) === 0
}
function stockLabel(product: Product) {
  const stock = stockFor(product)
  if (stock === null) return 'Stock not tracked'
  if (stock <= 0) return 'Out of stock'
  if (stock <= 5) return `Low stock · ${stock} available`
  return `${stock} in stock`
}
function exceedsAvailableStock(product: Product, quantity: number) {
  const stock = stockFor(product)
  return stock !== null && quantity > stock
}
function rememberUndo(product: Product, before: number, after: number, kind: 'add' | 'increment' | 'remove') {
  if (undoTimer) clearTimeout(undoTimer)
  const revision = (cartVersions[product.id] || 0) + 1
  cartVersions[product.id] = revision
  const action = { id: `order-undo-${++undoSequence}`, product, before, after, kind, revision }
  undoState.value = action
  undoTimer = setTimeout(() => { if (undoState.value?.id === action.id) undoState.value = null }, 4500)
  if (kind === 'increment' && successAction.value) successAction.value = { ...successAction.value, id: action.id }
  if (kind === 'add' || kind === 'remove') {
    setSuccess(kind === 'add' ? `${product.name} · Quantity ${after}` : `${product.name} removed from the draft.`, {
      title: kind === 'add' ? 'Product added to order' : 'Product removed from order',
      actionLabel: 'Undo', actionId: action.id,
    })
  }
}
function undoCartAction(actionId = undoState.value?.id) {
  const action = undoState.value
  if (!action || action.id !== actionId) return
  const current = quantityInOrder(action.product.id)
  if (cartVersions[action.product.id] !== action.revision) {
    undoState.value = null
    if (undoTimer) clearTimeout(undoTimer)
    return
  }
  if (action.kind === 'remove') {
    if (current === 0) {
      productMap.value[action.product.id] = action.product
      lines.value.push({ productId: action.product.id, quantity: action.before })
    }
  } else if (current === action.after) {
    if (action.before === 0) lines.value = lines.value.filter(line => line.productId !== action.product.id)
    else {
      const line = lines.value.find(item => item.productId === action.product.id)
      if (line) line.quantity = action.before
    }
  }
  cartVersions[action.product.id] = action.revision + 1
  undoState.value = null
  if (undoTimer) clearTimeout(undoTimer)
  if (successAction.value?.id === action.id) clear()
}
function onFlashToastAction(event: Event) {
  const detail = (event as CustomEvent<{ id?: string }>).detail
  if (detail?.id) undoCartAction(detail.id)
}
function highlightAddedProduct(productId: string) {
  recentlyAddedId.value = productId
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { recentlyAddedId.value = '' }, 1100)
}
function addProduct(product: Product) {
  if (!selectedClient.value || isOutOfStock(product)) return
  productMap.value[product.id] = product
  const existing = lines.value.find(line => line.productId === product.id)
  const before = existing?.quantity || 0
  if (existing) existing.quantity = Math.min(9999, existing.quantity + 1)
  else lines.value.push({ productId: product.id, quantity: 1 })
  const after = quantityInOrder(product.id)
  rememberUndo(product, before, after, before ? 'increment' : 'add')
  highlightAddedProduct(product.id)
}

function addProductFromRow(event: MouseEvent, product: Product) {
  const target = event.target
  if (isOutOfStock(product) || !(target instanceof HTMLElement) || target.closest('button,input,select,textarea,a,[role="button"]')) return
  addProduct(product)
}
function toggleBulkSelection(product: Product, checked: boolean) {
  if (checked && isOutOfStock(product)) return
  productMap.value[product.id] = product
  bulkSelection.value = checked
    ? [...new Set([...bulkSelection.value, product.id])]
    : bulkSelection.value.filter(id => id !== product.id)
}
function addSelectedProducts() {
  if (!selectedClient.value) return
  for (const productId of bulkSelection.value) {
    const product = productMap.value[productId]
    if (!product || isOutOfStock(product) || lines.value.some(line => line.productId === productId)) continue
    lines.value.push({ productId, quantity: 1 })
  }
  bulkSelection.value = []
}
function changeQuantity(productId: string, amount: number) {
  const line = lines.value.find(item => item.productId === productId)
  if (!line) return
  const product = productMap.value[productId]
  if (amount > 0 && product && isOutOfStock(product)) return
  const before = line.quantity
  const next = Math.min(9999, line.quantity + amount)
  if (next <= 0) removeLine(productId)
  else { line.quantity = next; if (product) rememberUndo(product, before, next, 'increment') }
}
function beginQuantityEdit(productId: string) {
  const line = lines.value.find(item => item.productId === productId)
  if (line) quantityEditStart[productId] = line.quantity
}
function updateQuantityWhileTyping(productId: string, event: Event) {
  const line = lines.value.find(item => item.productId === productId)
  if (!line) return
  const product = productMap.value[productId]
  if (product && isOutOfStock(product)) return
  if (quantityEditStart[productId] === undefined) quantityEditStart[productId] = line.quantity
  const input = event.target as HTMLInputElement
  if (!input.value) return
  const value = Number(input.value)
  if (Number.isFinite(value) && value > 0) {
    const next = Math.min(9999, Math.floor(value))
    if (line.quantity !== next) cartVersions[productId] = (cartVersions[productId] || 0) + 1
    line.quantity = next
  }
}
function setQuantity(productId: string, event: Event) {
  const line = lines.value.find(item => item.productId === productId)
  if (!line) return
  const input = event.target as HTMLInputElement
  const value = Number(input.value)
  const product = productMap.value[productId]
  if (product && isOutOfStock(product) && value > line.quantity) {
    input.value = String(line.quantity)
    delete quantityEditStart[productId]
    return
  }
  if (!Number.isFinite(value) || value <= 0) removeLine(productId)
  else {
    const next = Math.min(9999, Math.floor(value))
    const before = quantityEditStart[productId] ?? line.quantity
    line.quantity = next
    if (before !== next) {
      if (product) rememberUndo(product, before, next, 'increment')
    }
  }
  delete quantityEditStart[productId]
}
function removeLine(productId: string, fromStepper = false) {
  const line = lines.value.find(item => item.productId === productId)
  if (!line) return
  const product = productMap.value[productId]
  lines.value = lines.value.filter(item => item.productId !== productId)
  if (product && !fromStepper) rememberUndo(product, line.quantity, 0, 'remove')
}
async function clearOrder() {
  if (!lines.value.length || !await ask('Remove all products from this draft?')) return
  lines.value = []
}
function selectClient(client: Client) {
  const activeElement = document.activeElement
  const shouldFocusSearch = activeElement?.id === 'order-client-search' || !!activeElement?.closest('#client-results')
  clientId.value = client.id
  selectedCustomer.value = client
  clientSearch.value = ''
  customerOpen.value = false
  customerError.value = ''
  submitAttempted.value = false
  if (shouldFocusSearch) nextTick(() => focusProductSearch())
}
function clearClient() {
  clientId.value = ''
  selectedCustomer.value = null
  clientSearch.value = ''
  customerError.value = ''
  submitAttempted.value = false
  if (sortBy.value.startsWith('businessPrice-')) sortBy.value = 'name-asc'
  customerOpen.value = true
  nextTick(() => document.querySelector<HTMLInputElement>('#order-client-search')?.focus())
}
function onCustomerKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') { event.preventDefault(); clientIndex.value = Math.min(clientIndex.value + 1, clients.value.length - 1) }
  else if (event.key === 'ArrowUp') { event.preventDefault(); clientIndex.value = Math.max(clientIndex.value - 1, 0) }
  else if (event.key === 'Enter') {
    const client = clients.value[clientIndex.value]
    if (client) { event.preventDefault(); selectClient(client) }
  }
  else if (event.key === 'Escape') customerOpen.value = false
}
function onProductSearchKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' && products.value.length) {
    event.preventDefault()
    activeProductIndex.value = Math.min(activeProductIndex.value + 1, products.value.length - 1)
  } else if (event.key === 'ArrowUp' && products.value.length) {
    event.preventDefault()
    activeProductIndex.value = activeProductIndex.value < 0
      ? products.value.length - 1
      : Math.max(activeProductIndex.value - 1, 0)
  } else if (event.key === 'Enter' && products.value.length) {
    event.preventDefault()
    const product = products.value[activeProductIndex.value >= 0 ? activeProductIndex.value : 0]
    if (product) addProduct(product)
    activeProductIndex.value = -1
  } else if (event.key === 'Escape') {
    activeProductIndex.value = -1
    ;(event.target as HTMLInputElement).blur()
  }
}
function focusProductSearch() { document.querySelector<HTMLInputElement>('#product-search')?.focus() }
function focusQuickSku() { document.querySelector<HTMLInputElement>('#quick-sku')?.focus() }
async function copySku(sku: string) {
  try {
    await navigator.clipboard.writeText(sku)
    setSuccess(`SKU ${sku} copied.`)
  } catch {
    setError('Could not access the clipboard. Select the SKU and copy it manually.')
  }
}
function onGlobalKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || (!catalogOpen.value && document.querySelector('[role="dialog"]'))) return
  const target = event.target as HTMLElement | null
  const isTyping = target?.matches('input, textarea, select, [contenteditable="true"]')
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !event.shiftKey && !isTyping) { event.preventDefault(); if (!catalogOpen.value) void openCatalog(); else focusProductSearch() }
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'k' && !isTyping) { event.preventDefault(); if (!catalogOpen.value) { catalogOpen.value = true; nextTick(() => setTimeout(focusQuickSku, 0)) } else focusQuickSku() }
}

async function searchClients(query: string) {
  const request = ++clientRequest
  clientLoading.value = true
  try {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query)) {
      const client = await api.clients.get(query)
      if (request === clientRequest) clients.value = client.type === 'BUSINESS' && client.isActive ? [client] : []
      return
    }
    const result = await api.clients.list({ page: 1, limit: 20, isActive: true, type: 'BUSINESS', ...(query ? { search: query } : {}) })
    if (request === clientRequest) clients.value = result.data
  } catch (error) {
    if (request === clientRequest) setError(error)
  } finally { if (request === clientRequest) clientLoading.value = false }
}
async function quickAddBySku() {
  if (!selectedClient.value) return
  const sku = quickSku.value.trim()
  if (!sku || quickSkuLoading.value) return
  quickSkuLoading.value = true
  quickSkuError.value = ''
  quickSkuFeedback.value = ''
  try {
    const result = await api.products.list({ page: 1, limit: 20, isActive: true, search: sku })
    const match = result.data.find(product => product.sku.trim().toLowerCase() === sku.toLowerCase())
    if (!match) {
      quickSkuError.value = `No active product found for SKU “${sku}”.`
      return
    }
    if (isOutOfStock(match)) {
      quickSkuError.value = `${match.name} is out of stock and cannot be added.`
      return
    }
    const wasInOrder = quantityInOrder(match.id) > 0
    addProduct(match)
    quickSkuFeedback.value = `${match.name} ${wasInOrder ? 'quantity increased' : 'added to order'}.`
    quickSku.value = ''
  } catch (error) {
    quickSkuError.value = error instanceof Error ? error.message : 'Could not look up this SKU.'
    setError(error)
  } finally { quickSkuLoading.value = false }
}
async function loadProducts(reset = true) {
  const request = ++productRequest
  if (reset) { productLoading.value = true; productPage.value = 1; catalogError.value = '' }
  else loadingMore.value = true
  const [sortField, sortOrder] = sortBy.value.split('-') as [string, 'asc' | 'desc']
  try {
    const result = await api.products.list({
      page: reset ? 1 : productPage.value + 1,
      limit: 24,
      isActive: true,
      ...(productSearch.value.trim() ? { search: productSearch.value.trim() } : {}),
      ...(selectedCategory.value ? { categoryId: selectedCategory.value } : {}),
      ...(selectedBrand.value ? { brandId: selectedBrand.value } : {}),
      ...(availability.value === 'stock' ? { inStock: true } : availability.value === 'out' ? { inStock: false } : {}),
      sortBy: sortField,
      sortOrder,
    })
    if (request !== productRequest) return
    const nextProducts = reset ? result.data : [...products.value, ...result.data]
    products.value = nextProducts
    hasLoadedProducts.value = true
    productTotal.value = result.meta.total
    productPage.value = reset ? 1 : productPage.value + 1
    for (const product of result.data) productMap.value[product.id] = product
  } catch (error) {
    if (request === productRequest) catalogError.value = error instanceof Error ? error.message : 'Could not load products.'
  } finally {
    if (request === productRequest) { productLoading.value = false; loadingMore.value = false }
  }
}
function resetFilters() {
  productSearch.value = ''; selectedCategory.value = ''; selectedBrand.value = ''; availability.value = ''; sortBy.value = 'name-asc'
}
async function hydrateOrder(order: Order) {
  existingOrder.value = order
  void presence()
  if (order.status !== 'DRAFT' && order.status !== 'CONFIRMED') {
    setError('Only draft or confirmed orders can be edited.')
    await navigateTo(`/orders/${order.id}`)
    return false
  }

  const reserved: Record<string, number> = {}
  if (order.status === 'CONFIRMED') {
    for (const item of order.items || []) {
      if (!item.productId) continue
      reserved[item.productId] = (reserved[item.productId] || 0) + item.quantity
    }
  }
  reservedQtyByProduct.value = reserved

  clientId.value = order.clientId
  selectedCustomer.value = order.client ?? null
  notes.value = order.notes || ''

  const nextLines: DraftLine[] = []
  const missing: string[] = []
  for (const item of order.items || []) {
    if (!item.productId) {
      missing.push(item.sku || item.productName || 'unknown')
      continue
    }
    let product = productMap.value[item.productId] || item.product || null
    if (!product) {
      try {
        product = await api.products.get(item.productId)
      } catch {
        missing.push(item.sku || item.productName || item.productId)
        continue
      }
    }
    productMap.value[product.id] = product
    nextLines.push({ productId: product.id, quantity: item.quantity })
  }
  lines.value = nextLines
  if (missing.length) {
    submitError.value = `Some products were removed from the catalog and were dropped from this edit: ${missing.join(', ')}.`
  }
  return true
}

const savedForm = ref('')
function formSnapshot() {
  return JSON.stringify([clientId.value, notes.value, lines.value])
}

const hasUnsavedChanges = computed(() => Boolean(savedForm.value) && savedForm.value !== formSnapshot())
const staff = useAuthStore()
const draftKey = () => 'order-draft:' + staff.user?.id + ':' + orderId.value
const locallySaved = ref(false)
function clearDraft() {
  locallySaved.value = false
  try { sessionStorage.removeItem(draftKey()) } catch { /* storage disabled */ }
}
watch([formSnapshot,savedForm], () => {
  if (loading.value || existingOrder.value?.status!=='DRAFT' || !staff.user) return
  if (!hasUnsavedChanges.value) return clearDraft()
  try {
    sessionStorage.setItem(draftKey(),JSON.stringify({ version:existingOrder.value.updatedAt, snapshot:formSnapshot() }))
    locallySaved.value = true
  } catch { locallySaved.value = false }
})
async function restoreDraft(order:Order) {
  if (order.status!=='DRAFT') return clearDraft()
  let raw: string|null
  try { raw = sessionStorage.getItem(draftKey()) } catch { return }
  if (!raw) return
  const draft = JSON.parse(raw)
  if (draft.version!==order.updatedAt) {
    clearDraft()
    setError('The order changed since your last edit. Loaded the latest version.')
    return
  }
  if (!await ask('Restore unsaved changes in this tab?', 'Restore')) return clearDraft()
  const [customer, note, items] = JSON.parse(draft.snapshot) as [string,string,DraftLine[]]
  const current = await useLinesLookup(items)
  if (items.some(item=>!current[item.productId]?.isActive)) throw new Error('Some draft items are unavailable. Review the saved order.')
  const customerRecord = customer ? await api.clients.get(customer) : null
  if (customerRecord && (!customerRecord.isActive || customerRecord.type!=='BUSINESS')) throw new Error('Customer unavailable.')
  selectedCustomer.value = customerRecord
  clientId.value = customer
  Object.assign(productMap.value,current)
  lines.value = items
  notes.value = note
  locallySaved.value = true
}
onBeforeRouteLeave(async () => {
  if (!hasUnsavedChanges.value) return true
  if (!await ask('Leave without saving order changes?')) return false
  clearDraft()
  return true
})
function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (hasUnsavedChanges.value) event.preventDefault()
}

async function submit() {
  submitAttempted.value = true
  customerError.value = selectedClient.value ? '' : 'Select an active business customer.'
  submitError.value = ''
  if (!selectedLines.value.length) submitError.value = 'Add at least one product to the order.'
  if (!canSubmit.value || saving.value || !existingOrder.value) return
  clear(); saving.value = true
  try {
    const payload: UpdateOrderPayload = {
      clientId: selectedClient.value!.id,
      expectedUpdatedAt: existingOrder.value.updatedAt,
      notes: notes.value.trim() || null,
      items: selectedLines.value.map(line => ({ productId: line.product.id, quantity: line.quantity })),
    }
    const order = await api.orders.update(orderId.value, payload)
    clearDraft()
    savedForm.value = formSnapshot()
    setSuccess(`Order ${order.orderNumber || order.id} updated`)
    await navigateTo(`/orders/${order.id}`)
  } catch (error) {
    submitError.value = error instanceof Error ? error.message : 'Could not save the order. Your changes are still here; please try again.'
  } finally { saving.value = false }
}

watch(clientSearch, (query) => {
  clearTimeout(clientTimer)
  clientIndex.value = -1
  clientTimer = setTimeout(() => searchClients(query.trim()), query.trim() ? 250 : 0)
})
watch([productSearch, selectedCategory, selectedBrand, availability, sortBy], () => {
  activeProductIndex.value = -1
  clearTimeout(productTimer)
  productTimer = setTimeout(() => loadProducts(true), productSearch.value ? 250 : 0)
})
onMounted(() => {
  window.addEventListener('beforeunload', warnBeforeUnload)
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('flash-toast-action', onFlashToastAction)
})

onNuxtReady(async () => {
  loading.value = true
  try {
    const order = await api.orders.get(orderId.value)
    const [categoryResult, brandResult] = await Promise.all([
      api.categories.list({ page: 1, limit: 100, sortBy: 'name', sortOrder: 'asc' }),
      api.brands.list({ page: 1, limit: 100, sortBy: 'name', sortOrder: 'asc' }),
      searchClients(''),
      loadProducts(true),
    ])
    categories.value = categoryResult.data
    brands.value = brandResult.data
    if (await hydrateOrder(order)) {
      savedForm.value = formSnapshot()
      await restoreDraft(order)
    }
  } catch (error) { setError(error) }
  finally { loading.value = false }
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnBeforeUnload)
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('flash-toast-action', onFlashToastAction)
  clearTimeout(clientTimer); clearTimeout(productTimer)
  if (undoTimer) clearTimeout(undoTimer)
  if (highlightTimer) clearTimeout(highlightTimer)
  clientRequest++; productRequest++
})
const ask = useConfirmation()
</script>

<template>
  <main class="edit-order-page">
    <p v-if="anotherEditor" role="status">Another team member is editing this order. Check for changes before saving.</p>
    <header class="edit-order-header"><nav aria-label="Breadcrumb"><NuxtLink :to="`/orders/${orderId}`">← {{ existingOrder?.orderNumber || 'Order' }}</NuxtLink></nav><div class="edit-order-heading"><h1>Edit order {{ existingOrder?.orderNumber || '' }}</h1><OrderStatus v-if="existingOrder" :value="existingOrder.status" /></div></header>
    <FlashAlerts /><AdminPageSkeleton v-if="loading" variant="form" />
    <template v-else>
      <div class="edit-order-grid"><div class="edit-order-main">
        <section class="edit-panel" aria-labelledby="items-title">
          <header class="edit-panel-heading"><div><h2 id="items-title">Order items</h2><small v-if="locallySaved" role="status">Saved in this tab</small><p>{{ selectedLines.length }} {{ selectedLines.length === 1 ? 'product' : 'products' }} · {{ totalQuantity }} {{ totalQuantity === 1 ? 'unit' : 'units' }}</p></div><div class="d-flex flex-wrap gap-2">
            <button v-if="clipboard.length" type="button" class="btn btn-outline-secondary" :disabled="pending || saving || !selectedClient" @click="paste(lines,productMap)">Paste items ({{ clipboard.length }})</button>
            <button type="button" class="btn btn-outline-secondary" @click="openCatalog">Add products</button></div></header>
          <p v-if="!selectedLines.length" class="edit-empty">No products in this order.</p>
          <TransitionGroup v-else tag="div" name="record" class="edit-lines"><article v-for="line in selectedLines" :key="line.product.id" class="edit-line">
            <div class="edit-product"><img v-if="productImage(line.product)" :src="productImage(line.product)" alt="" loading="lazy"><div><strong>{{ line.product.name }}</strong><small>{{ line.product.sku }}</small></div></div>
            <div class="edit-line-values"><label><span>Qty</span><input :value="line.quantity" type="number" min="1" max="9999" :aria-label="`Quantity of ${line.product.name}`" :disabled="!selectedClient" @focus="beginQuantityEdit(line.product.id)" @input="updateQuantityWhileTyping(line.product.id, $event)" @change="setQuantity(line.product.id, $event)" @blur="setQuantity(line.product.id, $event)"></label><div><span>Unit price</span><strong>{{ line.unitPrice === null ? '—' : formatMoney(line.unitPrice) }}</strong></div><div><span>Line total</span><strong>{{ line.total === null ? '—' : formatMoney(line.total) }}</strong></div></div>
            <p v-if="exceedsAvailableStock(line.product, line.quantity)" class="edit-stock" role="status">{{ stockFor(line.product) }} available for this order{{ orderStatus === 'CONFIRMED' ? '; stock is adjusted when you save.' : '; stock is checked on confirmation.' }}</p><button type="button" class="edit-remove" :aria-label="`Remove item ${line.product.name}`" @click="removeLine(line.product.id)">Remove item</button>
          </article></TransitionGroup>
          <label class="edit-notes" for="order-notes">Order notes<textarea id="order-notes" v-model="notes" class="form-control" rows="3" maxlength="4000" placeholder="Add order notes" /></label>
        </section>
      </div><aside class="edit-order-side">
        <section class="co-panel co-customer-panel" aria-labelledby="customer-title">
          <div class="co-section-heading"><div><h2 id="customer-title">Business customer</h2></div></div>
          <div v-if="selectedClient" class="co-customer-card">
            <span class="co-customer-icon"><i class="bi bi-buildings" /></span>
            <div class="co-customer-details"><strong>{{ selectedClient.companyName || selectedClient.name }}</strong><span>{{ [selectedClient.email, selectedClient.phone].filter(Boolean).join(' · ') || selectedClient.name }}</span></div>
            <button class="co-text-button" type="button" @click="clearClient">Change customer</button>
          </div>
          <div v-else class="co-customer-picker">
            <label class="co-search-field" for="order-client-search"><i class="bi bi-search" /><input id="order-client-search" v-model="clientSearch" type="search" autocomplete="off" placeholder="Search company, email or contact…" aria-controls="client-results" :aria-expanded="showCustomerResults" @focus="customerOpen = true" @keydown="onCustomerKeydown"><span v-if="clientLoading" class="spinner-border spinner-border-sm" aria-label="Searching" /></label>
            <div v-if="showCustomerResults" id="client-results" class="co-customer-results" role="listbox" aria-label="Business customers">
              <button v-for="(client, index) in clients" :key="client.id" type="button" role="option" :aria-selected="index === clientIndex" :class="{ 'is-active': index === clientIndex }" @mousedown.prevent="selectClient(client)"><span class="co-result-avatar"><i class="bi bi-building" /></span><span><strong>{{ client.companyName || client.name }}</strong><small>{{ [client.email, client.name !== client.companyName ? client.name : ''].filter(Boolean).join(' · ') }}</small></span><i class="bi bi-arrow-up-left co-result-arrow" /></button>
              <AdminContentSkeleton v-if="clientLoading && !clients.length" label="Searching customers" :rows="3" /><div v-if="!clientLoading && !clients.length" class="co-result-empty">{{ clientSearch ? 'No business customers match that search.' : 'No active business customers found.' }}<NuxtLink to="/clients">Manage customers</NuxtLink></div>
            </div>
            <p v-if="submitAttempted && customerError" class="co-error" role="alert"><i class="bi bi-exclamation-circle" />{{ customerError }}</p>
          </div>
          <p v-if="!selectedClient" class="co-customer-hint"><i class="bi bi-info-circle" />Select an active business customer to unlock product addition and confirm wholesale pricing.</p>
          <p v-if="selectedClient?.address" class="co-address"><i class="bi bi-geo-alt" />{{ selectedClient.address }}</p>
        </section>

        <section class="edit-total"><span>Order total</span><strong>{{ selectedClient ? formatMoney(estimatedTotal) : 'Select customer' }}</strong><template v-if="estimatedDiscount > 0"><small>Subtotal {{ formatMoney(subtotal) }}</small><small>Discount −{{ formatMoney(estimatedDiscount) }}</small></template><small v-if="estimatedDiscount > 0">Estimated total; the final amount is calculated when saved.</small><small v-else>Prices are recalculated when saved.</small></section>
      </aside></div>
      <AdminActionBar position="fixed" class="edit-savebar">
        <template #leading><div class="action-total"><span>Order total</span><strong>{{ selectedClient ? formatMoney(estimatedTotal) : 'Select customer' }}</strong></div></template>
        <template #status><p v-if="orderStatus === 'CONFIRMED'">Stock quantities are adjusted when you save.</p><p v-if="submitError" class="edit-error" role="alert">{{ submitError }}</p></template>
        <AdminFormActions :saving="saving" :disabled="!canSubmit" submit-type="button" cancel-label="Discard changes" :cancel-to="`/orders/${orderId}`" @primary="submit" />
      </AdminActionBar>
      <AdminDrawer v-model="catalogOpen" title="Add products" width="1000px">
        <section class="co-panel co-catalog-panel" aria-labelledby="catalog-title">
          <div class="co-section-heading co-catalog-heading"><div><h2 id="catalog-title">Product catalog</h2><p>Search the catalog or add directly by SKU.</p></div><span class="co-result-count">{{ productTotal }} results</span></div>
          <div class="co-search-toolbar">
            <div class="co-search-field co-product-search"><i class="bi bi-search" /><input id="product-search" v-model="productSearch" type="search" placeholder="Search product, SKU, brand or barcode…" aria-label="Search products" @keydown="onProductSearchKeydown"><kbd>⌘ K</kbd><button v-if="productSearch" type="button" class="co-search-clear" aria-label="Clear product search" @click="productSearch = ''; focusProductSearch()"><i class="bi bi-x-lg" /></button></div>
            <form class="co-quick-sku" @submit.prevent="quickAddBySku"><label for="quick-sku"><i class="bi bi-upc-scan" /><span>Quick Add</span></label><input id="quick-sku" v-model="quickSku" type="search" autocomplete="off" placeholder="Enter SKU" aria-label="Quick add product by SKU" :disabled="!selectedClient"><button type="submit" :disabled="!selectedClient || quickSkuLoading || !quickSku.trim()" :aria-label="quickSkuLoading ? 'Looking up SKU' : selectedClient ? 'Add by SKU' : 'Select a customer before adding by SKU'"><span v-if="quickSkuLoading" class="spinner-border spinner-border-sm" /><i v-else class="bi bi-arrow-return-left" /></button></form>
          </div>
          <p class="co-keyboard-hint">Search: ↑ ↓ to navigate · Enter to add <span>Quick Add: ⌘/Ctrl + Shift + K</span></p>
          <p v-if="quickSkuFeedback" class="co-inline-feedback" role="status"><i class="bi bi-check-circle" />{{ quickSkuFeedback }}</p>
          <p v-if="quickSkuError" class="co-error co-quick-error" role="alert"><i class="bi bi-exclamation-circle" />{{ quickSkuError }}</p>
          <div class="co-filter-row">
            <label><span class="visually-hidden">Category</span><select v-model="selectedCategory" aria-label="Filter by category"><option value="">All categories</option><option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option></select></label>
            <label><span class="visually-hidden">Brand</span><select v-model="selectedBrand" aria-label="Filter by brand"><option value="">All brands</option><option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option></select></label>
            <label><span class="visually-hidden">Availability</span><select v-model="availability" aria-label="Filter by availability"><option value="">Any availability</option><option value="stock">In stock</option><option value="out">Out of stock</option></select></label>
            <label class="co-sort"><span class="visually-hidden">Sort products</span><select v-model="sortBy" aria-label="Sort products"><option v-for="option in sortOptions" :key="option.value" :value="option.value" :disabled="option.value.startsWith('businessPrice-') && !selectedClient">{{ option.label }}</option></select></label>
            <button v-if="productSearch || selectedCategory || selectedBrand || availability || sortBy !== 'name-asc'" class="co-reset-button" type="button" @click="resetFilters">Reset</button>
          </div>
          <div v-if="bulkSelection.length" class="co-bulk-bar"><span><i class="bi bi-check2-square" /> {{ bulkSelection.length }} selected<span v-if="visibleSelectedCount !== bulkSelection.length"> ({{ visibleSelectedCount }} on this page)</span></span><div><button type="button" class="co-bulk-clear" @click="bulkSelection = []">Clear</button><button type="button" class="co-bulk-add" :disabled="!selectedClient" :title="selectedClient ? '' : 'Select a business customer to add products'" @click="addSelectedProducts"><i class="bi bi-plus-lg" /> Add selected</button></div></div>
          <p v-if="!selectedClient" class="co-add-disabled-hint">Select a customer above to enable Add, Quick Add, and bulk add.</p>
          <div v-if="productLoading && hasLoadedProducts" class="co-refresh-status" role="status"><span class="spinner-border spinner-border-sm" /> Updating catalog…</div>
          <div v-if="catalogError" class="co-catalog-error" role="alert"><i class="bi bi-exclamation-triangle" /><span>{{ catalogError }}</span><button type="button" @click="loadProducts(true)">Retry</button></div>
          <AdminContentSkeleton v-else-if="productLoading && !hasLoadedProducts" label="Loading product catalog" variant="catalog" />
          <div v-else-if="!products.length" class="co-empty"><span><i class="bi bi-search" /></span><strong>No products found</strong><p>Try a different search or clear a filter.</p><button type="button" @click="resetFilters">Clear filters</button></div>
          <div v-else class="card border-0 shadow-sm co-catalog-table-card">
            <div class="table-responsive co-table-scroll">
            <table class="table table-hover align-middle mb-0 co-product-table">
              <thead class="table-light"><tr><th scope="col"><span class="visually-hidden">Select</span></th><th scope="col">Product</th><th scope="col">SKU</th><th scope="col">Brand / category</th><th scope="col">Stock</th><th scope="col" class="co-price-heading">Unit price</th><th scope="col" class="co-action-heading">Action</th></tr></thead>
              <tbody>
                <tr v-for="(product, index) in products" :key="product.id" :class="{ 'is-out-of-stock': isOutOfStock(product), 'is-added': quantityInOrder(product.id), 'is-selected': bulkSelection.includes(product.id), 'is-keyboard-active': activeProductIndex === index, 'is-just-added': recentlyAddedId === product.id }" :aria-selected="activeProductIndex === index">
                  <td class="co-select-cell"><input type="checkbox" :checked="bulkSelection.includes(product.id)" :disabled="isOutOfStock(product)" :aria-label="isOutOfStock(product) ? `${product.name} is out of stock` : `Select ${product.name} for bulk add`" @change="toggleBulkSelection(product, ($event.target as HTMLInputElement).checked)"></td>
                  <td class="co-product-cell"><div class="co-table-product"><div v-if="productImage(product)" class="co-table-thumb"><img :src="productImage(product)" alt="" loading="lazy"></div><div class="co-table-product-copy"><strong>{{ product.name }}</strong><small>SKU {{ product.sku }}</small></div></div></td>
                  <td class="co-sku-cell"><code>{{ product.sku }}</code><button type="button" class="co-copy-sku" :aria-label="`Copy SKU ${product.sku}`" @click="copySku(product.sku)"><i class="bi bi-copy" /></button></td>
                  <td class="co-brand-cell">{{ product.brand?.name || '—' }}<small>{{ product.category?.name || '' }}</small></td>
                  <td><span class="co-product-stock" :class="{ 'is-low': stockFor(product) !== null && stockFor(product)! <= 5, 'is-out': stockFor(product) === 0 }"><span />{{ stockLabel(product) }}</span></td>
                  <td class="co-table-price"><template v-if="selectedClient">{{ formatMoney(unitPriceFor(product)) }}<small> / {{ product.unit }}</small></template><span v-else class="co-price-locked">Select customer</span></td>
                  <td class="co-table-action"><span v-if="quantityInOrder(product.id)" class="co-row-added">{{ quantityInOrder(product.id) }} in order</span><button type="button" class="co-add-button" :disabled="!selectedClient || isOutOfStock(product)" :aria-label="`Add ${product.name} to order`" @click="addProduct(product)">{{ isOutOfStock(product) ? 'Out of stock' : 'Add' }}</button></td>
                </tr>
              </tbody>
            </table>
            </div>
          </div>
          <button v-if="hasMoreProducts && !productLoading" class="co-load-more" type="button" :disabled="loadingMore" @click="loadProducts(false)"><span v-if="loadingMore" class="spinner-border spinner-border-sm" />{{ loadingMore ? 'Loading…' : `Load more · ${productTotal - products.length} remaining` }}</button>
        </section>
      </AdminDrawer>
    </template>
  </main>
</template>

<style scoped src="~/assets/css/order-editor.css"></style>
