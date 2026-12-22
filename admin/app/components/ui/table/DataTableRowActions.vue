<script setup lang="ts">
import { floatingPanelPosition } from '~/utils/floating-panel'
const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const position = ref({ top: '0px', left: '0px' })
const panel = ref<HTMLElement | null>(null)
async function show(event:MouseEvent) {
  if (open.value) { open.value = false; return }
  open.value = true
  await nextTick()
  const pointer = event.type==='contextmenu' && (event.clientX || event.clientY)
  const box = pointer ? new DOMRect(event.clientX,event.clientY,0,0) : trigger.value?.getBoundingClientRect()
  const menu = panel.value?.getBoundingClientRect()
  if (box && menu) position.value = floatingPanelPosition(box, menu.width, menu.height, innerWidth, innerHeight, pointer?'start':'end')
  panel.value?.querySelector<HTMLElement>('a,button:not(:disabled)')?.focus({preventScroll:true})
}
function dismiss() { open.value = false }
function close(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) { open.value = false; trigger.value?.focus() }
}
onMounted(() => { document.addEventListener('keydown', close); window.addEventListener('resize', dismiss); window.addEventListener('scroll', dismiss) })
onBeforeUnmount(() => { document.removeEventListener('keydown', close); window.removeEventListener('resize', dismiss); window.removeEventListener('scroll', dismiss) })
</script>
<template>
  <button ref="trigger" type="button" class="data-table-icon-action data-table-menu-trigger" aria-label="Row actions" :aria-expanded="open" @click.stop="show" @contextmenu.stop.prevent="show"><i class="bi bi-three-dots" /></button>
  <Teleport to="body">
    <div v-if="open" class="data-table-menu-backdrop" @click="open = false">
      <div ref="panel" class="data-table-action-menu" :style="position" role="group" aria-label="Row actions" @click="open = false"><slot /></div>
    </div>
  </Teleport>
</template>
