<script setup lang="ts">
import AdminFormActions from '~/components/ui/actions/AdminFormActions.vue'
import type { Category, PaginatedMeta } from '~/utils/api/types'

const api = useApi()
const { setError, setSuccess, clear } = useFlash()
const items = ref<Category[]>([])
const meta = ref<PaginatedMeta | null>(null)
const loading = ref(true)
const page = ref(1)
const categorySearch = ref('')
const collapsedIds = ref<Set<string>>(new Set())
const showForm = ref(false)
const editing = ref<Category | null>(null)
const saving = ref(false)
const name = ref('')
const slug = ref('')
const description = ref('')
const parentId = ref('')
const sortOrder = ref(0)
const showInMenu = ref(true)
const showOnHome = ref(false)
const imageAlt = ref('')
const seoTitle = ref('')
const seoDescription = ref('')
const coverFile = ref<File | null>(null)
const coverPreview = ref('')
const removeCover = ref(false)
const formError = ref('')
const rowActivation = useTableRowActivation()

const flattened = computed(() => {
  const result: Array<{ category: Category; depth: number }> = []
  const byParent = new Map<string | null, Category[]>()
  for (const item of items.value) {
    const siblings = byParent.get(item.parentId || null) || []
    siblings.push(item)
    byParent.set(item.parentId || null, siblings)
  }
  const visit = (id: string | null, depth: number, path: Set<string>) => {
    for (const category of byParent.get(id) || []) {
      if (path.has(category.id)) continue
      result.push({ category, depth })
      visit(category.id, depth + 1, new Set(path).add(category.id))
    }
  }
  visit(null, 0, new Set())
  // Keep disconnected rows visible instead of hiding malformed legacy trees.
  for (const category of items.value) {
    if (!result.some((entry) => entry.category.id === category.id)) result.push({ category, depth: 0 })
  }
  return result
})

const visibleCategories = computed(() => {
  const query = categorySearch.value.trim().toLocaleLowerCase()
  if (query) {
    const matchingIds = new Set<string>()
    for (const { category } of flattened.value) {
      if (`${category.name} ${category.slug}`.toLocaleLowerCase().includes(query)) {
        matchingIds.add(category.id)
        let parentId = category.parentId
        while (parentId) {
          matchingIds.add(parentId)
          parentId = items.value.find(item => item.id === parentId)?.parentId ?? null
        }
      }
    }
    return flattened.value.filter(({ category }) => matchingIds.has(category.id))
  }

  return flattened.value.filter(({ category }) => {
    let parentId = category.parentId
    while (parentId) {
      if (collapsedIds.value.has(parentId)) return false
      parentId = items.value.find(item => item.id === parentId)?.parentId ?? null
    }
    return true
  })
})

const productTotals = computed(() => {
  const children = new Map<string | null, Category[]>()
  const byId = new Map(items.value.map(category => [category.id, category]))
  for (const category of items.value) {
    const siblings = children.get(category.parentId || null) || []
    siblings.push(category)
    children.set(category.parentId || null, siblings)
  }

  const totals = new Map<string, number>()
  const totalFor = (category: Category, path = new Set<string>()): number => {
    if (totals.has(category.id)) return totals.get(category.id)!
    if (path.has(category.id)) return category._count?.products ?? 0
    const nextPath = new Set(path).add(category.id)
    const total = (category._count?.products ?? 0)
      + (children.get(category.id) || []).reduce((sum, child) => sum + totalFor(child, nextPath), 0)
    totals.set(category.id, total)
    return total
  }

  for (const category of byId.values()) totalFor(category)
  return totals
})

const expandableIds = computed(() => items.value.filter(item => (item._count?.children ?? 0) > 0).map(item => item.id))
const allExpanded = computed(() => expandableIds.value.every(id => !collapsedIds.value.has(id)))

function toggleExpanded(category: Category) {
  const next = new Set(collapsedIds.value)
  if (next.has(category.id)) next.delete(category.id)
  else next.add(category.id)
  collapsedIds.value = next
}

function toggleAll() {
  collapsedIds.value = allExpanded.value ? new Set(expandableIds.value) : new Set()
}

const descendantsOfEditing = computed(() => {
  const excluded = new Set<string>()
  const addChildren = (parentId: string) => {
    for (const { category } of flattened.value) {
      if (category.parentId === parentId && !excluded.has(category.id)) {
        excluded.add(category.id)
        addChildren(category.id)
      }
    }
  }
  if (editing.value) addChildren(editing.value.id)
  return excluded
})
const parentOptions = computed(() => flattened.value.filter(({ category }) => category.id !== editing.value?.id && !descendantsOfEditing.value.has(category.id)))

