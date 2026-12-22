<script setup lang="ts">
import { AI_SUGGESTIONS, type SuggestionAction } from "~/utils/ai-assistant/conversations";

defineProps<{
  disabled?: boolean;
}>();

const emit = defineEmits<{
  select: [action: SuggestionAction];
}>();
</script>

<template>
  <div class="ai-welcome" role="region" aria-label="AI welcome">
    <span class="ai-welcome-mark" aria-hidden="true">
      <i class="bi bi-stars" />
    </span>
    <h2 class="ai-welcome-title">How can I help you today?</h2>
    <p class="ai-welcome-copy">Search your CRM or prepare your next action.</p>
    <div class="ai-suggestion-grid">
      <button
        v-for="(action, index) in AI_SUGGESTIONS"
        :key="action.id"
        type="button"
        class="ai-suggestion-card"
        :style="{ '--stagger': `${index * 40}ms` }"
        :disabled="disabled"
        @click="emit('select', action)"
      >
        <span class="ai-suggestion-icon" aria-hidden="true">
          <i class="bi" :class="action.icon" />
        </span>
        <span class="ai-suggestion-copy">
          <strong>{{ action.title }}</strong>
          <small>{{ action.description }}</small>
        </span>
        <i class="bi bi-arrow-right ai-suggestion-arrow" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
