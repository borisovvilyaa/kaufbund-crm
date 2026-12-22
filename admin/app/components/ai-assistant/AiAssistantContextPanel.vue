<script setup lang="ts">
import { statusLabel } from '~/utils/format'
import type { ContextPanelModel } from "~/utils/ai-assistant/context";

defineProps<{
  model: ContextPanelModel | null;
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <Transition name="ai-context">
    <aside
      v-if="open && model"
      class="ai-context-panel"
      :aria-label="model.title"
    >
      <header class="ai-context-header">
        <div>
          <p class="ai-context-kicker">{{ model.kind.replaceAll("_", " ") }}</p>
          <h2>{{ model.title }}</h2>
          <p v-if="model.subtitle" class="ai-context-subtitle">{{ model.subtitle }}</p>
        </div>
        <button type="button" class="ai-context-close" aria-label="Close context panel" @click="emit('close')">
          <i class="bi bi-x-lg" aria-hidden="true" />
        </button>
      </header>

      <div v-if="model.status" class="ai-context-status">
        <span />
        {{ statusLabel(model.status) }}
      </div>

      <div class="ai-context-body">
        <dl class="ai-context-list">
          <div v-for="item in model.items" :key="`${item.label}-${item.value}`">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value }}</dd>
          </div>
        </dl>

        <div v-if="model.totals?.length" class="ai-context-totals">
          <div v-for="total in model.totals" :key="total.label" class="ai-context-total-row">
            <span>{{ total.label }}</span>
            <strong>{{ total.value }}</strong>
          </div>
        </div>
      </div>

      <footer v-if="model.href" class="ai-context-footer">
        <NuxtLink :to="model.href" class="ai-context-link">
          {{ model.hrefLabel || "Open in CRM" }}
          <i class="bi bi-arrow-right" aria-hidden="true" />
        </NuxtLink>
      </footer>
    </aside>
  </Transition>
</template>
