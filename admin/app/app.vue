<script setup lang="ts">
import ToastViewport from '~/components/ui/toast/ToastViewport.vue'
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
const prompt = ref('')
const confirmLabel = ref('')
let resolve: ((accepted:boolean)=>void) | undefined
provide(confirmKey, (message, label='Confirm') => new Promise<boolean>(done=>{
  if(resolve) { done(false); return }
  prompt.value=message
  confirmLabel.value=label
  resolve=done
}))
function finish(accepted:boolean){
  prompt.value=''
  resolve?.(accepted)
  resolve=undefined
}
</script>

<template>
  <NuxtLayout>
    <NuxtPage :transition="{ name: 'admin-page', mode: 'out-in' }" />
  </NuxtLayout>
  <ToastViewport />
  <AdminModal :model-value="!!prompt" :title="prompt" @update:model-value="finish(false)">
    <template #footer>
      <AdminActionButton @click="finish(false)">Cancel</AdminActionButton>
      <AdminActionButton variant="primary" @click="finish(true)">{{ confirmLabel }}</AdminActionButton>
    </template>
  </AdminModal>
</template>