async function load() {
  loading.value = true
  try {
    const response = await api.categories.list({ page: page.value, limit: 100 })
    items.value = response.data
    meta.value = response.meta
    collapsedIds.value = new Set()
  } catch (error) {
    setError(error)
  } finally {
    loading.value = false
  }
}

function resetForm(parent: Category | null = null) {
  name.value = ''
  slug.value = ''
  description.value = ''
  parentId.value = parent?.id || ''
  sortOrder.value = 0
  showInMenu.value = true
  showOnHome.value = false
  imageAlt.value = ''
  seoTitle.value = ''
  seoDescription.value = ''
  coverFile.value = null
  coverPreview.value = ''
  removeCover.value = false
  formError.value = ''
}

function openCreate(parent: Category | null = null) {
  editing.value = null
  resetForm(parent)
  showForm.value = true
}

function openEdit(category: Category) {
  editing.value = category
  resetForm()
  name.value = category.name
  slug.value = category.slug
  description.value = category.description || ''
  parentId.value = category.parentId || ''
  sortOrder.value = category.sortOrder || 0
  showInMenu.value = category.showInMenu ?? true
  showOnHome.value = category.showOnHome ?? false
  imageAlt.value = category.imageAlt || ''
  seoTitle.value = category.seoTitle || ''
  seoDescription.value = category.seoDescription || ''
  coverPreview.value = category.coverImageUrl || ''
  showForm.value = true
}

function selectImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    formError.value = 'Choose a JPEG, PNG or WebP image up to 20 MB.'
    input.value = ''
    return
  }
  formError.value = ''
  if (coverPreview.value.startsWith('blob:')) URL.revokeObjectURL(coverPreview.value)
  coverFile.value = file
  coverPreview.value = URL.createObjectURL(file)
  removeCover.value = false
}

function clearImage() {
  if (coverPreview.value.startsWith('blob:')) URL.revokeObjectURL(coverPreview.value)
  coverFile.value = null
  coverPreview.value = ''
  removeCover.value = Boolean(editing.value?.coverImageKey)
}

async function save() {
  clear()
  formError.value = ''
  saving.value = true
  try {
    const payload = {
      name: name.value.trim(),
      slug: slug.value.trim() || undefined,
      description: description.value.trim() || null,
      parentId: parentId.value || null,
      sortOrder: Math.max(0, Number(sortOrder.value) || 0),
      showInMenu: showInMenu.value,
      showOnHome: showOnHome.value,
      imageAlt: imageAlt.value.trim() || null,
      seoTitle: seoTitle.value.trim() || null,
      seoDescription: seoDescription.value.trim() || null,
    }
    const saved = editing.value
      ? await api.categories.update(editing.value.id, payload)
      : await api.categories.create(payload)
    if (coverFile.value) await api.categories.uploadImage(saved.id, coverFile.value)
    else if (removeCover.value) await api.categories.removeImage(saved.id)
    showForm.value = false
    setSuccess(editing.value ? 'Category updated' : 'Category created')
    await load()
  } catch (error) {
    setError(error)
  } finally {
    saving.value = false
  }
}

async function toggle(category: Category) {
  try {
    await api.categories.updateStatus(category.id, { isActive: !category.isActive })
    await load()
  } catch (error) {
    setError(error)
  }
}

async function removeCategory(category: Category) {
  if (!await ask(`Delete category “${category.name}”? Categories with products or subcategories cannot be deleted.`)) return
  clear()
  try {
    await api.categories.remove(category.id)
    setSuccess('Category deleted')
    await load()
  } catch (error) {
    setError(error)
  }
}

onNuxtReady(load)

const ask = useConfirmation()
</script>

