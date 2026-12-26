<script setup lang="ts">
const files = defineModel<File[]>('files', { required: true })
const props = defineProps<{
  modelValue: string;
  disabled?: boolean;
  sending?: boolean;
  runInProgress?: boolean;
  cancelling?: boolean;
  notice?: string;
  placeholder?: string;
  crmConnected?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
  submit: [];
  stop: [];
}>();

const textarea = ref<HTMLTextAreaElement | null>(null);
const composing = ref(false);

watch(
  () => props.modelValue,
  async () => {
    await nextTick();
    resize();
  },
);

function resize() {
  const el = textarea.value;
  if (!el) return;
  el.style.height = "0px";
  const next = Math.min(Math.max(el.scrollHeight, 32), 196);
  el.style.height = `${next}px`;
}

function onKeydown(event: KeyboardEvent) {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    !composing.value &&
    !event.repeat
  ) {
    event.preventDefault();
    if (canSend.value) emit("submit");
  }
}

const canSend = computed(
  () =>
    Boolean(props.modelValue.trim() || files.value.length) &&
    !props.disabled &&
    !props.sending &&
    !props.runInProgress,
);

const showStop = computed(() => Boolean(props.runInProgress));

defineExpose({
  focus: () => textarea.value?.focus(),
  resize,
});
</script>

<template>
  <footer class="ai-composer-area">
    <p v-if="notice" class="ai-composer-notice" role="status">{{ notice }}</p>
    <form class="ai-composer" @submit.prevent="canSend && emit('submit')">
      <AiFileCards :files="files" removable :disabled="disabled || sending" @remove="files = files.filter((_,i) => i !== $event)" />
      <textarea
        ref="textarea"
        :value="modelValue"
        rows="1"
        maxlength="12000"
        :disabled="disabled || sending"
        :placeholder="placeholder || 'Ask anything about your CRM…'"
        aria-label="Message Kaufbund AI"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
        @keydown="onKeydown"
        @compositionstart="composing = true"
        @compositionend="composing = false"
      />
      <div class="ai-composer-toolbar">
        <AiFilePicker v-model="files" :disabled="disabled || sending || runInProgress" />
        <div v-if="!files.length" class="ai-composer-meta">
          <span
            class="ai-composer-crm"
            :class="{ connected: crmConnected }"
            :title="crmConnected ? 'Kaufbund AI uses live CRM data with your permissions' : 'CRM context unavailable'"
          >
            <i class="bi bi-database" aria-hidden="true" />
            {{ crmConnected ? "CRM connected" : "CRM unavailable" }}
          </span>
        </div>
        <button
          v-if="showStop"
          type="button"
          class="ai-send-button is-stop"
          :disabled="cancelling"
          aria-label="Stop generation"
          @click="emit('stop')"
        >
          <i class="bi bi-stop-fill" aria-hidden="true" />
        </button>
        <button
          v-else
          type="submit"
          class="ai-send-button"
          :disabled="!canSend"
          aria-label="Send message"
        >
          <span v-if="sending" class="ai-button-spinner" aria-hidden="true" />
          <i v-else class="bi bi-arrow-up" aria-hidden="true" />
        </button>
      </div>
    </form>
    <p class="ai-composer-hint">
      <i class="bi bi-shield-check" aria-hidden="true" />
      Changes require your approval
    </p>
  </footer>
</template>
