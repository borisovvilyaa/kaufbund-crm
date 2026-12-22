<script setup lang="ts">
import { NuxtLink } from '#components'

const props = withDefaults(defineProps<{
  to?: string
  variant?: 'primary' | 'secondary' | 'danger'
  type?: 'button' | 'submit' | 'reset'
  loading?: boolean
  disabled?: boolean
  loadingLabel?: string
  icon?: string
}>(), { variant: 'secondary', type: 'button', loading: false, disabled: false })

function guardNavigation(event: Event) {
  if (props.loading || props.disabled) event.preventDefault()
}
</script>

<template>
  <component :is="to && !disabled && !loading ? NuxtLink : 'button'" :to="to && !disabled && !loading ? to : undefined" :type="to ? 'button' : type"
    class="kaufbund-action" :class="`kaufbund-action--${variant}`"
    :disabled="disabled || loading || undefined" :aria-disabled="to && (disabled || loading) ? true : undefined"
    :aria-busy="loading || undefined" @click="guardNavigation">
    <span v-if="loading" class="spinner-border spinner-border-sm" aria-hidden="true" />
    <i v-else-if="icon" :class="['bi', icon]" aria-hidden="true" />
    <span class="kaufbund-action__label"><span :style="{ visibility: loading && loadingLabel ? 'hidden' : undefined }" :aria-hidden="loading && loadingLabel ? true : undefined"><slot /></span><span v-if="loading && loadingLabel">{{ loadingLabel }}</span></span>
  </component>
</template>

<style scoped>
.kaufbund-action{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 16px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--primary);font:inherit;font-size:14px;font-weight:500;line-height:1.4;text-decoration:none;text-align:center;transition:background-color var(--dur-fast),border-color var(--dur-fast),transform var(--dur-press) var(--ease-premium);cursor:pointer}
.kaufbund-action__label{display:grid}.kaufbund-action__label>span{grid-area:1/1}
.kaufbund-action:hover{background:var(--surface-hover)}
.kaufbund-action--primary{background:var(--primary);border-color:var(--primary);color:var(--surface)}
.kaufbund-action--primary:hover{background:color-mix(in srgb,var(--primary) 88%,var(--surface));border-color:transparent;color:var(--surface)}
.kaufbund-action--danger{border-color:var(--text-secondary);color:var(--primary)}
.kaufbund-action--danger:hover{background:#fff3f3;border-color:var(--error);color:var(--error)}
.kaufbund-action:disabled,.kaufbund-action[aria-disabled=true]{opacity:.55;cursor:not-allowed;pointer-events:none}
.kaufbund-action:focus-visible{outline:2px solid var(--electric-blue);outline-offset:3px}
.kaufbund-action .spinner-border{flex-shrink:0;width:16px;height:16px}
@media(prefers-reduced-motion:no-preference){.kaufbund-action:active:not(:disabled,[aria-disabled=true]){transform:translateY(1px)}}
@media(prefers-reduced-motion:reduce){.kaufbund-action{transition:none}}
</style>
