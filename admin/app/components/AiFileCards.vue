<script setup lang="ts">
defineProps<{files: readonly {name:string; size?:number}[]; removable?:boolean; disabled?:boolean}>()
defineEmits<{remove:[index:number]}>()
function size(bytes:number) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1)+' MB' : Math.ceil(bytes / 1024)+' KB'
}
</script>
<template>
  <div v-if="files.length" class="attachments" aria-label="Attachments">
    <div v-for="(item,index) in files" :key="index" class="attachment" :title="item.name">
      <i class="bi" :class="/\.(xlsx|csv|tsv)$/i.test(item.name) ? 'bi-file-earmark-spreadsheet sheet' : /\.pdf$/i.test(item.name) ? 'bi-file-earmark-pdf pdf' : 'bi-file-earmark-text'" aria-hidden="true" />
      <div><strong>{{ item.name }}</strong><small>{{ item.name.split('.').pop()?.toUpperCase() }}{{ item.size ? ' · '+size(item.size) : '' }}</small></div>
      <button v-if="removable" type="button" :disabled="disabled" :aria-label="'Remove file '+item.name" @click="$emit('remove',index)"><i class="bi bi-x" /></button>
    </div>
  </div>
</template>
<style scoped>
.attachments{display:flex;gap:8px;max-width:100%;overflow-x:auto;padding:3px 1px 5px;scrollbar-width:thin}
.attachment{display:flex;align-items:center;gap:10px;border:1px solid var(--admin-border);background:var(--surface,#fff);padding:9px;border-radius:14px;flex:0 0 min(222px,90%);min-width:0;text-align:left}
.attachment>i{background:#4367b5;color:white;display:grid;place-items:center;flex:none;width:36px;height:40px;border-radius:9px;font-size:20px}
.attachment>i.sheet{background:#178362}.attachment>i.pdf{background:#ce504a}
.attachment div{min-width:0;flex:1}
strong,small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
strong{font-size:13px;font-weight:600}small{font-size:11px;color:var(--text-secondary)}
button{border:none;background:var(--surface-soft,#eee);border-radius:50%;width:24px;height:24px;padding:0;align-self:flex-start;line-height:1}
button:hover{background:#ddd}
</style>
