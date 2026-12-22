<script setup lang="ts">
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import Placeholder from '@tiptap/extension-placeholder'
import type { ProductImage } from '~/utils/api/types'
import { renderProductMarkdown } from '~/utils/product-markdown'

const props = defineProps<{ productId?: string }>()
const description = defineModel<string>({ default: '' })
const preview = ref(false)
const mediaOpen = ref(false)
const mediaLoading = ref(false)
const mediaError = ref('')
const mediaImages = ref<ProductImage[]>([])
const api = useApi()

function toEditorHtml(value: string) {
  if (!value.trim()) return '<p></p>'
  if (isRichHtml(value)) return value
  return renderProductMarkdown(value)
}

function isRichHtml(value: string) {
  return /<(?:p|h[1-6]|ul|ol|blockquote|table|div|strong|em|b|i|a|hr|br|img)\b/i.test(value)
}

const editor = useEditor({
  content: toEditorHtml(description.value),
  extensions: [
    StarterKit.configure({ heading: { levels: [2, 3, 4] } }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Placeholder.configure({ placeholder: 'Write a product description…' }),
    Image.configure({ inline: false, allowBase64: false, HTMLAttributes: { class: 'product-description-image' } }),
    TableKit.configure({ table: { resizable: false, HTMLAttributes: { class: 'product-description-table' } } }),
  ],
  editorProps: {
    attributes: {
      class: 'product-richtext-surface',
      'aria-label': 'Product description editor',
      spellcheck: 'true',
    },
  },
  onUpdate: ({ editor: current }) => {
    description.value = current.isEmpty ? '' : current.getHTML()
  },
  onCreate: ({ editor: current }) => {
    const oldValue = description.value
    if (oldValue.trim() && !isRichHtml(oldValue)) {
      description.value = current.getHTML()
    }
  },
})

watch(description, (value) => {
  const current = editor.value
  if (!current) return
  const content = toEditorHtml(value)
  if (current.getHTML() === content) return
  current.commands.setContent(content, { emitUpdate: false })
  if (value.trim() && !isRichHtml(value)) description.value = current.getHTML()
})

function promptForLink() {
  const current = editor.value
  if (!current) return
  const existing = current.getAttributes('link').href || 'https://'
  const value = window.prompt('Enter link URL', existing)
  if (value === null) return
  const url = value.trim()
  if (!url) { current.chain().focus().extendMarkRange('link').unsetLink().run(); return }
  if (!/^(https?:\/\/|mailto:)/i.test(url)) {
    window.alert('Use a link starting with https://, http:// or mailto:')
    return
  }
  current.chain().focus().extendMarkRange('link').setLink({ href: url, target: '_blank', rel: 'noopener noreferrer' }).run()
}

async function openMediaPicker() {
  const current = editor.value
  if (!current) return
  if (!props.productId) {
    const value = window.prompt('Paste a public image URL (https://…)')
    if (!value) return
    const url = value.trim()
    if (!/^https?:\/\//i.test(url)) {
      window.alert('Use a public image URL starting with https:// or http://')
      return
    }
    current.chain().focus().setImage({ src: url, alt: window.prompt('Image description for accessibility', 'Product image') || '' }).run()
    return
  }
  mediaOpen.value = true
  mediaLoading.value = true
  mediaError.value = ''
  try {
    mediaImages.value = await api.productImages.list(props.productId)
  } catch (error) {
    mediaError.value = error instanceof Error ? error.message : 'Could not load product photos.'
  } finally {
    mediaLoading.value = false
  }
}

function insertMediaImage(image: ProductImage) {
  const src = image.urls.large.jpeg || image.urls.large.webp || image.urls.medium.jpeg || image.urls.medium.webp
  editor.value?.chain().focus().setImage({ src, alt: image.alt || 'Product image' }).run()
  mediaOpen.value = false
}

onBeforeUnmount(() => editor.value?.destroy())
</script>

<template>
  <div class="rich-description-editor">
    <div class="description-editor-toolbar" role="toolbar" aria-label="Description formatting">
      <div class="description-tool-group">
        <select class="description-format-select" aria-label="Text format" title="Text format" @mousedown.prevent @change="(event) => { const value = (event.target as HTMLSelectElement).value; if (value === 'p') editor?.chain().focus().setParagraph().run(); else editor?.chain().focus().setHeading({ level: Number(value) as 2 | 3 | 4 }).run() }">
          <option value="p">Paragraph</option><option value="2">Heading 2</option><option value="3">Heading 3</option><option value="4">Heading 4</option>
        </select>
        <span class="description-toolbar-divider" />
        <button type="button" class="description-tool" title="Bold" aria-label="Bold" :class="{ active: editor?.isActive('bold') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleBold().run()"><i class="bi bi-type-bold" /></button>
        <button type="button" class="description-tool" title="Italic" aria-label="Italic" :class="{ active: editor?.isActive('italic') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleItalic().run()"><i class="bi bi-type-italic" /></button>
        <button type="button" class="description-tool" title="Underline" aria-label="Underline" :class="{ active: editor?.isActive('underline') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleUnderline().run()"><i class="bi bi-type-underline" /></button>
        <button type="button" class="description-tool" title="Strikethrough" aria-label="Strikethrough" :class="{ active: editor?.isActive('strike') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleStrike().run()"><i class="bi bi-type-strikethrough" /></button>
        <span class="description-toolbar-divider" />
        <button type="button" class="description-tool" title="Bulleted list" aria-label="Bulleted list" :class="{ active: editor?.isActive('bulletList') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleBulletList().run()"><i class="bi bi-list-ul" /></button>
        <button type="button" class="description-tool" title="Numbered list" aria-label="Numbered list" :class="{ active: editor?.isActive('orderedList') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleOrderedList().run()"><i class="bi bi-list-ol" /></button>
        <button type="button" class="description-tool" title="Block quote" aria-label="Block quote" :class="{ active: editor?.isActive('blockquote') }" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().toggleBlockquote().run()"><i class="bi bi-quote" /></button>
        <span class="description-toolbar-divider" />
        <button type="button" class="description-tool" title="Align left" aria-label="Align left" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().setTextAlign('left').run()"><i class="bi bi-text-left" /></button>
        <button type="button" class="description-tool" title="Align center" aria-label="Align center" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().setTextAlign('center').run()"><i class="bi bi-text-center" /></button>
        <button type="button" class="description-tool" title="Align right" aria-label="Align right" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().setTextAlign('right').run()"><i class="bi bi-text-right" /></button>
        <span class="description-toolbar-divider" />
        <button type="button" class="description-tool" title="Insert or edit link" aria-label="Insert link" :class="{ active: editor?.isActive('link') }" :disabled="!editor" @mousedown.prevent @click="promptForLink"><i class="bi bi-link-45deg" /></button>
        <button type="button" class="description-tool" title="Insert image from product photos" aria-label="Insert image" :disabled="!editor" @mousedown.prevent @click="openMediaPicker"><i class="bi bi-image" /></button>
        <button type="button" class="description-tool" title="Insert specifications table" aria-label="Insert table" :disabled="!editor" @mousedown.prevent @click="editor?.chain().focus().insertTable({ rows: 4, cols: 2, withHeaderRow: true }).run()"><i class="bi bi-table" /></button>
        <button type="button" class="description-tool description-tool-more" title="Add table row" aria-label="Add table row" :disabled="!editor?.isActive('table')" @mousedown.prevent @click="editor?.chain().focus().addRowAfter().run()"><i class="bi bi-node-plus" /></button>
        <button type="button" class="description-tool description-tool-more" title="Undo" aria-label="Undo" :disabled="!editor?.can().undo()" @mousedown.prevent @click="editor?.chain().focus().undo().run()"><i class="bi bi-arrow-counterclockwise" /></button>
        <button type="button" class="description-tool description-tool-more" title="Redo" aria-label="Redo" :disabled="!editor?.can().redo()" @mousedown.prevent @click="editor?.chain().focus().redo().run()"><i class="bi bi-arrow-clockwise" /></button>
      </div>
      <div class="description-mode-switch" role="group" aria-label="Editor mode"><button type="button" :class="{ active: !preview }" :aria-pressed="!preview" @click="preview = false">Visual</button><button type="button" :class="{ active: preview }" :aria-pressed="preview" @click="preview = true">Preview</button></div>
    </div>
    <EditorContent v-if="!preview" :editor="editor" />
    <div v-else class="description-live-preview"><div v-if="editor?.getHTML() !== '<p></p>'" class="product-description-content" v-html="editor?.getHTML()" /><div v-else class="description-preview-empty">Your formatted description preview will appear here.</div></div>
    <div class="description-editor-footer"><span><i class="bi bi-info-circle" /> Format text directly, like in WordPress</span><span>{{ editor?.getText().length ?? description.length }} characters</span></div>
    <div v-if="mediaOpen" class="description-media-backdrop" @click.self="mediaOpen = false">
      <section class="description-media-dialog" role="dialog" aria-modal="true" aria-labelledby="description-media-title">
        <header><div><h3 id="description-media-title">Product photos</h3><p>Choose a photo to add to the description.</p></div><button type="button" class="description-tool" aria-label="Close media library" @click="mediaOpen = false"><i class="bi bi-x-lg" /></button></header>
        <div v-if="mediaLoading" class="description-media-loading" aria-busy="true" aria-label="Loading photos"><span v-for="item in 6" :key="item" class="skeleton-shape skeleton-media-square" /></div>
        <p v-else-if="mediaError" class="description-media-state text-danger">{{ mediaError }}</p>
        <p v-else-if="!mediaImages.length" class="description-media-state">No product photos yet. Upload photos in the Product photos section first.</p>
        <div v-else class="description-media-grid"><button v-for="image in mediaImages" :key="image.id" type="button" class="description-media-choice" @click="insertMediaImage(image)"><img :src="image.urls.thumb.jpeg || image.urls.thumb.webp" :alt="image.alt || 'Product photo'"><span>{{ image.isMain ? 'Main photo' : image.alt || 'Choose photo' }}</span></button></div>
      </section>
    </div>
  </div>
</template>
