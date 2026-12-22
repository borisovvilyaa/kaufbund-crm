<script setup lang="ts">
import AdminActionButton from './AdminActionButton.vue'
import AdminActionGroup from './AdminActionGroup.vue'
withDefaults(defineProps<{
  saving?: boolean
  disabled?: boolean
  cancelDisabled?: boolean
  submitLabel?: string
  busyLabel?: string
  submitType?: 'button' | 'submit'
  submitIcon?: string
  form?: string
  cancelTo?: string
  cancelLabel?: string
}>(), { saving: false, disabled: false, cancelDisabled: false, submitLabel: 'Save changes', busyLabel: 'Saving…', submitType: 'submit', cancelLabel: 'Cancel' })
defineEmits<{ cancel: []; primary: [] }>()
</script>

<template>
  <AdminActionGroup class="kaufbund-form-actions" :mobile-columns="2" aria-label="Form actions">
    <AdminActionButton data-form-cancel :to="cancelTo" :disabled="saving || cancelDisabled" @click="$emit('cancel')">{{ cancelLabel }}</AdminActionButton>
    <AdminActionButton data-form-save variant="primary" :type="submitType" :form="form" :disabled="disabled" :loading="saving" :loading-label="busyLabel" :icon="submitIcon" @click="$emit('primary')">{{ submitLabel }}</AdminActionButton>
  </AdminActionGroup>
</template>

