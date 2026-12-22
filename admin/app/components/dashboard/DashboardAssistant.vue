<script setup lang="ts">
const auth = useAuthStore();
const api = useApi();
const router = useRouter();
const starting = ref(false);
const error = ref("");
const pendingQuestion = useDashboardQuestion();
const question = ref("");
const placeholder = "Ask Kaufbund AI about orders, products or customers…";
const input = ref<HTMLTextAreaElement>();
const prompts = computed(() =>
  [
    {
      title: "Review drafts",
      hint: "Which orders need confirmation?",
      icon: "file-earmark-text",
      permission: "orders.read",
      text: "Which draft orders are awaiting confirmation? Show the customer, order number and total for each.",
    },
    {
      title: "Check stock",
      hint: "What needs restocking today?",
      icon: "boxes",
      permission: "inventory.read",
      text: "Which products need restocking? Group out-of-stock and low-stock products separately.",
    },
    {
      title: "Find products",
      hint: "Show me products under $20.",
      icon: "box-seam",
      permission: "products.read",
      text: "Help me find a product by name or SKU and check its price.",
    },
    {
      title: "Customer history",
      hint: "Who ordered from us this week?",
      icon: "people",
      permission: "clients.read",
      text: "Help me look up a customer and summarize their recent orders.",
    },
  ].filter((item) => auth.hasPermission(item.permission)),
);

const focused = ref(false);
const motionAllowed = ref(false);
const hintText = ref("");
const examples = computed(() => {
  const hints = prompts.value.map((item) => item.hint);
  return hints.length > 1
    ? hints
    : [placeholder, ...hints, "What can you help me with?"];
});
const typingHint = computed(
  () => motionAllowed.value && !focused.value && !question.value,
);

onMounted(() => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const update = () => {
    motionAllowed.value = !reduced.matches && !document.hidden;
  };
  update();
  reduced.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
  onBeforeUnmount(() => {
    reduced.removeEventListener("change", update);
    document.removeEventListener("visibilitychange", update);
  });
});

watch([typingHint, examples], ([active, phrases], _, cleanup) => {
  if (!active) return;
  let index = 0;
  let deleting = false;
  let length = 0;
  let timer: ReturnType<typeof setTimeout>;
  function tick() {
    const phrase = phrases[index]!;
    length += deleting ? -1 : 1;
    hintText.value = phrase.slice(0, length);
    // Pause at word boundaries without adding random jitter.
    let delay = deleting ? 26 : phrase[length - 1] === " " ? 100 : 46;
    if (length === phrase.length) {
      deleting = true;
      delay = 2300;
    } else if (length === 0) {
      deleting = false;
      index = (index + 1) % phrases.length;
      delay = 350;
    }
    timer = setTimeout(tick, delay);
  }
  tick();
  cleanup(() => clearTimeout(timer));
});

function suggest(text: string) {
  question.value = text;
  nextTick(() => {
    input.value?.focus();
    input.value?.setSelectionRange(text.length, text.length);
  });
}

async function submit() {
  const text = question.value.trim();
  const ownerId = auth.user?.id;
  if (
    !ownerId ||
    !text ||
    starting.value ||
    !auth.user?.permissions.includes("ai.use")
  )
    return;
  starting.value = true;
  error.value = "";
  const origin = router.currentRoute.value;
  try {
    const { id } = await api.aiV2.createConversation();
    if (router.currentRoute.value !== origin || auth.user?.id !== ownerId)
      return;
    pendingQuestion.value = { id, ownerId, text };
    const failure = await router.push({ path: "/ai", query: { chat: id } });
    if (failure || router.currentRoute.value.path !== "/ai") {
      error.value = "Could not open the chat. Please try again.";
    }
  } catch {
    error.value = "Could not start a new chat. Please try again.";
  } finally {
    if (error.value) pendingQuestion.value = null;
    starting.value = false;
  }
}

function onEnter(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  if (!event.repeat) submit();
}
</script>