<template>
  <div class="categories-page">
    <AdminPageHeader title="Categories" description="Manage catalog groups and storefront visibility."><template #actions><button type="button" class="btn btn-primary" @click="openCreate()"><i class="bi bi-plus-lg me-1" />Add main category</button></template></AdminPageHeader>
    <FlashAlerts />

    <AdminModal v-model="showForm" :title="editing ? 'Edit category' : parentId ? 'Add subcategory' : 'Add main category'" :description="editing ? 'Update this category and its place in the catalog tree.' : parentId ? 'This category will be created inside the selected parent.' : 'Create a new top-level branch in your catalog tree.'">
      <form id="category-form" class="admin-modal-form category-editor" @submit.prevent="save">
        <div v-if="formError" class="alert alert-danger py-2 mb-0">{{ formError }}</div>
        <div class="category-editor-grid">
          <div class="admin-modal-field"><label for="category-name" class="form-label">Name <span class="required-mark">*</span></label><input id="category-name" v-model="name" class="form-control" maxlength="100" required placeholder="e.g. Hookahs"></div>
          <div class="admin-modal-field"><label for="category-slug" class="form-label">URL slug <span class="optional-mark">Auto from name if empty</span></label><input id="category-slug" v-model="slug" class="form-control" maxlength="120" placeholder="hookahs"></div>
          <div class="admin-modal-field category-editor-wide"><label class="form-label">Where should this category live?</label><p class="category-placement-hint">Choose a parent from the tree. Leave it as a main category or place it under another category.</p><div class="category-parent-tree"><label class="category-parent-option" :class="{ selected: !parentId }"><input v-model="parentId" type="radio" name="category-parent" value=""><span class="category-parent-icon"><i class="bi bi-diagram-3" /></span><span><b>Main category</b><small>Appears at the top level of the catalog</small></span><i v-if="!parentId" class="bi bi-check-circle-fill category-parent-check" /></label><label v-for="option in parentOptions" :key="option.category.id" class="category-parent-option" :class="{ selected: parentId === option.category.id }" :style="{ '--parent-depth': option.depth }"><input v-model="parentId" type="radio" name="category-parent" :value="option.category.id"><span class="category-parent-guide" aria-hidden="true">{{ '│ '.repeat(option.depth) }}{{ option.depth ? '└─' : '' }}</span><span class="category-parent-icon"><i class="bi bi-folder2-open" /></span><span><b>{{ option.category.name }}</b><small>{{ option.depth ? `Level ${option.depth + 1} · nested category` : 'Main category' }}</small></span><i v-if="parentId === option.category.id" class="bi bi-check-circle-fill category-parent-check" /></label><p v-if="!parentOptions.length" class="category-parent-empty">Create a main category first, then add subcategories beneath it.</p></div></div>
          <div class="admin-modal-field"><label for="category-order" class="form-label">Display order</label><input id="category-order" v-model.number="sortOrder" class="form-control" type="number" min="0" step="1"></div>
          <div class="admin-modal-field category-editor-wide"><label for="category-description" class="form-label">Description</label><textarea id="category-description" v-model="description" class="form-control" rows="3" maxlength="1000" placeholder="Short text shown on the category page" /></div>
        </div>

        <section class="category-image-field"><div class="category-image-heading"><div><strong>Category photo</strong><small>Shown on the catalog card and category tree</small></div><button v-if="coverPreview" type="button" class="category-image-remove" @click="clearImage">Remove</button></div><label class="category-image-upload" :class="{ 'has-image': coverPreview }"><img v-if="coverPreview" :src="coverPreview" alt="Category cover preview"><span v-else><i class="bi bi-image"/><b>Choose category photo</b><small>JPEG, PNG or WebP · max 20 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" @change="selectImage($event)"></label></section>

        <div class="category-options"><label class="category-check"><input v-model="showInMenu" type="checkbox" class="form-check-input"><span><b>Show in navigation</b><small>Include this category in the storefront menu</small></span></label><label class="category-check"><input v-model="showOnHome" type="checkbox" class="form-check-input"><span><b>Feature on home page</b><small>Show it among the main category cards</small></span></label></div>

        <details class="category-seo"><summary>Search engine details</summary><div class="category-editor-grid mt-3"><div class="admin-modal-field"><label for="category-seo-title" class="form-label">SEO title</label><input id="category-seo-title" v-model="seoTitle" class="form-control" maxlength="255"></div><div class="admin-modal-field"><label for="category-image-alt" class="form-label">Image alt text</label><input id="category-image-alt" v-model="imageAlt" class="form-control" maxlength="255"></div><div class="admin-modal-field category-editor-wide"><label for="category-seo-description" class="form-label">SEO description</label><textarea id="category-seo-description" v-model="seoDescription" class="form-control" rows="2" maxlength="500" /></div></div></details>
      </form>
      <template #footer><AdminFormActions form="category-form" :saving="saving" :submit-label="editing ? 'Save changes' : parentId ? 'Add subcategory' : 'Add main category'" :disabled="!name.trim()" @cancel="showForm = false" /></template>
    </AdminModal>

    <div class="category-summary-row"><div><strong>{{ meta?.total ?? items.length }}</strong><span>categories</span></div><div><strong>{{ items.filter((item) => item.parentId == null).length }}</strong><span>top-level sections</span></div><div><strong>{{ items.filter((item) => Boolean(item.coverImageUrl)).length }}</strong><span>with cover photos</span></div><div><strong>{{ items.reduce((sum, item) => sum + (item._count?.products ?? 0), 0) }}</strong><span>products assigned</span></div></div>
    <section class="category-table-card data-table-card">
      <div class="category-toolbar">
        <label class="category-search"><i class="bi bi-search" aria-hidden="true"/><input v-model="categorySearch" type="search" placeholder="Search categories or URL slugs" aria-label="Search categories or URL slugs"></label>
        <div class="category-toolbar-actions"><span>{{ visibleCategories.length }} of {{ items.length }} shown</span><button type="button" class="btn btn-sm btn-outline-secondary" :disabled="!expandableIds.length" @click="toggleAll"><i :class="allExpanded ? 'bi bi-arrows-collapse' : 'bi bi-arrows-expand'" aria-hidden="true"/>{{ allExpanded ? 'Collapse all' : 'Expand all' }}</button></div>
      </div>
      <div class="data-table-shell" data-density="comfortable"><div class="data-table-frame"><div class="data-table-scroll"><table class="table data-table category-table" style="min-width: 900px"><thead><tr><th>Category</th><th>Products</th><th>Storefront</th><th>Status</th><th class="text-end">Actions</th></tr></thead><tbody>
      <AdminTableSkeletonRows v-if="loading" :columns="5" :rows="6" thumbnail :thumbnail-column="1" />
      <tr v-else-if="!items.length"><td colspan="5" class="text-center text-muted py-5">No categories yet. Create the first catalog section.</td></tr>
      <tr v-else-if="!visibleCategories.length"><td colspan="5" class="text-center text-muted py-5">No categories match “{{ categorySearch }}”.</td></tr>
      <tr v-for="{ category, depth } in visibleCategories" :key="category.id" class="admin-clickable-row" tabindex="0" role="button" :aria-label="`Edit ${category.name}`" :class="{ 'category-row-parent': (category._count?.children ?? 0) > 0 }" @click="rowActivation.click($event, () => openEdit(category))" @keydown="rowActivation.keydown($event, () => openEdit(category))">
        <td><div class="category-name-cell" :style="{ '--category-depth': depth }">
          <button v-if="(category._count?.children ?? 0) > 0" type="button" class="category-expand" :aria-label="`${collapsedIds.has(category.id) ? 'Expand' : 'Collapse'} ${category.name}`" :aria-expanded="!collapsedIds.has(category.id)" @click="toggleExpanded(category)"><i :class="collapsedIds.has(category.id) ? 'bi bi-chevron-right' : 'bi bi-chevron-down'" aria-hidden="true"/></button><span v-else class="category-expand-placeholder"/>
          <div class="category-thumb"><img v-if="category.coverImageUrl" :src="category.coverImageUrl" :alt="category.imageAlt || category.name" loading="lazy"><i v-else class="bi bi-folder2" aria-hidden="true"/></div>
          <div class="category-title-stack"><strong>{{ category.name }}</strong><small>{{ depth ? `Level ${depth + 1} · ${category.parent?.name || 'Nested category'}` : 'Main category' }} <code>{{ category.slug }}</code></small></div>
        </div></td>
        <td><div class="category-product-count"><strong>{{ productTotals.get(category.id) ?? category._count?.products ?? 0 }}</strong><span>{{ (category._count?.children ?? 0) ? `total · ${category._count?.products ?? 0} here` : 'products' }}</span></div></td>
        <td><div class="category-visibility"><span v-if="category.showOnHome" class="category-tag category-tag-home"><i class="bi bi-house" aria-hidden="true"/>Home</span><span v-if="category.showInMenu" class="category-tag"><i class="bi bi-list" aria-hidden="true"/>Menu</span><span v-if="!category.showInMenu && !category.showOnHome" class="text-muted">Hidden</span></div></td>
        <td><ActiveBadge :active="category.isActive" /></td>
        <td class="text-end table-actions"><div class="category-row-actions"><button type="button" class="category-action category-action-add" :aria-label="`Add subcategory to ${category.name}`" title="Add subcategory" @click="openCreate(category)"><i class="bi bi-folder-plus" aria-hidden="true"/></button><button type="button" class="category-action" :aria-label="`Edit ${category.name}`" title="Edit category" @click="openEdit(category)"><i class="bi bi-pencil" aria-hidden="true"/></button><button type="button" class="category-action" :aria-label="`${category.isActive ? 'Deactivate' : 'Activate'} ${category.name}`" :title="category.isActive ? 'Deactivate category' : 'Activate category'" @click="toggle(category)"><i :class="category.isActive ? 'bi bi-eye-slash' : 'bi bi-eye'" aria-hidden="true"/></button><button type="button" class="category-action category-action-delete" :aria-label="`Delete ${category.name}`" title="Delete category" @click="removeCategory(category)"><i class="bi bi-trash3" aria-hidden="true"/></button></div></td>
      </tr>
    </tbody></table></div></div></div>
    </section>
    <PaginationBar :meta="meta" @change="(nextPage) => { page = nextPage; load() }" />
  </div>
