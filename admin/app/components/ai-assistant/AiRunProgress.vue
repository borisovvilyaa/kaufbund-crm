<script setup lang="ts">
import { stageLabel } from '~/utils/ai-assistant/conversations'

defineProps<{
  stage?: string | null
  preview: string
  finishing: boolean
  stopping: boolean
  compact?: boolean
}>()
</script>

<template>
  <div class="ai-progress" :class="{ 'ai-progress-compact': compact }">
    <span v-if="!compact" class="message-avatar" aria-hidden="true"><i class="bi bi-stars" /></span>
    <div class="ai-progress-body">
      <strong>Kaufbund AI</strong>
      <div class="ai-progress-content">
        <Transition name="ai-answer">
          <div v-if="stopping" key="stopping" role="status">Stopping…</div>
          <p v-else-if="preview" key="preview" aria-live="off">{{ preview }}</p>
          <div v-else key="thinking" class="ai-thinking" :class="{ finishing }" role="status" aria-atomic="true">
            <span class="ai-dots" aria-hidden="true"><i /><i /><i /></span>
            <span class="visually-hidden">{{ stageLabel(stage) }}</span>
          </div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ai-progress { display:flex; gap:11px; align-items:flex-start; min-width:0; }
.ai-progress-body { flex:1; min-width:0; }
.ai-progress-body strong { display:block; font-size:12px; font-weight:650; margin-bottom:8px; }
.ai-progress-compact strong { font-size:14px; }
.ai-progress-body p { white-space:pre-wrap; overflow-wrap:anywhere; margin:0; }
.ai-progress-body [role=status] { color:var(--text-secondary); font-size:12px; min-height:22px; }
.ai-progress-content { display:grid; grid-template-columns:minmax(0,1fr); }
.ai-progress-content > * { grid-area:1 / 1; align-self:start; }
.ai-thinking { display:flex; align-items:center; }
.ai-dots { display:flex; gap:5px; flex:none; }
.ai-dots i { width:9px; height:9px; border-radius:50%; background:currentColor; }

/* Film keys in milliseconds: peaks 220/320/420, settle 530/630/730,
   shared fade 730–890. The remaining 110 ms separates consecutive waves. */
@media (prefers-reduced-motion:no-preference) {
  .ai-thinking.finishing { opacity:0; transition:opacity 110ms ease-in; }
  .ai-answer-leave-active { transition:opacity 110ms ease-in; }
  .ai-answer-leave-to { opacity:0; }
  .ai-answer-enter-active { transition:opacity 160ms ease-out 80ms, transform 240ms var(--ease-premium) 80ms; }
  .ai-answer-enter-from { opacity:0; transform:translateY(5px); }
  .ai-progress { animation: progress-in 180ms var(--ease-premium) 100ms backwards; }
  .ai-dots { animation: wave-fade 1s cubic-bezier(.63,0,.37,1) infinite; }
  .ai-dots i { animation: dot-one 1s cubic-bezier(.63,0,.37,1) infinite; }
  .ai-dots i:nth-child(2) { animation-name:dot-two; }
  .ai-dots i:nth-child(3) { animation-name:dot-three; }
}
@keyframes progress-in { from { opacity:0; transform:translateY(4px); } }
@keyframes wave-fade { 0%,73% { opacity:1 } 89%,100% { opacity:0 } }
@keyframes dot-one {
  0% { transform:scale(.1) } 22% { transform:scale(1.08) } 53%,100% { transform:scale(.65) }
}
@keyframes dot-two {
  0% { transform:scale(.1) } 32% { transform:scale(1.08) } 63%,100% { transform:scale(.65) }
}
@keyframes dot-three {
  0% { transform:scale(.1) } 42% { transform:scale(1.08) } 73%,100% { transform:scale(.65) }
}
</style>
