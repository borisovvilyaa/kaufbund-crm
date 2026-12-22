<script setup lang="ts">
import type { ProductImage, UploadImageResult } from '~/utils/api/types'

const props = defineProps<{
  productId: string
}>()

const api = useApi()
const { setError, setSuccess } = useFlash()

const images = ref<ProductImage[]>([])
const loading = ref(true)
const uploading = ref(false)
const busyId = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)

async function load() {
  loading.value = true
  try {
    images.value = await api.productImages.list(props.productId)
  } catch (e) {
    setError(e)
  } finally {
    loading.value = false
  }
}

function openPicker() {
  fileInput.value?.click()
}

async function onFilesSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length) await upload(files)
}

async function onDrop(event: DragEvent) {
  dragOver.value = false
  const files = event.dataTransfer?.files
    ? Array.from(event.dataTransfer.files).filter((f) =>
        /^image\/(jpeg|png|webp)$/i.test(f.type),
      )
    : []
  if (files.length) await upload(files)
}

async function upload(files: File[]) {
  uploading.value = true
  try {
    const results: UploadImageResult[] = await api.productImages.upload(
      props.productId,
      files,
    )
    const created = results.filter((r) => r.status === 'created').length
    const dupes = results.filter((r) => r.status === 'duplicate').length
    const failed = results.filter((r) => r.status === 'failed')
    if (failed.length) {
      setError(
        failed.map((f) => f.error || `${f.filename} failed`).join('; '),
      )
    } else if (created) {
      setSuccess(
        dupes
          ? `Uploaded ${created} image(s); ${dupes} duplicate(s) skipped`
          : `Uploaded ${created} image(s)`,
      )
    } else if (dupes) {
      setSuccess('All selected files were duplicates')
    }
    await load()
  } catch (e) {
    setError(e)
  } finally {
    uploading.value = false
  }
}

async function setMain(image: ProductImage) {
  if (image.isMain) return
  busyId.value = image.id
  try {
    const updated = await api.productImages.update(
      props.productId,
      image.id,
      { isMain: true },
    )
    if (!updated.isMain) {
      throw new Error('The server did not confirm this as the main photo.')
    }

    // Read back the persisted state before telling the user it was applied.
    const refreshed = await api.productImages.list(props.productId)
    const mainImages = refreshed.filter((item) => item.isMain)
    if (mainImages.length !== 1 || mainImages[0]?.id !== image.id) {
      throw new Error('The saved main photo did not match the selected photo.')
    }
    images.value = refreshed
    setSuccess('Main image updated')
  } catch (e) {
    setError(e)
  } finally {
    busyId.value = null
  }
}

async function removeImage(image: ProductImage) {
  if (!confirm('Delete this image permanently?')) return
  busyId.value = image.id
  try {
    await api.productImages.remove(props.productId, image.id)
    setSuccess('Image deleted')
    await load()
  } catch (e) {
    setError(e)
  } finally {
    busyId.value = null
  }
}

async function move(image: ProductImage, direction: -1 | 1) {
  const idx = images.value.findIndex((i) => i.id === image.id)
  const swap = idx + direction
  if (idx < 0 || swap < 0 || swap >= images.value.length) return
  const ids = images.value.map((i) => i.id)
  const currentId = ids[idx]
  const nextId = ids[swap]
  if (!currentId || !nextId) return
  ids[idx] = nextId
  ids[swap] = currentId
  busyId.value = image.id
  try {
    images.value = await api.productImages.reorder(props.productId, ids)
  } catch (e) {
    setError(e)
    await load()
  } finally {
    busyId.value = null
  }
}

function previewSrc(image: ProductImage) {
  return image.urls.medium.jpeg || image.urls.medium.webp
}

onNuxtReady(load)

watch(
  () => props.productId,
  () => {
    load()
  },
)
</script>

<template>
  <div class="product-images">
    <div class="image-manager-toolbar">
      <div>
        <p class="text-muted small mb-0">JPEG, PNG or WebP · up to 10 files · max 20&nbsp;MB each</p>
      </div>
      <button
        type="button"
        class="btn btn-sm btn-outline-primary"
        :disabled="uploading || images.length >= 10"
        @click="openPicker"
      >
        <i class="bi bi-upload" />
        {{ uploading ? 'Uploading…' : 'Upload' }}
      </button>
      <input
        ref="fileInput"
        type="file"
        class="d-none"
        accept="image/jpeg,image/png,image/webp"
        multiple
        @change="onFilesSelected"
      >
    </div>

    <div
      class="product-images-dropzone image-manager-dropzone mb-3"
      :class="{ 'is-dragover': dragOver, 'is-busy': uploading }"
      @dragenter.prevent="dragOver = true"
      @dragover.prevent="dragOver = true"
      @dragleave.prevent="dragOver = false"
      @drop.prevent="onDrop"
      @click="openPicker"
    >
      <i class="bi bi-images" />
      <span>Drop images here or click to browse</span>
    </div>

    <div v-if="loading" class="photo-manager-skeleton" aria-busy="true" aria-label="Loading product photos"><div v-for="item in 3" :key="item" class="photo-manager-skeleton-card"><span class="skeleton-shape skeleton-photo-square" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /></div></div>

    <div v-else-if="!images.length" class="empty-state py-4">
      No photos yet. Upload at least one for the product list thumbnail.
    </div>

    <div v-else class="product-images-grid">
      <article
        v-for="(image, index) in images"
        :key="image.id"
        class="product-image-card"
        :class="{ 'is-main': image.isMain, 'is-busy': busyId === image.id }"
      >
        <div class="product-image-preview">
          <img
            :src="previewSrc(image)"
            :alt="image.alt || 'Product photo'"
            loading="lazy"
          >
          <span v-if="image.isMain" class="product-image-badge">Main</span>
        </div>
        <div class="product-image-actions">
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            title="Move left"
            aria-label="Move photo left"
            :disabled="index === 0 || !!busyId"
            @click="move(image, -1)"
          >
            <i class="bi bi-arrow-left" />
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            title="Move right"
            aria-label="Move photo right"
            :disabled="index === images.length - 1 || !!busyId"
            @click="move(image, 1)"
          >
            <i class="bi bi-arrow-right" />
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-primary image-main-action"
            :class="{ 'is-current-main': image.isMain }"
            :disabled="image.isMain || !!busyId"
            @click="setMain(image)"
          >
            {{ image.isMain ? 'Main photo' : 'Set as main' }}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-danger image-delete-action"
            :aria-label="`Delete ${image.alt || 'product photo'}`"
            title="Delete photo"
            :disabled="!!busyId"
            @click="removeImage(image)"
          >
            <i class="bi bi-trash3" />
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