</template>

<style scoped>
.categories-page{display:grid;gap:18px;min-width:0}
.category-summary-row{display:flex;gap:10px;flex-wrap:wrap}
.category-summary-row>div{display:flex;align-items:baseline;gap:7px;padding:10px 14px;border:1px solid #ececee;border-radius:12px;background:#fff}
.category-summary-row strong{font-size:14px;font-weight:700;color:#242424}
.category-summary-row span{color:#858585;font-size:11px}
.category-table-card{overflow:hidden;border:1px solid #e9e9ec;border-radius:14px;background:#fff;box-shadow:0 2px 8px #21212108}
.category-toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:13px 16px;border-bottom:1px solid #ededf0;background:#fff}
.category-search{display:flex;align-items:center;gap:9px;width:min(440px,100%);height:38px;padding:0 12px;border:1px solid #e5e5e5;border-radius:9px;background:#fafafa;color:#858585}
.category-search:focus-within{border-color:#b6b6b6;box-shadow:0 0 0 3px #2828280c}
.category-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:#252525;font-size:12px}
.category-search input::placeholder{color:#9a9a9a}
.category-toolbar-actions{display:flex;align-items:center;gap:12px;white-space:nowrap}
.category-toolbar-actions>span{color:#858585;font-size:11px}
.category-toolbar-actions .btn{display:flex;align-items:center;gap:7px;padding:7px 10px;border-radius:8px;font-size:11px}
.category-table{table-layout:fixed;min-width:920px}
.category-table thead th{padding:10px 14px;border-bottom:1px solid #e9e9ec;background:#f8f8fa;color:#757575;font-size:10px;font-weight:700;letter-spacing:.055em;text-transform:uppercase}
.category-table thead th:first-child{width:47%;padding-left:18px}
.category-table thead th:nth-child(2){width:15%}
.category-table thead th:nth-child(3){width:15%}
.category-table thead th:nth-child(4){width:10%}
.category-table thead th:last-child{width:13%;padding-right:18px}
.category-table tbody td{height:62px;padding:8px 14px;border-color:#f0f0f2;color:#444444;font-size:12px;vertical-align:middle}
.category-table tbody tr:last-child td{border-bottom:0}
.category-table tbody tr:hover td{background:#fbfbfc}
.category-name-cell{display:flex;align-items:center;gap:9px;min-width:0;padding-left:calc(var(--category-depth)*22px)}
.category-expand,.category-expand-placeholder{display:grid;width:23px;height:23px;flex:0 0 23px;place-items:center}
.category-expand{border:0;border-radius:6px;background:transparent;color:#787878;font-size:11px}
.category-expand:hover{background:#f0f0f3;color:#222222}
.category-expand:focus-visible,.category-action:focus-visible{outline:2px solid #696969;outline-offset:2px}
.category-thumb{display:grid;width:34px;height:34px;flex:0 0 34px;place-items:center;overflow:hidden;border:1px solid #e9e9e9;border-radius:9px;background:#f7f7f9;color:#868686;font-size:15px}
.category-thumb img{width:100%;height:100%;object-fit:cover}
.category-title-stack{display:grid;gap:3px;min-width:0}
.category-title-stack strong{overflow:hidden;color:#252525;font-size:12px;font-weight:650;text-overflow:ellipsis;white-space:nowrap}
.category-title-stack small{display:flex;align-items:center;gap:7px;min-width:0;color:#919191;font-size:10px}
.category-title-stack small code{overflow:hidden;color:#5c5c5c;font-size:10px;text-overflow:ellipsis;white-space:nowrap}
.category-product-count{display:flex;align-items:baseline;gap:6px;white-space:nowrap}
.category-product-count strong{color:#292929;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums}
.category-product-count span{color:#939393;font-size:10px}
.category-visibility{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.category-tag{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border-radius:999px;background:#f2f2f4;color:#636363;font-size:10px;line-height:1}
.category-tag-home{background:#f2f2f2;color:#5a5a5a}
.category-row-actions{display:flex;justify-content:flex-end;gap:4px;white-space:nowrap}
.category-action{display:grid;width:30px;height:30px;place-items:center;border:1px solid transparent;border-radius:8px;background:transparent;color:#757575;font-size:13px}
.category-action:hover{border-color:#e6e6e6;background:#f8f8fa;color:#242424}
.category-action-add{background:#f3f3f6;color:#383838}
.category-action-add:hover{border-color:#dadada;background:#ededed}
.category-action-delete:hover{border-color:#dddddd;background:#f8f8f8;color:#5b5b5b}
.category-editor{gap:16px}.category-editor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.category-editor-wide{grid-column:1/-1}.category-image-field{min-width:0;padding:12px;border:1px solid #ededee;border-radius:13px}.category-image-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px}.category-image-heading>div{display:grid;gap:3px}.category-image-heading strong{font-size:10px}.category-image-heading small{color:#929292;font-size:9px}.category-image-remove{border:0;background:transparent;color:#5e5e5e;font-size:9px}.category-image-upload{position:relative;display:grid;min-height:130px;place-items:center;overflow:hidden;border:1px dashed #d9d9d9;border-radius:10px;background:#fafafa;cursor:pointer}.category-image-upload span{display:grid;justify-items:center;gap:6px;color:#787878;font-size:10px}.category-image-upload span i{font-size:18px}.category-image-upload small{color:#999999;font-size:9px}.category-image-upload img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.category-image-upload input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.category-options{display:grid;grid-template-columns:1fr 1fr;gap:12px}.category-check{display:flex;align-items:flex-start;gap:9px;padding:11px;border:1px solid #ededee;border-radius:11px}.category-check .form-check-input{margin-top:2px}.category-check span{display:grid;gap:4px}.category-check b{font-size:10px}.category-check small{color:#929292;font-size:9px}.category-seo{padding:11px;border-top:1px solid #ededee;color:#454545;font-size:10px}.category-seo summary{cursor:pointer;font-weight:600}.category-placement-hint{margin:-5px 0 8px;color:#818181;font-size:10px}.category-parent-tree{display:grid;gap:5px;max-height:220px;overflow:auto;padding:5px;border:1px solid #e9e9ec;border-radius:12px;background:#fafafa}.category-parent-option{position:relative;display:flex;align-items:center;gap:9px;min-height:48px;padding:7px 10px;border:1px solid transparent;border-radius:9px;background:#fff;cursor:pointer}.category-parent-option.selected{border-color:#c9c9c9;background:#f2f2f4}.category-parent-option input{position:absolute;opacity:0}.category-parent-option:focus-within{outline:2px solid #838383;outline-offset:1px}.category-parent-icon{display:grid;width:29px;height:29px;flex:0 0 29px;place-items:center;border-radius:8px;background:#f1f1f3;color:#555555}.category-parent-option>span:nth-last-of-type(1){display:grid;gap:2px}.category-parent-option b{font-size:10px}.category-parent-option small{color:#8a8a8a;font-size:9px}.category-parent-check{margin-left:auto;color:#242424}.category-parent-guide{min-width:calc(var(--parent-depth)*12px);overflow:hidden;color:#c3c3c3;font:10px/1 ui-monospace,monospace;white-space:pre}.category-parent-empty{margin:8px;color:#888;font-size:10px}
@media(max-width:900px){.category-table thead th:first-child{width:42%}.category-table thead th:nth-child(2){width:17%}.category-table thead th:nth-child(3){width:17%}.category-table thead th:nth-child(4){width:10%}.category-table thead th:last-child{width:14%}}
@media(max-width:700px){.category-editor-grid,.category-options{grid-template-columns:1fr}.category-editor-wide{grid-column:auto}.category-summary-row{gap:7px}.category-summary-row>div{padding:8px 10px}.category-toolbar{align-items:stretch;flex-direction:column}.category-toolbar-actions{justify-content:space-between}.category-name-cell{padding-left:calc(var(--category-depth)*12px)}}
</style>

<style scoped>
.category-table thead th:first-child { width:auto; }
.category-table thead th:last-child { width:164px; }
</style>
