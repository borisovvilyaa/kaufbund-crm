<script setup lang="ts">
const files = defineModel<File[]>({ required: true })
const props = defineProps<{ disabled?: boolean }>()
const picker = ref<HTMLInputElement>()
const error = ref('')
const accept = '.xlsx,.csv,.tsv,.pdf,.docx,.txt,.md,.json'
function choose() {
  if (!picker.value) return
  select(picker.value.files)
  picker.value.value = ''
}

function select(incoming: FileList | null) {
  if (!incoming?.length || props.disabled) return
  const next = [...files.value]
  for (const file of Array.from(incoming)) {
    if (next.some(existing => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified)) continue
    next.push(file)
  }
  error.value = next.length > 10 ? 'Attach up to 10 files.'
    : next.some(file => !file.size) ? 'Empty files are not supported.'
    : next.reduce((total,file)=>total+file.size,0) > 100 * 1024 ** 2 ? 'Maximum total size is 100 MB.'
    : next.some(file => !accept.split(',').some(ext => file.name.toLowerCase().endsWith(ext))) ? 'Choose XLSX, CSV, TSV, PDF, DOCX, TXT, MD or JSON.'
    : ''
  if (!error.value) files.value = next
}
watch(files, () => { error.value = '' })

const events = new AbortController()
onMounted(() => {
  const zone = picker.value?.closest<HTMLElement>('.ai-chat-surface, [role="dialog"]')
  if (!zone) return
  const options = { signal: events.signal }
  const clear = () => zone.classList.remove('ai-dropping')
  function over(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = props.disabled ? 'none' : 'copy'
    zone!.classList.toggle('ai-dropping', !props.disabled)
  }
  zone.addEventListener('dragenter', over, options)
  zone.addEventListener('dragover', over, options)
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget as Node | null)) clear()
  }, options)
  zone.addEventListener('drop', event => {
    clear()
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    select(event.dataTransfer.files)
  }, options)
  events.signal.addEventListener('abort', clear)
})
onBeforeUnmount(() => events.abort())
</script>

<template>
  <div class="file-picker">
    <input ref="picker" hidden multiple type="file" :accept="accept" :disabled="disabled" @change="choose">
    <button type="button" class="add-files" aria-label="Attach files" :disabled="disabled"
      title="XLSX, CSV, TSV, PDF, DOCX, TXT, MD, JSON · up to 100 MB" @click="picker?.click()">
      <i class="bi bi-plus-lg" aria-hidden="true" />
    </button>
    <small>{{ files.length ? files.length + ' / 10' : 'Attach or drop files' }} · 100 MB total</small>
    <small v-if="error" role="alert" class="text-danger">{{ error }}</small>
  </div>
</template>
<style scoped>
.file-picker { display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; color:var(--bs-secondary-color) }
.add-files { display:grid;place-items:center;border:1px solid var(--admin-border);background:var(--surface,#fff);color:var(--charcoal);width:36px;height:36px;border-radius:50%;font-size:18px }
.add-files:hover {background:var(--surface-soft,#eee)}
small { font-size:11px }
.add-files:disabled {opacity:.55}
:global(.ai-dropping) { outline: 2px dashed #2563eb; outline-offset: -6px; background: #eff6ff !important; }
:global(.ai-dropping .file-picker)::before { content: 'Drop file to attach'; font-weight: 600; color: #1d4ed8; }
</style>
