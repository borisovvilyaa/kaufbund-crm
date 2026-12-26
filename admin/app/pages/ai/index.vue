<script setup lang="ts">
import AiRunProgress from '~/components/ai-assistant/AiRunProgress.vue'
import type { AiV2Message } from "~/utils/api/types";
import type { SuggestionAction } from "~/utils/ai-assistant/conversations";
import {
  proposalButtonLabel,
  type Proposal,
} from "~/utils/ai-assistant/proposal";
import {
  contextFromMessage,
  type ContextPanelModel,
} from "~/utils/ai-assistant/context";

definePageMeta({ title: "Kaufbund AI" });

const auth = useAuthStore();
const ai = useAiV2();
const aiRoute = useRoute();
const pendingQuestion = useDashboardQuestion();
const api = useApi();
const httpUndo=useApiClient();
const confirmUndo=useConfirmation();
async function undoBatch(change:Proposal){
  if(approvalBusy.value || !change.canUndo || !await confirmUndo("Restore the previous values for all records in this change?", "Undo changes"))return;
  approvalBusy.value=change.id;
  try {
    await httpUndo.post('/ai/v2/approvals/'+change.id+'/undo',{version:change.version,payloadHash:change.payloadHash});
    if(ai.activeConversationId.value)await ai.openConversation(ai.activeConversationId.value);
  }catch(error){approvalResults.value[change.id]=error instanceof Error?error.message:'Could not undo changes.'}
  finally{approvalBusy.value=null}
}

const initializingChat = ref(true);
const files = shallowRef<File[]>([])
watch(ai.activeConversationId, (_,previous) => { if (previous) files.value = [] })
const draft = ref("");
const drafts = ref<Record<string, string>>({});
const composerNotice = ref("");
const composerRef = ref<{ focus: () => void; resize: () => void } | null>(null);
const scrollPanel = ref<HTMLElement | null>(null);
const stickyBottom = ref(true);
const showScrollButton = ref(false);
const sidebarCollapsed = ref(false);
const mobileHistoryOpen = ref(false);
const searchQuery = ref("");
const contextOpen = ref(false);
const contextModel = ref<ContextPanelModel | null>(null);
const copiedMessageId = ref<string | null>(null);

const now = ref(Date.now());
let proposalClock: ReturnType<typeof setInterval> | undefined;

const approvalBusy = ref<string | null>(null);
const approvalDecision = ref<"approve" | "reject" | "check" | null>(null);
const approvalUncertain = ref<Record<string, boolean>>({});
const criticalProposal = ref<Proposal | null>(null);
const criticalRussian = ref(false);
const criticalOpen = computed({
  get: () => criticalProposal.value !== null,
  set: (open: boolean) => {
    if (!open) criticalProposal.value = null;
  },
});
const approvalResults = ref<Record<string, string>>({});
const invoiceBusy = ref<string | null>(null);
const invoiceErrors = ref<Record<string, string>>({});
const deletingConversationId = ref<string | null>(null);

const canUseAi = computed(
  () => auth.user?.permissions.includes("ai.use") ?? false,
);
const runRussian = computed(() => false);
const hasMessages = computed(() => ai.messages.value.length > 0);
const loadingThread = computed(() => ai.isLoading.value || (initializingChat.value && !hasMessages.value));
const showWelcome = computed(
  () =>
    canUseAi.value &&
    !loadingThread.value &&
    !ai.isSending.value &&
    !pendingQuestion.value &&
    (!ai.activeConversationId.value || !hasMessages.value),
);
const crmConnected = computed(() => canUseAi.value);
const activeRunLive = ai.runInProgress;

function priorUserText(message: AiV2Message) {
  const request = [...ai.messages.value]
    .reverse()
    .find((item) => item.role === "USER" && item.sequence < message.sequence);
  return String(request?.content.text ?? "");
}

function formatTime(value: string) {
  return new Date(value).toISOString().slice(11, 16);
}

function persistDraft(conversationId: string | null, value: string) {
  if (!conversationId) return;
  drafts.value = { ...drafts.value, [conversationId]: value };
}

