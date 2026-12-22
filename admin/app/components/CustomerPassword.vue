<script setup lang="ts">
const password = defineModel<string>({ required: true })
defineProps<{ required?: boolean; exists?: boolean }>()
const input = ref<HTMLInputElement>()
const visible = ref(false)
function generate() {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  password.value = btoa(String.fromCharCode(...bytes))
  visible.value = true
  void nextTick(() => input.value?.dispatchEvent(new Event('change', { bubbles:true })))
}
</script>
<template>
  <div>
    <label for="customer-password">{{ exists ? 'New password' : 'Set password' }}</label>
    <div class="d-flex align-items-center gap-2 my-2">
      <input ref="input" id="customer-password" v-model="password" :type="visible ? 'text' : 'password'"
        class="form-control" minlength="8" :required="required" autocomplete="new-password" aria-describedby="password-info" />
      <button type="button" class="btn btn-sm btn-outline-secondary" @click="visible = !visible">{{ visible ? 'Hide' : 'Show' }}</button>
      <button type="button" class="btn btn-sm btn-outline-secondary" @click="generate">Generate</button>
    </div>
    <small id="password-info" class="customer-muted">At least 8 characters. {{ !required && exists ? 'Leave blank to keep the current password.' : '' }}</small>
  </div>
</template>
<style scoped>input { min-width: 0 } button { flex-shrink: 0 }</style>
