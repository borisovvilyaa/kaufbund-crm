<script setup lang="ts">
const auth = useAuthStore()
const panels = defineModel<string[]>({required:true})
const defaults = [...panels.value]
const settings = ref(false)
const hidden = ref<string[]>(['/analytics','/orders','/products'])
const key = () => 'overview:' + auth.user?.id
const options = computed(() => [
  { label: 'Add product', icon: 'bi-box-seam', to: '/products/new', permission: 'products.create' },
  { label: 'Inventory', icon: 'bi-boxes', to: '/inventory', permission: 'inventory.read' },
  { label: 'Customers', icon: 'bi-people', to: '/clients', permission: 'clients.read' },
  { label: 'Kaufbund AI', icon: 'bi-stars', to: '/ai', permission: 'ai.use' },
  { label: 'Analytics', icon:'bi-bar-chart', to:'/analytics', permission:'orders.read' },
  { label: 'Orders', icon:'bi-receipt', to:'/orders', permission:'orders.read' },
  { label: 'Products', icon:'bi-box-seam', to:'/products', permission:'products.read' },
].filter(item => item.permission==='ai.use' ? auth.user?.permissions.includes(item.permission) : auth.hasPermission(item.permission)))
const actions = computed(()=>options.value.filter(a=>!hidden.value.includes(a.to)))
const allowed = computed(()=>panels.value.filter(label => {
  if (label==='Recent activity') return auth.hasPermission('audit.read')
  if (label==='Inventory health') return auth.hasPermission('inventory.read')
  return auth.hasPermission('orders.read') || (label==='Needs attention' && auth.hasPermission('inventory.read'))
}))
function move(label:string, offset:number) {
  const values = [...panels.value]
  const target = allowed.value[allowed.value.indexOf(label)+offset]
  if (!target) return
  values[values.indexOf(label)] = target
  values[panels.value.indexOf(target)] = label
  panels.value = values
}
function toggle(url:string) {
  hidden.value = hidden.value.includes(url) ? hidden.value.filter(item=>item!==url) : [...hidden.value,url]
}
onMounted(()=>{
  try {
    const saved = JSON.parse(localStorage.getItem(key()) || '{}')
    if (Array.isArray(saved.hidden)) hidden.value=saved.hidden
    if (Array.isArray(saved.panels) && defaults.length===saved.panels.length && defaults.every(p=>saved.panels.includes(p))) panels.value=saved.panels
  } catch { /* Optional preferences */ }
})
watch([hidden,panels],()=>{
  try { localStorage.setItem(key(),JSON.stringify({hidden:hidden.value,panels:panels.value})) } catch { /* Memory only */ }
})
</script>

<template>
  <section v-if="options.length" class="dashboard-quick-actions" aria-labelledby="dashboard-actions-title">
    <h2 id="dashboard-actions-title" class="dashboard-quick-actions-label">Quick actions</h2>
    <nav class="dashboard-actions-list" aria-labelledby="dashboard-actions-title">
      <NuxtLink v-for="action in actions" :key="action.to" :to="action.to" class="dashboard-action-link">
        <span v-if="action.to === '/products/new'" class="dashboard-package-plus" aria-hidden="true">
          <i :class="['bi', action.icon]" />
          <i class="bi bi-plus dashboard-package-plus-mark" />
        </span>
        <i v-else :class="['bi', action.icon]" aria-hidden="true" />
        <span>{{ action.label }}</span>
      </NuxtLink>
      <button class="dashboard-action-link" type="button" aria-label="Customize dashboard" title="Customize dashboard" @click="settings=true"><i class="bi bi-sliders2" /></button>
    </nav>
    <AdminModal v-model="settings" title="Customize dashboard">
      <fieldset @input.stop @change.stop><legend class="h6">Quick actions</legend>
        <label v-for="item in options" :key="item.to" class="d-flex gap-2 py-2">
          <input type="checkbox" :checked="!hidden.includes(item.to)" @change="toggle(item.to)" />{{ item.label }}
        </label>
      </fieldset>
      <h3 class="h6 mt-4">Panel order</h3>
      <div v-for="(label,i) in allowed" :key="label" class="d-flex align-items-center gap-2 py-1">
        <span class="me-auto">{{ label }}</span>
        <button class="btn btn-outline-secondary" :disabled="i===0" :aria-label="'Move '+label+' up'" @click="move(label,-1)">↑</button>
        <button class="btn btn-outline-secondary" :disabled="i===allowed.length-1" :aria-label="'Move '+label+' down'" @click="move(label,1)">↓</button>
      </div>
      <template #footer><button class="btn btn-primary" @click="settings=false">Done</button></template>
    </AdminModal>
  </section>
</template>