<template>
  <form
    class="dashboard-assistant"
    aria-label="Kaufbund AI"
    @submit.prevent="submit"
  >
    <div class="ask-row">
      <i class="bi bi-stars" aria-hidden="true" />
      <div class="ask-field">
        <textarea
          ref="input"
          v-model="question"
          rows="1"
          maxlength="1600"
          :readonly="starting"
          aria-label="Ask Kaufbund AI"
          :placeholder="placeholder"
          @focus="focused = true"
          @blur="focused = false"
          @keydown.enter.exact="onEnter"
        />
        <span v-if="typingHint" class="typing-hint" aria-hidden="true">{{
          hintText
        }}</span>
      </div>
      <button
        class="send"
        type="submit"
        :disabled="starting || !question.trim()"
        aria-label="Send to Kaufbund AI"
      >
        <span
          v-if="starting"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        />
        <i v-else class="bi bi-arrow-up" aria-hidden="true" />
      </button>
    </div>
    <p v-if="error" role="alert" class="small text-danger mb-0">{{ error }}</p>
    <div
      v-if="prompts.length"
      class="examples"
      aria-label="Suggested questions"
      role="group"
    >
      <button
        v-for="item in prompts"
        :key="item.title"
        type="button"
        :disabled="starting"
        @click="suggest(item.text)"
      >
        <i :class="['bi', 'bi-' + item.icon]" aria-hidden="true" />{{
          item.title
        }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.dashboard-assistant {
  min-width: 0;
  background: var(--surface);
  color: var(--charcoal);
  border-radius: var(--radius-panel);
  padding: 14px 16px;
}
.dashboard-assistant:has(textarea:focus) {
  outline: 1px solid var(--charcoal);
}
.ask-row,
.examples,
.examples button {
  display: flex;
  align-items: center;
}
.ask-row {
  gap: 12px;
}
.ask-row > i {
  font-size: 20px;
  margin-inline: 4px;
}
.ask-field {
  position: relative;
  flex: 1;
  min-width: 0;
  font-size: 16px;
  line-height: 24px;
}
.ask-row textarea {
  display: block;
  width: 100%;
  field-sizing: content;
  min-width: 0;
  min-height: 24px;
  max-height: 120px;
  padding: 0;
  border: none;
  resize: none;
  font: inherit;
  color: inherit;
  background: transparent;
}
.ask-row textarea:focus {
  outline: none;
  box-shadow: none;
}
.ask-row textarea::placeholder {
  color: var(--text-secondary);
}
/* The native placeholder reserves the full height even while the hint is typing. */
.typing-hint {
  display: none;
}
@media (prefers-reduced-motion: no-preference) {
  .ask-field:has(.typing-hint) textarea::placeholder {
    color: transparent;
  }
  .typing-hint {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .typing-hint::after {
    content: "";
    display: inline-block;
    height: 1em;
    border-left: 1px solid currentColor;
    vertical-align: -0.12em;
    animation: hint-caret 1s steps(2, jump-none) infinite;
  }
  @keyframes hint-caret {
    to {
      opacity: 0;
    }
  }
}
.dashboard-assistant button {
  border: none;
  border-radius: var(--radius-control);
}
.dashboard-assistant button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.send {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  background: var(--charcoal);
  color: var(--surface);
  font-size: 18px;
}
.send:disabled {
  background: var(--surface-soft);
  color: var(--text-muted);
}
.send:enabled:hover {
  opacity: 0.85;
}
.examples {
  gap: 8px;
  margin: 10px 0 0 40px;
  flex-wrap: wrap;
}
.examples button {
  gap: 7px;
  padding: 6px 10px;
  font-size: 13px;
  font-weight: 500;
  color: inherit;
  background: var(--surface-soft);
}
.examples button:hover {
  background: var(--surface-active);
}
.examples i {
  color: var(--text-secondary);
  font-size: 14px;
}
@media (max-width: 640px) {
  .dashboard-assistant {
    padding: 12px;
  }
  .ask-row {
    gap: 8px;
  }
  .examples {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-left: 0;
    gap: 6px;
  }
  .examples button {
    font-size: 12px;
    min-height: 42px;
    justify-content: center;
    padding: 4px;
    white-space: normal;
  }
}
</style>
