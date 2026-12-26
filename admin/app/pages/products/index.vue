<script setup lang="ts">
import { formatMoney } from '~/utils/format'
import DataTableRowActions from '~/components/ui/table/DataTableRowActions.vue'
import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
import type { PaginatedMeta, Product } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess } = useFlash()

const loading = ref(true)
const showCost = useAuthStore().hasPermission('pricing.read')
const tableColumns: DataTableColumn<Product>[] = [
  { key: 'mainImage', label: 'Image', width: '64px' },
  { key: 'name', label: 'Product', minWidth: '220px' },
  { key: 'sku', label: 'SKU', width: '150px' },
  { key: 'retailPrice', label: 'Retail', align: 'right', width: '140px' },
  { key: 'businessPrice', label: 'Business', align: 'right', width: '140px' },
  ...(showCost ? [{ key: 'purchasePrice' as const, label: 'Purchase', align: 'right' as const, width: '130px' }] : []),
  { key: 'inventory', label: 'Stock', align: 'right', width: '90px' },
  { key: 'isActive', label: 'Status', width: '100px' },
]
const items = ref<Product[]>([])
const meta = ref<PaginatedMeta | null>(null)
const search = ref('')
const page = ref(1)
const categoryId = ref('')
const brandId = ref('')
const statusFilter = ref('all')
const stockFilter = ref('all')
const sortBy = ref('createdAt')
useListReturn(loading, { search, page, categoryId, brandId, statusFilter, stockFilter, sortBy })
const categories = ref<import('~/utils/api/types').Category[]>([])
const categoryLabel = useCategoryLabel(categories)
const brands = ref<import('~/utils/api/types').Brand[]>([])
const selectedIds = ref<string[]>([])
const bulkSaving = ref(false)
const productPendingDelete = ref<Product | null>(null)
const deleteModalOpen = ref(false)
const deleting = ref(false)
const previewOpen = ref(false)
const previewLoading = ref(false)
const previewProduct = ref<Product | null>(null)
const rowActivation = useTableRowActivation()