function restoreDraft(conversationId: string | null) {
  draft.value = conversationId ? (drafts.value[conversationId] ?? "") : "";
}

function isNearBottom(el: HTMLElement) {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80;
}

function onScroll() {
  const el = scrollPanel.value;
  if (!el) return;
  stickyBottom.value = isNearBottom(el);
  showScrollButton.value = !stickyBottom.value && hasMessages.value;
}

function scrollToBottom(force = false) {
  const el = scrollPanel.value;
  if (!el) return;
  if (!force && !stickyBottom.value) return;
  // Instant jump avoids jitter during streaming updates.
  el.scrollTop = el.scrollHeight;
  stickyBottom.value = true;
  showScrollButton.value = false;
}

async function submit() {
  if (
    (!draft.value.trim() && !files.value.length) ||
    ai.isSending.value ||
    ai.runInProgress.value ||
    !canUseAi.value
  ) {
    return;
  }
  composerNotice.value = "";
  let conversationId = ai.activeConversationId.value;
  if (!conversationId) {
    await ai.createConversation();
    conversationId = ai.activeConversationId.value;
  }
  if (!conversationId) return;

  const text = draft.value.trim() || 'Analyze the attached files and summarize their contents.';
  draft.value = "";
  persistDraft(conversationId, "");
  stickyBottom.value = true;
  if (await ai.send(text, undefined, files.value)) {
    files.value = [];
  } else if (!draft.value && conversationId === ai.activeConversationId.value) {
    draft.value = text;
    persistDraft(conversationId, text);
  }
  await nextTick();
  scrollToBottom(true);
}

async function startSuggestion(action: SuggestionAction) {
  if (!canUseAi.value) return;
  if (!ai.activeConversationId.value || hasMessages.value) {
    await ai.createConversation(action.title);
  }
  draft.value = action.prompt;
  persistDraft(ai.activeConversationId.value, action.prompt);
  await nextTick();
  composerRef.value?.focus();
  composerRef.value?.resize();
}

function toggleHistory() {
  if (mobileHistoryOpen.value) mobileHistoryOpen.value = false;
  else sidebarCollapsed.value = !sidebarCollapsed.value;
}

async function createConversation() {
  if (ai.activeConversationId.value) {
    persistDraft(ai.activeConversationId.value, draft.value);
  }
  await ai.createConversation();
  restoreDraft(ai.activeConversationId.value);
  mobileHistoryOpen.value = false;
  contextOpen.value = false;
  contextModel.value = null;
  await nextTick();
  composerRef.value?.focus();
}

async function open(id: string) {
  if (ai.activeConversationId.value) {
    persistDraft(ai.activeConversationId.value, draft.value);
  }
  approvalUncertain.value = {};
  await ai.openConversation(id);
  if (ai.activeConversationId.value !== id) return;
  restoreDraft(id);
  mobileHistoryOpen.value = false;
  contextOpen.value = false;
  contextModel.value = null;
  await nextTick();
  stickyBottom.value = true;
  scrollToBottom(true);
}

async function renameConversation(id: string, title: string) {
  try {
    await ai.renameConversation(id, title);
  } catch (error) {
    ai.error.value =
      error instanceof Error ? error.message : "Could not rename conversation.";
  }
}

async function deleteConversation(id: string) {
  if (deletingConversationId.value) return;
  deletingConversationId.value = id;
  ai.error.value = "";
  try {
    await api.aiV2.deleteConversation(id);
    delete drafts.value[id];
    if (ai.activeConversationId.value === id) {
      ai.activeConversationId.value = null;
      ai.messages.value = [];
      ai.activeRun.value = null;
      draft.value = "";
      contextOpen.value = false;
      contextModel.value = null;
    }
    await ai.loadConversations();
  } catch (error) {
    ai.error.value =
      error instanceof Error
        ? error.message
        : "Could not delete this conversation.";
  } finally {
    deletingConversationId.value = null;
  }
}

