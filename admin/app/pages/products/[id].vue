<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import AdminActionBar from '~/components/ui/actions/AdminActionBar.vue'
import type { Brand, Category, UpdateProductPayload } from '~/utils/api/types'
import { onBeforeRouteLeave } from 'vue-router'

const route = useRoute()
const api = useApi()
const purchasePrice = ref<string | number>('')
const originalCost = ref('')
const costChanged = () => String(purchasePrice.value) !== originalCost.value
const inventoryAccess = useAuthStore()
const { setError, setSuccess, clear } = useFlash()

const id = computed(() => String(route.params.id))
const brands = ref<Brand[]>([])
const categories = ref<Category[]>([])
const categoryLabel = useCategoryLabel(categories)
const loading = ref(true)
const saving = ref(false)
const currency = ref('USD')
const savedLabel = ref('')

const form = reactive<UpdateProductPayload & { isActive?: boolean }>({
  name: '',
  sku: '',
  retailPrice: '',
  businessPrice: '',
  description: '',
  barcode: '',
  brandId: null,
  categoryId: null,
  unit: 'pcs',
  weightGrams: null,
  inventoryQuantity: 0,
  isActive: true,
})
const descriptionModel = computed({
  get: () => form.description ?? '',
  set: (value: string) => { form.description = value },
})

const draft = useFormDraft(`mks-admin:product:${id.value}`, form, costChanged)
let canLeave = false
onBeforeRouteLeave(() => canLeave || loading.value || draft.confirmLeave())

async function load() {
  loading.value = true
  try {
    const [product, b, c] = await Promise.all([
      api.products.get(id.value),
      api.brands.list({ limit: 100 }),
      api.categories.list({ limit: 100 }),
    ])
    brands.value = b.data
    categories.value = c.data
    savedLabel.value = product.name
    originalCost.value = product.purchasePrice ?? ''
    purchasePrice.value = originalCost.value
    currency.value = product.currency || 'USD'
    Object.assign(form, {
      name: product.name,
      sku: product.sku,
      retailPrice: product.retailPrice,
      businessPrice: product.businessPrice,
      description: product.description || '',
      barcode: product.barcode || '',
      brandId: product.brandId,
      categoryId: product.categoryId,
      unit: product.unit,
      weightGrams: product.weightGrams ?? null,
      inventoryQuantity: product.inventory?.quantity ?? 0,
      isActive: product.isActive,
    })
    draft.initialize()
  } catch (e) {
    deleteModalOpen.value = false
    setError(e)
  } finally {
    loading.value = false
  }
}

