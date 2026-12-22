<script setup lang="ts">
import { digestLabels, type WorkspaceAction } from '~/composables/useAiWorkspace'
const props = defineProps<{ action: WorkspaceAction }>()
const auth = useAuthStore()
const review = useState<WorkspaceAction | null>('workspace-review:' + auth.user?.id, () => null)
function inspect() {
  review.value = props.action
  return navigateTo('/ai/workspace')
}
</script>
<template>
  <div v-if="auth.user?.permissions.includes('ai.use')" class="proposal">
    <strong>{{ action.action === 'memory' ? 'Suggested note' : 'Suggested schedule' }}</strong>
    <p v-if="action.action === 'memory'">{{ action.body }}</p>
    <p v-else>
      {{ digestLabels[action.report] }} ·
      {{
        action.weekday === null
          ? 'Daily'
          : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][action.weekday]
      }}
      · {{ String(action.hour).padStart(2, '0') }}:{{String(action.minute).padStart(2,'0')}} UTC · Minimum {{action.threshold}}
    </p>
    <button class="btn btn-sm btn-outline-secondary" type="button" @click="inspect">Review draft</button>
  </div>
</template>
<style scoped>
.proposal {
  margin: 12px 0;
  background: var(--surface-soft);
  border-radius: 12px;
  padding: 14px;
  overflow-wrap: anywhere;
}
</style>