async function downloadInvoice(orderId: string) {
  if (invoiceBusy.value) return;
  invoiceBusy.value = orderId;
  delete invoiceErrors.value[orderId];
  try {
    await api.orders.downloadInvoice(orderId);
  } catch (error) {
    invoiceErrors.value[orderId] =
      error instanceof Error ? error.message : "Invoice download failed.";
  } finally {
    invoiceBusy.value = null;
  }
}

async function decideProposal(
  approval: Proposal,
  decision: "approve" | "reject",
) {
  if (approvalBusy.value) return;
  approvalBusy.value = approval.id;
  approvalDecision.value = decision;
  delete approvalResults.value[approval.id];
  try {
    if (decision === "approve") {
      await api.aiV2.approveDraftOrder(
        approval.id,
        approval.version,
        approval.payloadHash,
      );
    } else {
      await api.aiV2.rejectDraftOrder(
        approval.id,
        approval.version,
        approval.payloadHash,
      );
    }
  } catch (error) {
    approvalResults.value[approval.id] =
      error instanceof Error
        ? error.message
        : "Could not confirm the result.";
  } finally {
    if (ai.activeConversationId.value) {
      try {
        await ai.openConversation(ai.activeConversationId.value);
        delete approvalUncertain.value[approval.id];
        const latest = ai.messages.value.find(
          (item) => item.content.approval?.id === approval.id,
        )?.content.approval;
        if (
          latest &&
          (latest.status !== "PENDING" ||
            (latest.expiresAt &&
              Date.parse(latest.expiresAt) <= Date.now()))
        ) {
          delete approvalResults.value[approval.id];
        }
        maybeOpenContextFromLatest(false);
      } catch {
        approvalUncertain.value[approval.id] = true;
        approvalResults.value[approval.id] ||=
          "Could not refresh the proposal. Reopen this chat to check its status.";
      }
    }
    approvalBusy.value = null;
    approvalDecision.value = null;
  }
}

function requestApproval(approval: Proposal, russian: boolean) {
  if (/^crm_(delete|remove)_/.test(approval.preview?.tool ?? "")) {
    criticalProposal.value = approval;
    criticalRussian.value = russian;
    return;
  }
  void decideProposal(approval, "approve");
}

async function confirmCriticalProposal() {
  const approval = criticalProposal.value;
  criticalProposal.value = null;
  if (approval) await decideProposal(approval, "approve");
}

async function reconcileProposal(approval: Proposal) {
  if (approvalBusy.value) return;
  approvalBusy.value = approval.id;
  approvalDecision.value = "check";
  try {
    await api.aiV2.approveDraftOrder(
      approval.id,
      approval.version - 1,
      approval.payloadHash,
    );
  } catch (error) {
    approvalResults.value[approval.id] =
      error instanceof Error
        ? error.message
        : "Could not check the result.";
  } finally {
    if (ai.activeConversationId.value) {
      try {
        await ai.openConversation(ai.activeConversationId.value);
        delete approvalUncertain.value[approval.id];
        const latest = ai.messages.value.find(
          (item) => item.content.approval?.id === approval.id,
        )?.content.approval;
        if (
          latest &&
          (latest.status !== "PENDING" ||
            (latest.expiresAt &&
              Date.parse(latest.expiresAt) <= Date.now()))
        ) {
          delete approvalResults.value[approval.id];
        }
      } catch {
        approvalUncertain.value[approval.id] = true;
      }
    }
    approvalBusy.value = null;
    approvalDecision.value = null;
  }
}

function reuseFailedQuestion() {
  const lastQuestion = ai.messages.value.findLast(
    (message) => message.role === "USER",
  );
  if (lastQuestion?.content.text) {
    draft.value = lastQuestion.content.text;
    persistDraft(ai.activeConversationId.value, draft.value);
    composerNotice.value = "Question restored to the message field. Review it before sending again.";
    nextTick(() => composerRef.value?.focus());
  }
}