async function submit() {
  clear()
  saving.value = true
  try {
    await api.products.update(id.value, {
      name: form.name,
      sku: form.sku,
      ...(inventoryAccess.hasPermission('pricing.update') ? {
        retailPrice: String(form.retailPrice),
        businessPrice: String(form.businessPrice),
        ...(inventoryAccess.hasPermission('pricing.read') && costChanged()
          ? { purchasePrice: purchasePrice.value === '' ? null : String(purchasePrice.value) } : {}),
      } : {}),
      description: form.description || null,
      barcode: form.barcode || null,
      brandId: form.brandId || null,
      categoryId: form.categoryId || null,
      unit: form.unit,
      weightGrams: form.weightGrams ? Number(form.weightGrams) : null,
      inventoryQuantity: Number(form.inventoryQuantity),
    })
    originalCost.value = String(purchasePrice.value)
    draft.markSaved()
    setSuccess('Product updated')
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

const deleting = ref(false)
const deleteModalOpen = ref(false)

async function removeProduct() {
  deleteModalOpen.value = true
}

async function confirmDeleteProduct() {
  clear()
  deleting.value = true
  try {
    await api.products.remove(id.value)
    deleteModalOpen.value = false
    canLeave = true
    setSuccess('Product deleted')
    await navigateTo('/products')
  } catch (e) {
    deleteModalOpen.value = false
    setError(e)
  } finally {
    deleting.value = false
  }
}

onNuxtReady(load)
</script>

<template>
  <div class="product-editor">
    <div class="page-header editor-header"><div><NuxtLink to="/products" class="back-link"><i class="bi bi-arrow-left" /> Products</NuxtLink><div class="eyebrow">CATALOG / PRODUCT</div><h1 class="page-title">Edit product</h1><p class="page-subtitle">Update the listing details, pricing and photos.</p></div><div class="edit-product-meta"><RecordStar v-if="!loading && savedLabel" resource="products" :id="id" :label="savedLabel" /><span class="draft-save-state" :class="{ 'is-unsaved': draft.dirty }"><i class="bi" :class="draft.dirty ? 'bi-cloud-arrow-up' : 'bi-check-circle'" />{{ draft.status || (draft.dirty ? 'Unsaved changes' : 'All changes saved') }}</span><ActiveBadge :active="!!form.isActive" /><span v-if="form.sku" class="sku-pill"><i class="bi bi-upc" /> {{ form.sku }}<CopyValue :value="form.sku" label="SKU" /></span></div></div>
    <FlashAlerts />
    <AdminModal v-model="deleteModalOpen" title="Delete product" description="Remove this product from the catalog permanently.">
      <div class="confirm-delete-content"><span class="confirm-delete-icon"><i class="bi bi-trash3" /></span><p>Permanently delete <strong>“{{ form.name }}”</strong>? Existing orders will keep their saved item details.</p></div>
      <template #footer><button type="button" class="btn btn-outline-secondary" :disabled="deleting" @click="deleteModalOpen = false">Cancel</button><button type="button" class="btn btn-danger" :disabled="deleting" @click="confirmDeleteProduct"><i class="bi bi-trash3 me-1" />{{ deleting ? 'Deleting…' : 'Delete product' }}</button></template>
    </AdminModal>
    <AdminPageSkeleton v-if="loading" variant="product-editor" />
    <template v-else>
      <section class="editor-panel editor-media-panel"><header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-images" /></span><div><h2>Product photos</h2><p>Manage the images shown in your catalog.</p></div></header><ProductImagesManager :product-id="id" /></section>
      <form class="product-editor-form edit-editor-form" @submit.prevent="submit">
        <div class="editor-main">
          <section class="editor-panel"><header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-card-text" /></span><div><h2>Product details</h2><p>Keep the listing clear and easy to find.</p></div></header><div class="editor-fields"><div class="editor-field editor-field-wide"><label for="product-name" class="form-label">Product name <span class="required-mark">*</span></label><input id="product-name" v-model="form.name" class="form-control" required maxlength="200"></div><div class="editor-field editor-field-wide"><label class="form-label">Description <span class="optional-mark">Optional</span></label><ProductDescriptionEditor v-model="descriptionModel" :product-id="id" /></div><div class="editor-field"><label for="product-brand" class="form-label">Brand <span class="optional-mark">Optional</span></label><select id="product-brand" v-model="form.brandId" class="form-select"><option :value="null">No brand</option><option v-for="b in brands" :key="b.id" :value="b.id">{{ b.name }}</option></select></div><div class="editor-field"><label for="product-category" class="form-label">Category <span class="optional-mark">Optional</span></label><select id="product-category" v-model="form.categoryId" class="form-select"><option :value="null">No category</option><option v-for="c in categories" :key="c.id" :value="c.id">{{ categoryLabel(c) }}</option></select></div></div></section>
        </div>
        <aside class="editor-side">
          <section class="editor-panel"><header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-tag" /></span><div><h2>Pricing</h2><p>Price by customer type.</p></div></header><div class="editor-fields editor-fields-one"><div class="editor-field"><label for="retail-price" class="form-label">Retail price <span class="required-mark">*</span></label><div class="input-with-suffix"><input id="retail-price" :disabled="!inventoryAccess.hasPermission('pricing.update')" v-model="form.retailPrice" class="form-control" type="number" min="0" step="0.01" required><span>{{ currency }}</span></div></div><div class="editor-field"><label for="business-price" class="form-label">Business price <span class="required-mark">*</span></label><div class="input-with-suffix"><input id="business-price" :disabled="!inventoryAccess.hasPermission('pricing.update')" v-model="form.businessPrice" class="form-control" type="number" min="0" step="0.01" required><span>{{ currency }}</span></div></div><div v-if="inventoryAccess.hasPermission('pricing.read')" class="editor-field">
              <label for="purchase-price" class="form-label">Purchase price per unit</label>
              <div class="input-with-suffix"><input id="purchase-price" v-model="purchasePrice" :disabled="!inventoryAccess.hasPermission('pricing.update')" class="form-control" type="number" min="0" max="9999999999.99" step="0.01" placeholder="Optional"><span>{{ currency }}</span></div>
            </div>
            <div class="editor-field"><label for="product-unit" class="form-label">Unit <span class="required-mark">*</span></label><input id="product-unit" v-model="form.unit" class="form-control" required></div><div class="editor-field"><label for="product-weight" class="form-label">Weight <span class="optional-mark">Optional</span></label><div class="input-with-suffix"><input id="product-weight" v-model.number="form.weightGrams" class="form-control" type="number" min="1" step="1" placeholder="e.g. 50"><span>g</span></div><small class="field-hint">Shown in the product details and on invoices.</small></div></div></section>
          <section class="editor-panel"><header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-upc-scan" /></span><div><h2>Inventory & identifiers</h2><p>Set the current stock and product codes.</p></div></header><div class="editor-fields editor-fields-one"><div class="editor-field"><label for="product-stock" class="form-label">Stock quantity</label><input id="product-stock" v-model.number="form.inventoryQuantity" type="number" min="0" step="1" class="form-control" required><small class="field-hint">The change is recorded in inventory history.</small></div><div class="editor-field"><label for="product-sku" class="form-label">SKU <span class="required-mark">*</span></label><input id="product-sku" v-model="form.sku" class="form-control" required></div><div class="editor-field"><label for="product-barcode" class="form-label">Barcode <span class="optional-mark">Optional</span></label><input id="product-barcode" v-model="form.barcode" class="form-control" inputmode="numeric"></div></div></section>
        </aside>
        <ProductPriceHistory :currency="currency" v-if="inventoryAccess.hasPermission('audit.read') && inventoryAccess.hasPermission('pricing.read')" :id="id" :key="'price-' + id" />
        <ProductMovements v-if="inventoryAccess.hasPermission('inventory.read')" :id="id" :key="id"/>
        <AdminActionBar position="sticky">
          <template #leading><AdminActionButton variant="danger" icon="bi-trash3" :disabled="saving" :loading="deleting" loading-label="Deleting…" @click="removeProduct">Delete product</AdminActionButton></template>
          <template #status><span class="draft-save-state" :class="{ 'is-unsaved': draft.dirty }"><i class="bi" :class="draft.dirty ? 'bi-cloud-arrow-up' : 'bi-check-circle'" />{{ draft.status || (draft.dirty ? 'Unsaved changes' : 'All changes saved') }}</span></template>
          <AdminFormActions cancel-to="/products" :saving="saving" :disabled="deleting" :cancel-disabled="deleting" submit-icon="bi-check2" />
        </AdminActionBar>
      </form>
    </template>
  </div>
</template>
