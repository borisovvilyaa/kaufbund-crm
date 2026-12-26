<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import AdminActionBar from '~/components/ui/actions/AdminActionBar.vue'
import type { Brand, Category, CreateProductPayload } from '~/utils/api/types'
import { onBeforeRouteLeave } from 'vue-router'

const api = useApi()
const purchasePrice = ref<string | number>('')
const originalCost = ref('')
const costChanged = () => String(purchasePrice.value) !== originalCost.value
const inventoryAccess = useAuthStore()
const { setError, setSuccess, clear } = useFlash()

const brands = ref<Brand[]>([])
const categories = ref<Category[]>([])
const categoryLabel = useCategoryLabel(categories)
const saving = ref(false)
const uploadingImages = ref(false)
const dragOver = ref(false)
const imageInput = ref<HTMLInputElement | null>(null)

type PendingImage = {
  file: File
  previewUrl: string
}

const selectedImages = ref<PendingImage[]>([])

const form = reactive<CreateProductPayload>({
  name: '',
  sku: '',
  retailPrice: '',
  businessPrice: '',
  description: '',
  barcode: '',
  brandId: undefined,
  categoryId: undefined,
  unit: 'pcs',
  weightGrams: undefined,
  initialQuantity: 0,
})

const draftState = reactive({ form, customSku: false })
const customSku = computed({
  get: () => draftState.customSku,
  set: (value: boolean) => { draftState.customSku = value },
})
const draft = useFormDraft('mks-admin:product:new', draftState, () => costChanged() || selectedImages.value.length > 0)
let canLeave = false

function resetForm() {
  Object.assign(form, {
    name: '', sku: '', retailPrice: '', businessPrice: '', description: '', barcode: '',
    brandId: undefined, categoryId: undefined, unit: 'pcs', weightGrams: undefined, initialQuantity: 0,
  })
  customSku.value = false
  for (const image of selectedImages.value) URL.revokeObjectURL(image.previewUrl)
  selectedImages.value = []
  purchasePrice.value = ''
  draft.markSaved()
}

onBeforeRouteLeave(() => canLeave || draft.confirmLeave())

onNuxtReady(async () => {
  try {
    const [b, c] = await Promise.all([
      api.brands.list({ limit: 100 }),
      api.categories.list({ limit: 100 }),
    ])
    brands.value = b.data
    categories.value = c.data
  } catch (e) {
    setError(e)
  } finally {
    draft.initialize()
  }
})

async function submit() {
  clear()
  saving.value = true
  try {
    const payload: CreateProductPayload = {
      name: form.name,
      retailPrice: String(form.retailPrice),
      businessPrice: String(form.businessPrice),
      ...(inventoryAccess.hasPermission('pricing.update') && purchasePrice.value !== ''
        ? { purchasePrice: String(purchasePrice.value) } : {}),
      unit: form.unit,
      initialQuantity: form.initialQuantity,
      brandId: form.brandId || undefined,
      categoryId: form.categoryId || undefined,
      barcode: form.barcode || undefined,
      description: form.description || undefined,
      ...(form.weightGrams ? { weightGrams: Number(form.weightGrams) } : {}),
    }
    if (customSku.value && form.sku?.trim()) {
      payload.sku = form.sku.trim()
    }
    const product = await api.products.create(payload)
    let photoError = ''

    if (selectedImages.value.length) {
      uploadingImages.value = true
      try {
        const results = await api.productImages.upload(
          product.id,
          selectedImages.value.map((image) => image.file),
        )
        const failed = results.filter((result) => result.status === 'failed')
        if (failed.length) {
          photoError = `Product created, but some photos could not be uploaded: ${failed
              .map((result) => result.error || result.filename)
              .join('; ')}`
        }
      } catch (e) {
        photoError = `Product created, but photos could not be uploaded: ${e instanceof Error ? e.message : String(e)}`
      } finally {
        uploadingImages.value = false
      }
    }

    resetForm()
    if (photoError) setError(photoError)
    else setSuccess(`Product ${product.sku} created. You can add another product.`)
  } catch (e) {
    setError(e)
  } finally {
    saving.value = false
  }
}

function openImagePicker() {
  if (!saving.value) imageInput.value?.click()
}

function onImagesSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  addImages(files)
}

function onImagesDrop(event: DragEvent) {
  dragOver.value = false
  addImages(event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [])
}