function maybeOpenContextFromLatest(autoOpen = true) {
  const latest = [...ai.messages.value]
    .reverse()
    .find((message) => message.role === "ASSISTANT");
  if (!latest) return;
  const model = contextFromMessage(latest);
  if (!model) return;
  contextModel.value = model;
  if (autoOpen) contextOpen.value = true;
}

function messageHasContext(message: AiV2Message) {
  return Boolean(contextFromMessage(message));
}

function openContextForMessage(message: AiV2Message) {
  const model = contextFromMessage(message);
  if (!model) return;
  contextModel.value = model;
  contextOpen.value = true;
}

async function copyMessage(message: AiV2Message) {
  const text = message.content.text ?? "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copiedMessageId.value = message.id;
    window.setTimeout(() => {
      if (copiedMessageId.value === message.id) copiedMessageId.value = null;
    }, 1500);
  } catch {
    /* Clipboard may be unavailable. */
  }
}

watch(
  () => draft.value,
  (value) => persistDraft(ai.activeConversationId.value, value),
);

watch(
  () => [ai.messages.value.length, ai.previewText.value, ai.activeRun.value?.status, ai.activeRun.value?.task?.currentStage],
  async () => {
    await nextTick();
    scrollToBottom();
  },
);

watch(
  () => ai.activeRun.value?.status,
  (status, previous) => {
    if (
      previous &&
      status &&
      ["COMPLETED", "FAILED", "CANCELLED", "OUTCOME_UNKNOWN"].includes(status) &&
      !["COMPLETED", "FAILED", "CANCELLED", "OUTCOME_UNKNOWN"].includes(previous)
    ) {
      maybeOpenContextFromLatest();
    }
  },
);

onMounted(() => {
  proposalClock = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});

onNuxtReady(async () => {
  const pending = pendingQuestion.value;
  pendingQuestion.value = null;
  try {
    if (!canUseAi.value) return;
    const requested = aiRoute.query.chat;
    if (pending && pending.id === requested && pending.ownerId === auth.user?.id) {
      // This conversation was just created on Overview. Use the normal chat send flow.
      ai.activeConversationId.value = pending.id;
      draft.value = pending.text;
      await submit();
      return;
    }
    await ai.loadConversations();
    if (typeof requested === 'string' && /^[a-f0-9-]{36}$/i.test(requested)) await open(requested)
    else if (ai.conversations.value[0]) await open(ai.conversations.value[0].id);
  } catch (error) {
    ai.error.value = error instanceof Error ? error.message : 'Unable to load AI conversations.';
  } finally {
    initializingChat.value = false;
  }
});

onUnmounted(() => {
  if (proposalClock) clearInterval(proposalClock);
});
</script>

