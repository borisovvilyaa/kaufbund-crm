<script setup lang="ts">
import AiRunProgress from '~/components/ai-assistant/AiRunProgress.vue'
import AdminDrawer from '~/components/ui/drawer/AdminDrawer.vue'
import type { Workspace, AiAttachment } from '~/composables/useAiWorkspace'

const shown = defineModel<boolean>({ required: true })
const visible = ref(false)
watch(visible, (value) => {
  if (!value) shown.value = false
})
const ai = useAiV2()
const http = useApiClient()
const auth = useAuthStore()
const route = useRoute()
const page = useState<{ path: string; ids?: string[]; filters?: string } | null>('ai-page', () => null)
const data = ref<Workspace>()
const enabled = ref(true)
const notes = ref<string[]>([])
const files = shallowRef<File[]>([])
const draft = ref('')
const sending = ref(false)
const error = ref('')
const input = ref<HTMLTextAreaElement>()
const bottom = ref<HTMLElement>()
const labels: Record<string, string> = {
  clients: 'Customers',
  orders: 'Orders',
  products: 'Products',
  inventory: 'Inventory',
  analytics: 'Analytics',
  '': 'Overview',
}
const types = { clients: 'Client', products: 'Product', orders: 'Order' } as const
const suggestions: Record<string, string[]> = {
  clients: [
    'Review purchase history',
    'Suggest a repeat order using current stock and prices',
    'Recommend complementary products',
  ],
  orders: ['Check availability', 'Review discounts', 'Suggest additional products'],
  products: ['Analyze sales', 'Check stock', 'Suggest a clearer product description'],
  inventory: ['Identify stock risks', 'Plan replenishment for the next 14 days'],
}
const section = computed(() => route.path.split('/')[1] || '')
const attached = computed(() => {
  const key = section.value
  const type = types[key as keyof typeof types]
  const detail = String(route.params.id || '')
  const list = page.value?.path === route.path ? page.value : null
  const ids =
    type && auth.hasPermission(key + '.read')
      ? /^[a-f0-9-]{36}$/i.test(detail)
        ? [detail]
        : list?.ids || []
      : []
  return { type, ids, filters: list?.filters, label: labels[key] || 'Workspace' }
})
const fullChat = computed(() =>
  ai.activeConversationId.value ? '/ai?chat=' + ai.activeConversationId.value : '/ai',
)
const saved = useState<string | null>('assistant-chat:' + auth.user?.id + ':' + route.fullPath, () => null)
function newChat() {
  if (blocked.value) return
  ai.closeStream()
  saved.value = ai.activeConversationId.value = null
  ai.messages.value = []
  ai.activeRun.value = null
  ai.error.value = error.value = draft.value = ''
  files.value = []
  notes.value = []
  input.value?.focus()
}
const blocked = computed(
  () => ai.isLoading.value || sending.value || ai.isSending.value || ai.runInProgress.value,
)
onMounted(async () => {
  visible.value = true
  await nextTick()
  input.value?.focus()
  if (saved.value) {
    await ai.openConversation(saved.value)
    if (!ai.activeConversationId.value) saved.value = null
  }
  try {
    data.value = await http.get<Workspace>('/ai/v2/workspace')
  } catch {
    error.value = 'Memory and reports could not be loaded.'
  }
})
watch(
  () => [ai.messages.value.length, ai.previewText.value.length],
  async () => {
    await nextTick()
    bottom.value?.scrollIntoView({ block: 'nearest' })
  },
)
async function submit() {
  if ((!draft.value.trim() && !files.value.length) || blocked.value) return
  const pageInfo = attached.value
  if (enabled.value && pageInfo.ids.length > 20) {
    error.value = 'Select up to 20 records or remove page context.'
    return
  }
  sending.value = true
  error.value = ''
  const submitted = draft.value
  const attachment: AiAttachment = { noteIds: notes.value.slice() }
  let text = draft.value.trim() || 'Analyze the attached files and summarize their contents.'
  if (enabled.value) {
    if (pageInfo.ids.length) {
      attachment.entityType = pageInfo.type
      attachment.entityIds = pageInfo.ids
    }
    text += '\n\n[Page: ' + pageInfo.label + (pageInfo.filters ? ' · Filters: ' + pageInfo.filters : '') + ']'
  }
  try {
    if (!ai.activeConversationId.value) await ai.createConversation()
    saved.value = ai.activeConversationId.value
    if (await ai.send(text, attachment, files.value)) {
      files.value = []
      if (draft.value === submitted) draft.value = ''
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not start conversation.'
  } finally {
    sending.value = false
  }
}
</script>
<template>
  <AdminDrawer v-model="visible" title="Kaufbund AI" width="510px">
    <div class="assistant-side">
      <nav>
        <button
          v-if="ai.activeConversationId.value"
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="blocked"
          @click="newChat"
        >
          New chat</button
        ><NuxtLink :to="fullChat">Full chat →</NuxtLink
        ><NuxtLink to="/ai/workspace">Memory &amp; reports</NuxtLink>
      </nav>
      <template v-if="!ai.isLoading.value && !ai.messages.value.length && !sending">
        <h3>How can I help?</h3>
        <button
          v-for="suggestion in (enabled && suggestions[section]) || [
            'Review recent orders',
            'Identify stock risks',
          ]"
          :key="suggestion"
          class="prompt"
          @click="draft = suggestion; input?.focus()"
        >
          {{ suggestion }}
        </button>
        <NuxtLink
          v-for="item in data?.digests.filter((d) => d.history.length)"
          :key="item.kind"
          to="/ai/workspace"
          >{{ item.history[0]?.report }}</NuxtLink
        >
      </template>
      <AdminContentSkeleton v-if="ai.isLoading.value" variant="conversation" label="Loading conversation" :rows="2" />
      <TransitionGroup v-else tag="div" role="log" name="ai-message" class="ai-panel-log">
        <article
          v-for="message in ai.messages.value"
          :key="message.role === 'USER' && message.clientMessageId ? message.clientMessageId : message.id"
          :class="{ mine: message.role === 'USER', 'message-assistant': message.role === 'ASSISTANT', 'is-streamed': ai.wasPreviewed(message) }"
        >
          <strong>{{ message.role === 'USER' ? 'You' : 'Kaufbund AI' }}</strong>
          <AiFileCards :files="message.content.files ?? (message.content.file ? [message.content.file] : [])" />
          <p>{{ message.content.text }}</p>
          <WorkspaceProposal
            v-if="message.role === 'ASSISTANT' && message.content.workspaceAction"
            :action="message.content.workspaceAction"
          />
          <ResultSheet v-if="message.content.items?.length" :rows="message.content.items" expanded />
          <NuxtLink
            v-if="
              message.content.approval ||
              message.content.analysis ||
              (!message.content.text && !message.content.items?.length)
            "
            :to="fullChat"
            >Review in full chat →</NuxtLink
          >
        </article>
      </TransitionGroup>
      <AiRunProgress
        v-if="ai.runInProgress.value && !ai.isLoading.value"
        :key="ai.activeRun.value?.id"
        :stage="ai.activeRun.value?.task?.currentStage"
        :preview="ai.previewText.value"
        :finishing="ai.finishingAnswer.value"
        :stopping="ai.isCancelling.value"
        compact
      />
      <small v-if="ai.activeRun.value?.meter?.cost != null"
        >{{ ai.activeRun.value.meter.calls }} calls · USD {{ ai.activeRun.value.meter.cost }}</small
      >
      <AssistantRecovery
        v-if="ai.activeRun.value && ['FAILED','OUTCOME_UNKNOWN'].includes(ai.activeRun.value.status)"
        :key="ai.activeRun.value.id"
        :run="ai.activeRun.value"
        @restore="draft = ai.messages.value.findLast(m=>m.role==='USER')?.content.text || draft"
      />
      <p v-else-if="error || ai.error.value" role="alert">{{ error || ai.error.value }}</p>
      <span ref="bottom" />
    </div>
    <template #footer>
      <form class="assistant-side" @submit.prevent="submit">
        <div class="d-flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            :aria-pressed="enabled"
            @click="enabled = !enabled"
          >
            {{ enabled ? '' : 'Attach '
            }}{{ attached.ids.length ? attached.type + ' · ' + attached.ids.length : attached.label }}
            {{ enabled ? '×' : '' }}
          </button>
          <details v-if="data?.notes.length">
            <summary>Memory ({{ notes.length }}/5)</summary>
            <label v-for="n in data.notes" :key="n.id"
              ><input
                v-model="notes"
                type="checkbox"
                :value="n.id"
                :disabled="notes.length >= 5 && !notes.includes(n.id)"
              />
              {{ n.body }}</label
            >
          </details>
        </div>
      <AiFileCards :files="files" removable :disabled="blocked" @remove="files = files.filter((_,i) => i !== $event)" />
        <AiFilePicker v-model="files" :disabled="blocked" />
        <textarea
          ref="input"
          v-model="draft"
          class="form-control"
          rows="3"
          maxlength="1600"
          placeholder="Ask Kaufbund AI…"
          aria-label="Message"
          @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(), submit())"
        />
        <button
          v-if="ai.runInProgress.value"
          type="button"
          class="btn btn-outline-secondary"
          :disabled="ai.isCancelling.value"
          @click="ai.cancelActiveRun()"
        >
          Stop
        </button>
        <button v-else class="btn submit" :disabled="blocked || (!draft.trim() && !files.length)">Send</button>
      </form>
    </template>
  </AdminDrawer>
</template>
<style scoped>
.assistant-side {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  width: 100%;
  font-size: 14px;
  overflow-wrap: anywhere;
}
nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
a,
small,
summary {
  color: var(--text-secondary);
}
h3 {
  margin: 18px 0 4px;
  font-size: 22px;
}
.prompt,
.mine {
  background: var(--surface-soft);
  border: 0;
  border-radius: 12px;
  padding: 14px;
  text-align: left;
  color: var(--primary);
}
.prompt:hover {
  background: var(--surface-hover);
}
article {
  padding: 14px 0;
  margin-bottom: 12px;
}
p {
  white-space: pre-wrap;
  margin: 6px 0;
}
.submit {
  justify-self: end;
  background: var(--primary);
  color: var(--surface);
}
details {
  max-height: 160px;
  overflow: auto;
}
label {
  display: block;
  margin: 6px 0;
}
</style>