const tableError = ref<string | null>(null)
let loadSequence = 0
async function load() {
  const sequence = ++loadSequence
  tableError.value = null
  loading.value = true
  try {
    const res = await api.products.list({
      page: page.value,
      limit: 20,
      search: search.value || undefined,
      categoryId: categoryId.value || undefined,
      brandId: brandId.value || undefined,
      isActive: statusFilter.value === 'all' ? undefined : statusFilter.value === 'active',
      inStock: stockFilter.value === 'all' || stockFilter.value === 'low' ? undefined : stockFilter.value === 'in',
      lowStock: stockFilter.value === 'low' || undefined,
      sortBy: sortBy.value === 'oldest' ? 'createdAt' : sortBy.value,
      sortOrder: sortBy.value === 'oldest' ? 'asc' : sortBy.value === 'createdAt' ? 'desc' : 'asc',
    })
    if (sequence !== loadSequence) return
    items.value = res.data
    meta.value = res.meta
  } catch (e) {
    if (sequence !== loadSequence) return
    tableError.value = e instanceof Error ? e.message : 'Unable to load records'
    setError(e)
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

async function loadFilters() {
  try {
    const [categoryList, brandList] = await Promise.all([
      api.categories.list({ page: 1, limit: 100 }),
      api.brands.list({ page: 1, limit: 100 }),
    ])
    categories.value = categoryList.data
    brands.value = brandList.data
  } catch (e) {
    setError(e)
  }
}

async function toggleStatus(product: Product) {
  try {
    await api.products.updateStatus(product.id, { isActive: !product.isActive })
    setSuccess(`Product ${product.isActive ? 'deactivated' : 'activated'}`)
    await load()
  } catch (e) {
    setError(e)
  }
}

function removeProduct(product: Product) {
  productPendingDelete.value = product
  deleteModalOpen.value = true
}

async function confirmDeleteProduct() {
  if (!productPendingDelete.value) return
  deleting.value = true
  try {
    await api.products.remove(productPendingDelete.value.id)
    deleteModalOpen.value = false
    productPendingDelete.value = null
    setSuccess('Product deleted')
    await load()
  } catch (e) {
    deleteModalOpen.value = false
    setError(e)
  } finally {
    deleting.value = false
  }
}

function onPage(p: number) {
  page.value = p
  load()
}

function applyFilters() {
  page.value = 1
  selectedIds.value = []
  load()
}



async function setSelectedStatus(isActive: boolean) {
  if (!selectedIds.value.length) return
  bulkSaving.value = true
  try {
    const results = await Promise.allSettled(selectedIds.value.map(id => api.products.updateStatus(id, { isActive })))
    const succeeded = results.filter(result => result.status === 'fulfilled').length
    const failed = results.length - succeeded
    selectedIds.value = []
    if (succeeded) setSuccess(`${succeeded} product${succeeded === 1 ? '' : 's'} ${isActive ? 'activated' : 'deactivated'}`)
    if (failed) setError(`${failed} product${failed === 1 ? '' : 's'} could not be updated`)
    await load()
  } finally {
    bulkSaving.value = false
  }
}

function thumbSrc(product: Product) {
  return product.mainImage?.urls.thumb.jpeg || product.mainImage?.urls.thumb.webp || ''
}

async function openPreview(product: Product) {
  previewProduct.value = product
  previewOpen.value = true
  previewLoading.value = true
  try {
    previewProduct.value = await api.products.get(product.id)
  } catch (e) {
    setError(e)
  } finally {
    previewLoading.value = false
  }
}

onNuxtReady(() => { load(); loadFilters() })
useAiPageContext(()=>({ids:selectedIds.value.slice(),filters:[statusFilter.value,stockFilter.value].join(", ")}))
</script>

<template>
  <div>
    <AdminPageHeader title="Products" description="Manage your product catalog."><template #actions><NuxtLink to="/products/new" class="btn btn-primary btn-sm page-header-action">
        <i class="bi bi-plus-lg" /> Add product
      </NuxtLink></template></AdminPageHeader>

    <FlashAlerts />

    <AdminModal v-model="deleteModalOpen" title="Delete product" description="Remove this product from the catalog permanently.">
      <div class="confirm-delete-content"><span class="confirm-delete-icon"><i class="bi bi-trash3" /></span><p>Permanently delete <strong>“{{ productPendingDelete?.name }}”</strong>? Existing orders will keep their saved item details.</p></div>
      <template #footer><button type="button" class="btn btn-outline-secondary" :disabled="deleting" @click="deleteModalOpen = false">Cancel</button><button type="button" class="btn btn-danger" :disabled="deleting" @click="confirmDeleteProduct"><i class="bi bi-trash3 me-1" />{{ deleting ? 'Deleting…' : 'Delete product' }}</button></template>
    </AdminModal>



    <div v-if="selectedIds.length" class="product-bulk-bar"><span><strong>{{ selectedIds.length }}</strong> selected</span><div><button type="button" class="btn btn-sm btn-outline-secondary" :disabled="bulkSaving" @click="setSelectedStatus(true)">Activate</button><button type="button" class="btn btn-sm btn-outline-secondary" :disabled="bulkSaving" @click="setSelectedStatus(false)">Deactivate</button><button type="button" class="btn btn-sm btn-link" :disabled="bulkSaving" @click="selectedIds = []">Clear selection</button></div></div>

    <DataTable table-id="products" :has-active-filters="!!(search || categoryId || brandId || statusFilter !== 'all' || stockFilter !== 'all')" :columns="tableColumns" :rows="items" :meta="meta" :loading="loading" :error="tableError" @retry="load()" :show-page-size="false" @page-change="onPage" @row-activate="openPreview" selectable v-model:selected-ids="selectedIds">
      <template #toolbar>
    <form class="product-filter-bar" @submit.prevent="applyFilters">
      <div class="product-search-field"><i class="bi bi-search" /><input v-model="search" class="form-control" placeholder="Search products or SKU…"></div>
      <select v-model="categoryId" class="form-select" aria-label="Filter by category"><option value="">All categories</option><option v-for="category in categories" :key="category.id" :value="category.id">{{ categoryLabel(category) }}</option></select>
      <select v-model="brandId" class="form-select" aria-label="Filter by brand"><option value="">All brands</option><option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option></select>
      <select v-model="statusFilter" class="form-select" aria-label="Filter by product status"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
      <select v-model="stockFilter" class="form-select" aria-label="Filter by stock"><option value="all">Any stock</option><option value="in">In stock</option><option value="out">Out of stock</option><option value="low">Low stock</option></select>
      <select v-model="sortBy" class="form-select product-sort-select" aria-label="Sort products"><option value="createdAt">Created: newest first</option><option value="oldest">Created: oldest first</option><option value="name">Name A–Z</option><option value="retailPrice">Price low to high</option></select>
      <button type="submit" class="btn btn-outline-secondary">Apply filters</button>
    </form>
      </template>
      <template #cell-mainImage="{ row: p }">
                <div class="product-list-thumb">
                  <img
                    v-if="thumbSrc(p)"
                    :src="thumbSrc(p)"
                    :alt="p.mainImage?.alt || p.name"
                    loading="lazy"
                  >
                  <span v-else class="product-list-thumb-empty">
                    <i class="bi bi-image" />
                  </span>
                </div>
              </template>
      <template #cell-name="{ row: p }">
                {{ p.name }}
              </template>
      <template #cell-sku="{ row: p }"><code>{{ p.sku }}</code></template>
      <template #cell-retailPrice="{ row: p }"><QuickPrice :product="p" field="retailPrice" @saved="p.retailPrice=$event" /></template>
      <template #cell-purchasePrice="{ row: p }">{{ p.purchasePrice == null ? '—' : formatMoney(p.purchasePrice, p.currency) }}</template>
      <template #cell-businessPrice="{ row: p }"><QuickPrice :product="p" field="businessPrice" @saved="p.businessPrice=$event" /></template>
      <template #cell-inventory="{ row: p }">{{ p.inventory?.quantity ?? '—' }}</template>
      <template #cell-isActive="{ row: p }"><ActiveBadge :active="p.isActive" /></template>
      <template #actions="{ row: p }"><DataTableRowActions>
                <div class="product-row-actions">
                  <NuxtLink :to="`/products/${p.id}`" class="btn btn-sm btn-outline-primary">Edit</NuxtLink>
                  <button type="button" class="btn btn-sm btn-outline-secondary" @click="toggleStatus(p)">
                    {{ p.isActive ? 'Deactivate' : 'Activate' }}
                  </button>
                  <button type="button" class="btn btn-sm btn-outline-danger" @click="removeProduct(p)">
                    Delete
                  </button>
                </div>
              </DataTableRowActions></template>
    </DataTable>

    <AdminModal v-model="previewOpen" size="wide" :title="previewProduct?.name || 'Product details'" :description="previewProduct?.sku || 'Product details'">
      <div v-if="previewLoading" class="order-preview-skeleton"><span v-for="item in 6" :key="item" class="skeleton-shape skeleton-line" :class="`skeleton-line-${item % 3}`" /></div>
      <div v-else-if="previewProduct" class="product-preview">
        <img v-if="previewProduct.mainImage" :src="previewProduct.mainImage.urls.medium.webp || previewProduct.mainImage.urls.medium.jpeg" :alt="previewProduct.mainImage.alt || previewProduct.name">
        <div class="order-preview-overview"><div><span>SKU</span><strong>{{ previewProduct.sku }}</strong></div><div><span>Category</span><strong>{{ previewProduct.category?.name || '—' }}</strong></div><div><span>Brand</span><strong>{{ previewProduct.brand?.name || '—' }}</strong></div><div><span>Retail price</span><strong>{{ previewProduct.retailPrice }} {{ previewProduct.currency }}</strong></div><div><span>Business price</span><strong>{{ previewProduct.businessPrice }} {{ previewProduct.currency }}</strong></div><div v-if="showCost"><span>Purchase price</span><strong>{{ previewProduct.purchasePrice == null ? '—' : formatMoney(previewProduct.purchasePrice, previewProduct.currency) }}</strong></div><div><span>Weight</span><strong>{{ previewProduct.weightGrams ? previewProduct.weightGrams + ' g' : '—' }}</strong></div><div><span>Available stock</span><strong>{{ previewProduct.inventory?.quantity ?? '—' }} {{ previewProduct.unit }}</strong></div><div><span>Status</span><strong>{{ previewProduct.isActive ? 'Active' : 'Inactive' }}</strong></div></div>
        <p v-if="previewProduct.description" class="product-preview-description">{{ previewProduct.description }}</p>
      </div>
      <template #footer><button type="button" class="btn btn-outline-secondary" @click="previewOpen = false">Close</button><NuxtLink v-if="previewProduct" :to="`/products/${previewProduct.id}`" class="btn btn-primary">Edit product <i class="bi bi-arrow-up-right ms-1" /></NuxtLink></template>
    </AdminModal>
  </div>
</template>