<template>
  <div class="ai-workspace-page">
    <header class="ai-page-header">
      <h1 class="page-title">Kaufbund AI</h1>
      <div class="ai-page-actions">
        <NuxtLink class="btn btn-outline-secondary" to="/ai/workspace">Memory &amp; reports</NuxtLink>
        <button
          type="button"
          class="ai-mobile-history-btn"
          aria-label="Open conversation history"
          @click="mobileHistoryOpen = true"
        >
          <i class="bi bi-clock-history" aria-hidden="true" />
          History
        </button>
      </div>
    </header>

    <div
      class="ai-workspace-shell"
      :class="{
        'sidebar-collapsed': sidebarCollapsed,
        'has-context': contextOpen && contextModel,
      }"
    >
      <Transition name="nav-scrim">
        <div
          v-if="mobileHistoryOpen"
          class="ai-mobile-backdrop"
          @click="mobileHistoryOpen = false"
        />
      </Transition>
  
      <AiAssistantSidebar
        :conversations="ai.conversations.value"
        :loading="initializingChat && !ai.conversations.value.length"
        :active-id="ai.activeConversationId.value"
        :can-use-ai="canUseAi"
        :collapsed="sidebarCollapsed && !mobileHistoryOpen"
        :deleting-id="deletingConversationId"
        :search-query="searchQuery"
        :class="{ 'is-mobile-open': mobileHistoryOpen }"
        @create="createConversation"
        @open="open"
        @delete="deleteConversation"
        @rename="renameConversation"
        @toggle="toggleHistory"
        @update:search-query="searchQuery = $event"
      />

      <section class="ai-chat-surface" aria-label="AI chat">
        <header v-if="!showWelcome && !loadingThread" class="ai-chat-header">
          <div class="ai-chat-heading">
            <span class="ai-assistant-mark" aria-hidden="true">
              <i class="bi bi-stars" />
            </span>
            <strong :title="ai.activeConversation.value?.title || 'Kaufbund AI'">
              {{ ai.activeConversation.value?.title || 'Kaufbund AI' }}
            </strong>
          </div>
          <small v-if="ai.activeRun.value?.meter?.cost != null" class="ai-meter">{{ ai.activeRun.value.meter.calls }} calls · USD {{ ai.activeRun.value.meter.cost }}</small>
          <div
            v-if="ai.activeRun.value"
            class="ai-run-pill"
            :class="`run-${ai.activeRun.value.status.toLowerCase()}`"
          >
            <span v-if="activeRunLive" class="run-pulse" aria-hidden="true" />
            {{
              activeRunLive
                ? "Working"
                : ai.activeRun.value.status.replaceAll("_", " ").toLowerCase()
            }}
          </div>
        </header>

        <div
          ref="scrollPanel"
          class="ai-message-scroll"
          aria-live="polite"
          aria-relevant="additions text"
          @scroll="onScroll"
        >
          <div
            class="ai-message-inner"
            :class="{ 'has-welcome': showWelcome }"
          >
            <AiAssistantWelcome
              v-if="showWelcome"
              :disabled="!canUseAi || initializingChat || ai.isLoading.value"
              @select="startSuggestion"
            />

            <AdminContentSkeleton v-else-if="loadingThread" label="Loading conversation" variant="conversation" />

            <template v-else>
              <!-- Mount loaded history at rest. Only newly inserted rows enter. -->
              <TransitionGroup name="ai-message">
                <article
                  v-for="message in ai.messages.value"
                  :key="message.role === 'USER' && message.clientMessageId ? message.clientMessageId : message.id"
                  class="message-row"
                  :class="[`message-${message.role.toLowerCase()}`, { 'is-streamed': ai.wasPreviewed(message) }]"
                >
                  <span
                    v-if="message.role === 'ASSISTANT'"
                    class="message-avatar"
                  >
                    <i class="bi bi-stars" aria-hidden="true" />
                  </span>
                  <div
                    class="message-body"
                    :class="{
                      'message-analysis': Boolean(
                        message.content.analysis?.commercialProposal ||
                          (message.content.analysis &&
                            typeof message.content.analysis.summary === 'string' &&
                            message.content.analysis.period),
                      ),
                    }"
                  >
                    <div class="message-meta">
                      <strong>
                        {{
                          message.role === "USER" ? "You" : "Kaufbund AI"
                        }}
                      </strong>
                      <time>{{ formatTime(message.createdAt) }}</time>
                    </div>

                    <AiFileCards :files="message.content.files ?? (message.content.file ? [message.content.file] : [])" />
                    <AiAssistantMessageBody
                      :message="message"
                      :russian="false"
                      :approval-busy="approvalBusy"
                      :approval-results="approvalResults"
                      :invoice-busy="invoiceBusy"
                      :invoice-errors="invoiceErrors"
                      :approval-uncertain="approvalUncertain"
                      :approval-decision="approvalDecision"
                      :now="now"
                      :prior-user-text="priorUserText(message)"
                      @request-approval="requestApproval"
                      @reject-approval="decideProposal($event, 'reject')"
                      @reconcile-approval="reconcileProposal"
                      @download-invoice="downloadInvoice"
                    />

                    <button v-if="message.content.approval?.canUndo" type="button" class="btn btn-sm btn-outline-secondary" :disabled="!!approvalBusy || ai.runInProgress.value" @click="undoBatch(message.content.approval)">Undo changes</button>
                    <small v-else-if="message.content.approval?.reverted">Changes undone</small>
                    <WorkspaceProposal v-if="message.role==='ASSISTANT' && message.content.workspaceAction" :action="message.content.workspaceAction" />
            <ResultSheet v-if="message.role==='ASSISTANT' && message.content.items?.length" :rows="message.content.items" />
                    <div
                      v-if="message.role === 'ASSISTANT'"
                      class="ai-message-actions"
                    >
                      <button
                        v-if="message.content.text"
                        type="button"
                        class="ai-message-action"
                        @click="copyMessage(message)"
                      >
                        <i class="bi bi-clipboard" aria-hidden="true" />
                        {{
                          copiedMessageId === message.id ? "Copied" : "Copy"
                        }}
                      </button>
                      <button
                        v-if="messageHasContext(message)"
                        type="button"
                        class="ai-message-action"
                        @click="openContextForMessage(message)"
                      >
                        <i class="bi bi-layout-sidebar-reverse" aria-hidden="true" />
                        Open details
                      </button>
                    </div>
                  </div>
                </article>
              </TransitionGroup>

              <AiRunProgress
                v-if="ai.runInProgress.value && !ai.isLoading.value"
                :key="ai.activeRun.value?.id"
                :stage="ai.activeRun.value?.task?.currentStage"
                :preview="ai.previewText.value"
                :finishing="ai.finishingAnswer.value"
                :stopping="ai.isCancelling.value"
              />
              <p
                v-if="ai.activeRun.value?.status === 'CANCELLED'"
                class="run-error"
                role="status"
              >
                {{
                  "Task stopped. Review any completed actions above."
                }}
              </p>

              <AssistantRecovery
                v-if="ai.activeRun.value && ['FAILED','OUTCOME_UNKNOWN'].includes(ai.activeRun.value.status)"
                :key="ai.activeRun.value.id"
                :run="ai.activeRun.value"
                @restore="reuseFailedQuestion"
              />
            </template>
          </div>

          <Transition name="ai-scroll-fade">
            <button
              v-if="showScrollButton"
              type="button"
              class="ai-scroll-bottom"
              @click="scrollToBottom(true)"
            >
              <i class="bi bi-arrow-down" aria-hidden="true" />
              Scroll to bottom
            </button>
          </Transition>
        </div>

        <div v-if="ai.error.value" class="inline-error" role="alert">
          <i class="bi bi-exclamation-triangle" /> {{ ai.error.value }}
        </div>

        <AiAssistantComposer
          ref="composerRef"
          v-model:files="files"
          v-model="draft"
          :disabled="!canUseAi || initializingChat || ai.isLoading.value"
          :sending="ai.isSending.value"
          :run-in-progress="ai.runInProgress.value"
          :cancelling="ai.isCancelling.value"
          :notice="composerNotice"
          :crm-connected="crmConnected"
          @submit="submit"
          @stop="ai.cancelActiveRun()"
        />
      </section>

      <AiAssistantContextPanel
        :open="contextOpen"
        :model="contextModel"
        @close="contextOpen = false"
      />
    </div>

    <AdminModal
      v-model="criticalOpen"
      :title="
        criticalProposal
          ? proposalButtonLabel(criticalProposal, criticalRussian)
          : ''
      "
      :description="
        'This action cannot be undone. Review the affected items before deleting.'
      "
    >
      <AiApprovalPreview
        v-if="criticalProposal?.preview"
        :preview="criticalProposal.preview"
        :russian="criticalRussian"
        :pending="true"
      />
      <template #footer>
        <button
          type="button"
          class="btn btn-outline-secondary"
          @click="criticalOpen = false"
        >
          {{ "Go back" }}
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="!criticalProposal"
          @click="confirmCriticalProposal"
        >
          {{
            criticalProposal
              ? proposalButtonLabel(criticalProposal, criticalRussian)
              : ""
          }}
        </button>
      </template>
    </AdminModal>
  </div>
</template>