function addImages(files: File[]) {
  if (saving.value) return
  const errors: string[] = []
  for (const file of files) {
    if (selectedImages.value.length >= 10) {
      errors.push('You can add up to 10 photos.')
      break
    }

    const extension = file.name.split('.').pop()?.toLowerCase()
    const allowedType = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      || ['jpg', 'jpeg', 'png', 'webp'].includes(extension || '')
    if (!allowedType) {
      errors.push(`${file.name}: use JPEG, PNG or WebP.`)
      continue
    }
    if (file.size > 20 * 1024 * 1024) {
      errors.push(`${file.name}: maximum file size is 20 MB.`)
      continue
    }
    if (selectedImages.value.some((image) =>
      image.file.name === file.name
      && image.file.size === file.size
      && image.file.lastModified === file.lastModified,
    )) {
      continue
    }

    selectedImages.value.push({ file, previewUrl: URL.createObjectURL(file) })
  }

  if (errors.length) setError(errors.join(' '))
}

function removeImage(index: number) {
  const [image] = selectedImages.value.splice(index, 1)
  if (image) URL.revokeObjectURL(image.previewUrl)
}

onBeforeUnmount(() => {
  for (const image of selectedImages.value) URL.revokeObjectURL(image.previewUrl)
})
</script>

<template>
  <div class="product-editor">
    <div class="page-header editor-header">
      <div><NuxtLink to="/products" class="back-link"><i class="bi bi-arrow-left" /> Products</NuxtLink><div class="eyebrow">CATALOG / NEW ITEM</div><h1 class="page-title">Add product</h1><p class="page-subtitle">Add a product to your store catalog.</p></div>
      <div class="editor-header-status"><span class="draft-save-state" :class="{ 'is-unsaved': draft.dirty }"><i class="bi" :class="draft.dirty ? 'bi-cloud-arrow-up' : 'bi-check-circle'" />{{ draft.status || (draft.dirty ? 'Unsaved changes' : 'All changes saved') }}</span><span class="editor-step">DRAFT</span></div>
    </div>
    <FlashAlerts />
    <form class="product-editor-form" @submit.prevent="submit">
      <div class="editor-main">
        <section class="editor-panel">
          <header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-card-text" /></span><div><h2>Product details</h2><p>Start with the name and a short description.</p></div></header>
          <div class="editor-fields">
            <div class="editor-field editor-field-wide"><label for="product-name" class="form-label">Product name <span class="required-mark">*</span></label><input id="product-name" v-model="form.name" class="form-control" required maxlength="200" placeholder="e.g. Classic glass hookah"><small class="field-hint">Use the name customers will recognize.</small></div>
            <div class="editor-field editor-field-wide"><label class="form-label">Description <span class="optional-mark">Optional</span></label><ProductDescriptionEditor v-model="form.description" /></div>
            <div class="editor-field"><label for="product-brand" class="form-label">Brand <span class="optional-mark">Optional</span></label><select id="product-brand" v-model="form.brandId" class="form-select"><option :value="undefined">Select a brand</option><option v-for="b in brands" :key="b.id" :value="b.id">{{ b.name }}</option></select></div>
            <div class="editor-field"><label for="product-category" class="form-label">Category <span class="optional-mark">Optional</span></label><select id="product-category" v-model="form.categoryId" class="form-select"><option :value="undefined">Select a category</option><option v-for="c in categories" :key="c.id" :value="c.id">{{ categoryLabel(c) }}</option></select></div>
          </div>
        </section>
        <section class="editor-panel">
          <header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-images" /></span><div><h2>Product photos</h2><p>Show your product from its best angle.</p></div><span class="editor-heading-meta">{{ selectedImages.length }} / 10</span></header>
          <div class="photo-upload-area">
            <div v-if="!selectedImages.length" class="product-images-dropzone photo-dropzone" :class="{ 'is-dragover': dragOver, 'is-busy': saving }" role="button" tabindex="0" @keydown.enter.prevent="openImagePicker" @keydown.space.prevent="openImagePicker" @dragenter.prevent="dragOver = true" @dragover.prevent="dragOver = true" @dragleave.prevent="dragOver = false" @drop.prevent="onImagesDrop" @click="openImagePicker"><span class="upload-icon"><i class="bi bi-cloud-arrow-up" /></span><strong>Drop images here or <span>browse files</span></strong><small>JPEG, PNG or WebP · up to 10 photos · 20 MB each</small></div>
            <div v-else class="product-images-grid"><article v-for="(image, index) in selectedImages" :key="`${image.file.name}-${image.file.lastModified}-${index}`" class="product-image-card"><div class="product-image-preview"><img :src="image.previewUrl" :alt="image.file.name"><span v-if="index === 0" class="product-image-badge">Cover</span><button type="button" class="photo-remove" :aria-label="`Remove ${image.file.name}`" :disabled="saving" @click="removeImage(index)"><i class="bi bi-x-lg" /></button></div><div class="photo-file-name">{{ image.file.name }}</div></article><button v-if="selectedImages.length < 10" type="button" class="photo-add-tile" :disabled="saving" @click="openImagePicker"><i class="bi bi-plus-lg" /><span>Add photo</span></button></div>
            <input ref="imageInput" type="file" class="d-none" accept="image/jpeg,image/png,image/webp" multiple @change="onImagesSelected">
          </div>
        </section>
      </div>
      <aside class="editor-side">
        <section class="editor-panel">
          <header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-tag" /></span><div><h2>Pricing</h2><p>Set both customer price tiers.</p></div></header>
          <div class="editor-fields editor-fields-one">
            <div class="editor-field"><label for="retail-price" class="form-label">Retail price <span class="required-mark">*</span></label><div class="input-with-suffix"><input id="retail-price" v-model="form.retailPrice" class="form-control" type="number" min="0" step="0.01" required placeholder="0.00"><span>USD</span></div></div>
            <div class="editor-field"><label for="business-price" class="form-label">Business price <span class="required-mark">*</span></label><div class="input-with-suffix"><input id="business-price" v-model="form.businessPrice" class="form-control" type="number" min="0" step="0.01" required placeholder="0.00"><span>USD</span></div></div>
            <div v-if="inventoryAccess.hasPermission('pricing.update')" class="editor-field">
              <label for="purchase-price" class="form-label">Purchase price per unit</label>
              <div class="input-with-suffix"><input id="purchase-price" v-model="purchasePrice" :disabled="!inventoryAccess.hasPermission('pricing.update')" class="form-control" type="number" min="0" max="9999999999.99" step="0.01" placeholder="Optional"><span>USD</span></div>
            </div>
            <div class="editor-field"><label for="product-unit" class="form-label">Unit <span class="required-mark">*</span></label><input id="product-unit" v-model="form.unit" class="form-control" required placeholder="pcs"></div>
            <div class="editor-field"><label for="product-weight" class="form-label">Weight <span class="optional-mark">Optional</span></label><div class="input-with-suffix"><input id="product-weight" v-model.number="form.weightGrams" class="form-control" type="number" min="1" step="1" placeholder="e.g. 50"><span>g</span></div><small class="field-hint">Shown in the product details and on invoices.</small></div>
          </div>
        </section>
        <section class="editor-panel">
          <header class="editor-panel-heading"><span class="editor-section-icon"><i class="bi bi-upc-scan" /></span><div><h2>Inventory & identifiers</h2><p>Track stock and find items faster.</p></div></header>
          <div class="editor-fields editor-fields-one">
            <div class="editor-field"><label for="product-sku" class="form-label">SKU</label><input id="product-sku" v-model="form.sku" class="form-control" :placeholder="customSku ? 'Enter SKU' : 'Auto-generated'" :disabled="!customSku" :required="customSku"><div class="sku-switch-row"><span>Set SKU manually</span><input id="customSku" v-model="customSku" class="form-check-input" type="checkbox" aria-label="Set SKU manually"></div><small v-if="!customSku" class="field-hint">A unique SKU will be assigned on save.</small></div>
            <div class="editor-field"><label for="initial-stock" class="form-label">Initial stock</label><input id="initial-stock" v-model.number="form.initialQuantity" type="number" min="0" step="1" class="form-control" placeholder="0"><small class="field-hint">Enter the quantity currently on hand.</small></div>
            <div class="editor-field"><label for="product-barcode" class="form-label">Barcode <span class="optional-mark">Optional</span></label><input id="product-barcode" v-model="form.barcode" class="form-control" inputmode="numeric" placeholder="Scan or enter barcode"></div>
          </div>
        </section>
      </aside>
      <AdminActionBar position="sticky">
        <template #status><span class="draft-save-state" :class="{ 'is-unsaved': draft.dirty }"><i class="bi" :class="draft.dirty ? 'bi-cloud-arrow-up' : 'bi-check-circle'" />{{ draft.status || (draft.dirty ? 'Unsaved changes' : 'All changes saved') }}</span></template>
        <AdminFormActions cancel-to="/products" :saving="saving" submit-label="Add product" :busy-label="uploadingImages ? 'Uploading photos…' : 'Creating product…'" submit-icon="bi-arrow-right" />
      </AdminActionBar>
    </form>
  </div>
</template>
