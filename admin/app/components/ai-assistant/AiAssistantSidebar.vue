<script setup lang="ts">
import type { AiV2ConversationSummary } from "~/utils/api/types";
import {
  displayConversationTitle,
  groupConversations,
  relativeConversationTime,
} from "~/utils/ai-assistant/conversations";

const props = defineProps<{
  conversations: AiV2ConversationSummary[];
  activeId: string | null;
  canUseAi: boolean;
  loading?: boolean;
  collapsed?: boolean;
  deletingId?: string | null;
  searchQuery?: string;
}>();

const emit = defineEmits<{
  create: [];
  open: [id: string];
  delete: [id: string];
  rename: [id: string, title: string];
  search: [query: string];
  toggle: [];
  "update:searchQuery": [value: string];
}>();

const menuId = ref<string | null>(null);
const renameId = ref<string | null>(null);
const renameDraft = ref("");
const deleteConfirmId = ref<string | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  clock = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => {
  if (clock) clearInterval(clock);
});

const filtered = computed(() => {
  const query = (props.searchQuery ?? "").trim().toLowerCase();
  if (!query) return props.conversations;
  return props.conversations.filter((item) =>
    displayConversationTitle(item.title).toLowerCase().includes(query),
  );
});

const groups = computed(() =>
  groupConversations(filtered.value, new Date(now.value)),
);

function openMenu(id: string) {
  menuId.value = menuId.value === id ? null : id;
  deleteConfirmId.value = null;
}

function startRename(conversation: AiV2ConversationSummary) {
  renameId.value = conversation.id;
  renameDraft.value = displayConversationTitle(conversation.title);
  menuId.value = null;
}

function commitRename() {
  if (!renameId.value) return;
  const title = renameDraft.value.trim();
  if (title) emit("rename", renameId.value, title);
  renameId.value = null;
}

function requestDelete(id: string) {
  deleteConfirmId.value = id;
  menuId.value = null;
}

function focusSearch() {
  searchInput.value?.focus();
}

defineExpose({ focusSearch });

onMounted(() => {
  function onKey(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".ai-workspace-page")) {
        event.preventDefault();
        focusSearch();
      }
    }
    if (event.key === "Escape") {
      menuId.value = null;
      deleteConfirmId.value = null;
      renameId.value = null;
    }
  }
  window.addEventListener("keydown", onKey);
  onUnmounted(() => window.removeEventListener("keydown", onKey));
});
</script>

<template>
  <aside
    class="ai-sidebar"
    :class="{ collapsed }"
    :aria-label="collapsed ? 'Conversation history collapsed' : 'Conversation history'"
  >
    <div class="ai-sidebar-top">
      <button
        type="button"
        class="ai-new-conversation"
        aria-label="New conversation"
        :disabled="!canUseAi || loading"
        @click="emit('create')"
      >
        <i class="bi bi-plus-lg" aria-hidden="true" />
        <span>New conversation</span>
      </button>
      <button
        type="button"
        class="ai-sidebar-collapse"
        :aria-label="collapsed ? 'Expand conversation history' : 'Collapse conversation history'"
        :aria-pressed="collapsed"
        @click="emit('toggle')"
      >
        <i class="bi" :class="collapsed ? 'bi-layout-sidebar-inset' : 'bi-layout-sidebar'" aria-hidden="true" />
      </button>
    </div>

    <div v-if="!canUseAi && !loading" class="ai-access-note">
      <i class="bi bi-shield-lock" aria-hidden="true" />
      <strong>AI access required</strong>
      <p>Your administrator must grant the <code>ai.use</code> permission.</p>
    </div>

    <template v-else>
      <label class="ai-sidebar-search">
        <i class="bi bi-search" aria-hidden="true" />
        <input
          ref="searchInput"
          :value="searchQuery"
          type="search"
          placeholder="Search conversations"
          aria-label="Search conversations"
          @input="emit('update:searchQuery', ($event.target as HTMLInputElement).value)"
        />
        <kbd>⌘K</kbd>
      </label>

      <div class="ai-conversation-scroll" aria-label="Your conversations">
        <AdminContentSkeleton v-if="loading" variant="history" label="Loading conversations" />
        <p v-else-if="!conversations.length" class="ai-empty-history">
          Your conversations will appear here.
        </p>
        <p v-else-if="!groups.length" class="ai-empty-history">
          No conversations match your search.
        </p>
        <section
          v-for="group in groups"
          :key="group.id"
          class="ai-conversation-group"
        >
          <h3>{{ group.label }}</h3>
          <div
            v-for="conversation in group.items"
            :key="conversation.id"
            class="ai-conversation-row"
            :class="{ active: activeId === conversation.id }"
          >
            <button
              v-if="renameId !== conversation.id"
              type="button"
              class="ai-conversation-item"
              :aria-current="activeId === conversation.id ? 'page' : undefined"
              @click="emit('open', conversation.id)"
            >
              <i class="bi bi-chat-left-text" aria-hidden="true" />
              <span class="ai-conversation-copy">
                <strong>{{ displayConversationTitle(conversation.title) }}</strong>
                <small>{{ relativeConversationTime(conversation.lastMessageAt || conversation.updatedAt, new Date(now)) }}</small>
              </span>
            </button>
            <form
              v-else
              class="ai-rename-form"
              @submit.prevent="commitRename"
            >
              <input
                v-model="renameDraft"
                maxlength="160"
                aria-label="Rename conversation"
                @keydown.esc.prevent="renameId = null"
              />
              <button type="submit" aria-label="Save title">
                <i class="bi bi-check-lg" aria-hidden="true" />
              </button>
            </form>

            <div class="ai-conversation-actions">
              <button
                type="button"
                class="ai-conversation-menu-btn"
                :aria-label="`Actions for ${displayConversationTitle(conversation.title)}`"
                :aria-expanded="menuId === conversation.id"
                @click.stop="openMenu(conversation.id)"
              >
                <i class="bi bi-three-dots" aria-hidden="true" />
              </button>
              <div
                v-if="menuId === conversation.id"
                class="ai-conversation-menu"
                role="menu"
              >
                <button type="button" role="menuitem" @click="startRename(conversation)">
                  Rename
                </button>
                <button type="button" role="menuitem" class="danger" @click="requestDelete(conversation.id)">
                  Delete
                </button>
              </div>
            </div>

            <div
              v-if="deleteConfirmId === conversation.id"
              class="ai-delete-confirm"
            >
              <span>Delete this conversation?</span>
              <button
                type="button"
                class="confirm"
                :disabled="deletingId === conversation.id"
                @click="emit('delete', conversation.id); deleteConfirmId = null"
              >
                {{ deletingId === conversation.id ? "Deleting…" : "Delete" }}
              </button>
              <button type="button" :disabled="Boolean(deletingId)" @click="deleteConfirmId = null">
                Cancel
              </button>
            </div>
          </div>
        </section>
      </div>

      <div class="ai-sidebar-footer">
        <span class="ai-status-dot" aria-hidden="true" />
        Private to you
      </div>
    </template>
  </aside>
</template>
