<script setup lang="ts">
import { formatDateOnly } from '~/utils/format'
import { statusLabel } from '~/utils/format'
import { formatDateTime } from '~/utils/format'

import DataTable from '~/components/ui/table/DataTable.vue'
import type { DataTableColumn } from '~/types/data-table'
type AdminTableRow = Record<string, unknown> & { id: string }
function adminRows(rows: Array<Record<string, unknown>>): AdminTableRow[] {
  return rows.map((row, index) => ({ ...row, id: String(row.id ?? row.name ?? row.suite ?? index) }))
}

import type { AiRuntimeSettingsView } from '~/composables/useApi'

definePageMeta({ title: 'AI Administration' })

const api = useApi()
const auth = useAuthStore()
const overview = ref<Record<string, unknown> | null>(null)
const tools = ref<Array<Record<string, unknown>>>([])
const tasks = ref<Array<Record<string, unknown>>>([])
const runs = ref<Array<Record<string, unknown>>>([])
const evaluations = ref<{ cases: Array<Record<string, unknown>>; runs: Array<Record<string, unknown>> } | null>(null)
const providers = ref<Record<string, unknown> | null>(null)
const instructions = ref<Array<Record<string, unknown>>>([])
const policies = ref<Array<Record<string, unknown>>>([])
const approvals = ref<{ gateBEnabled: boolean; items: Array<Record<string, unknown>> } | null>(null)
const executionMetrics = ref<Awaited<ReturnType<typeof api.aiV2.adminExecutionMetrics>>>([])
const finance = ref<Record<string, unknown> | null>(null)
const settledReservations = ref<Array<Record<string, unknown>>>([])
const reservations = ref<Array<Record<string, unknown>>>([])
const retentionEvents = ref<Array<Record<string, unknown>>>([])
const retentionPreview = ref<Record<string, unknown> | null>(null)
const currentFinanceMode = computed(() => (finance.value?.policy as Record<string, unknown> | null)?.financialMode === 'PROVIDER_ONLY' ? 'PROVIDER_ONLY' : 'MANAGED')
const financeModeDraft = ref<'MANAGED' | 'PROVIDER_ONLY'>('MANAGED')
watch(currentFinanceMode, mode => { financeModeDraft.value = mode }, { immediate: true })
const financeDraft = reactive({ enabled: false, globalTotalLimitUsd: 5, priorSpentUsd: '' as number | '', globalDailyLimitUsd: 5, globalMonthlyLimitUsd: 5, perRunLimitUsd: 2, perUserDailyLimitUsd: '' as number | '', maxInputTokens: 12000, maxOutputTokens: 900, maxToolCalls: 5, parallelReads: 2 })
const savedFinanceDraft = ref('')
const financeDirty = computed(() => Boolean(savedFinanceDraft.value) && JSON.stringify(financeDraft) !== savedFinanceDraft.value)
const savingDefaultModel = ref(false)
const modelSaveNotice = ref('')
const defaultModel = computed(() => String((finance.value?.policy as Record<string, unknown> | null)?.selectedModel ?? ''))
const modelDraft = reactive({ modelAlias: '', inputCostPerMillionUsd: 0, outputCostPerMillionUsd: 0, enabled: false, pricingConfirmed: false })
const retentionHoldDraft = reactive({ conversationId: '', reasonCode: 'LEGAL_HOLD', expiresAt: '' })
const instructionDraft = ref('')
const policyDraft = ref('')
const savingConfig = ref(false)
const selectedTrace = ref<Awaited<ReturnType<typeof api.aiV2.adminTrace>> | null>(null)
const traceMetrics = computed(() => {
  const data = selectedTrace.value?.diagnostics
  if (!data) return []
  const number = (value: number | null) => value === null ? '—' : value.toLocaleString('en-US')
  return [
    { label: 'Input tokens', value: number(data.inputTokens) },
    { label: 'Cache reads', value: number(data.cachedInputTokens) },
    { label: 'Cache writes', value: number(data.cacheWriteTokens) },
    { label: 'Output tokens', value: number(data.outputTokens) },
    { label: 'Reasoning tokens', value: number(data.reasoningTokens) },
    { label: 'Compaction items returned', value: number(data.returnedCompactionItems) },
    { label: 'Metered model calls', value: number(data.meteredModelCalls) },
    { label: 'Execution duration', value: data.durationMs === null ? '—' : `${(data.durationMs / 1000).toFixed(2)} s` },
    { label: 'Calculated application cost', value: data.calculatedCostUsd === null ? '—' : `$${data.calculatedCostUsd.toFixed(6)}` },
  ]
})
const runtime = ref<AiRuntimeSettingsView>()
const runtimeFields = {
  maxSubagents: 'Subagents per run',
  subagentParallelism: 'Concurrent subagents',
  maxSdkTurns: 'SDK turns per run',
  maxModelCalls: 'Metered model calls per run',
  providerTimeoutMs: 'Provider request timeout (ms)',
  delegationDepth: 'Delegation depth',
  runTimeoutMs: 'Run timeout (ms)',
  subagentTimeoutMs: 'Subagent timeout (ms)',
  historyMessages: 'Recent messages',
  memoryResultSets: 'Remembered result sets',
  memoryItems: 'Items per remembered set',
  maxDataPageSize: 'Rows per data page',
} as const
const delegationTools = computed(() => tools.value.filter((tool) => tool.risk === 'READ' || tool.name === 'working_objects'))
const reasoningEfforts = ['default', 'minimal', 'low', 'medium', 'high']
const loading = ref(false)
const error = ref('')
const canAudit = computed(() => (auth.user?.permissions.includes('ai.manage') ?? false) && ['OWNER', 'CTO'].includes(auth.user?.role ?? ''))
const canManage = canAudit
const providerSwitchOpen = computed(() => Boolean((overview.value?.provider as Record<string, unknown> | undefined)?.externalEnabled))
const usageData = computed(() => (finance.value?.usage ?? {}) as {
  total?: { spentUsd?: number; reservedUsd?: number; priorSpentUsd?: number | null; remainingUsd?: number | null }
  daily?: { spentUsd?: number; reservedUsd?: number }
  monthly?: { spentUsd?: number; reservedUsd?: number }
  unknownReservations?: Array<Record<string, unknown>>
})
const providerModels = computed(() => Array.isArray(finance.value?.models) ? finance.value.models as Array<Record<string, unknown>> : [])
const sections = computed(() => [
  { title: 'Activity', links: [
    ['Overview', 'grid'], ['Tasks & runs', 'activity'], ['Approvals', 'check2-square'], ['Evaluations', 'clipboard-check'],
  ] },
  ...(canManage.value ? [
    { title: 'Configuration', links: [
      ['Finance & access', 'wallet2'], ['Providers', 'cloud'], ['Execution', 'sliders'], ['Tools', 'tools'],
    ] },
    { title: 'Governance', links: [
      ['Instructions', 'file-text'], ['Policies', 'shield-check'], ['Retention', 'clock-history'],
    ] },
  ] as const : []),
] as const)
const metrics = [
  ['runs', 'Company runs', 'activity'], ['tasks', 'Company tasks', 'list-task'],
  ['enabledTools', 'Read tools', 'tools'], ['evaluationRuns', 'Evaluations', 'clipboard-check'],
] as const
const taskCounts = computed(() => Object.entries((overview.value?.taskStatuses ?? {}) as Record<string, number>)
  .sort((a, b) => b[1] - a[1]))
const taskTotal = computed(() => taskCounts.value.reduce((sum, [, count]) => sum + count, 0))

const activeTab = ref('Overview')

async function load() {
  if (!canAudit.value) return
  loading.value = true
  error.value = ''
  try {
    const [overviewResult, taskResult, runResult, evaluationResult, approvalResult] = await Promise.all([
      api.aiV2.adminOverview(),
      api.aiV2.adminTasks(),
      api.aiV2.adminRuns(),
      api.aiV2.adminEvaluations(),
      api.aiV2.adminApprovals(),
    ])
    overview.value = overviewResult
    tasks.value = taskResult.items
    runs.value = runResult.items
    evaluations.value = evaluationResult
    approvals.value = approvalResult
    if (canManage.value) {
      const [toolResult, providerResult, instructionResult, policyResult, financeResult, reservationResult, retentionResult, runtimeResult, metricsResult] = await Promise.all([
        api.aiV2.adminTools(),
        api.aiV2.adminProviders(),
        api.aiV2.adminInstructions(),
        api.aiV2.adminPolicies(),
        api.aiV2.adminFinance(),
        api.aiV2.adminFinanceReservations(),
        api.aiV2.adminRetentionEvents(),
        api.aiV2.adminRuntimeSettings(),
        api.aiV2.adminExecutionMetrics(),
      ])
      tools.value = toolResult.items
      providers.value = providerResult
      instructions.value = instructionResult
      policies.value = policyResult
      executionMetrics.value = metricsResult
      finance.value = financeResult
      reservations.value = reservationResult
      retentionEvents.value = retentionResult
      runtime.value = runtimeResult
      const policy = financeResult.policy as Record<string, unknown> | null
      if (policy) Object.assign(financeDraft, {
        enabled: Boolean(policy.enabled),
        globalTotalLimitUsd: Number(policy.globalTotalLimitUsd ?? 5),
        priorSpentUsd: policy.priorSpentUsd == null ? '' : Number(policy.priorSpentUsd),
        globalDailyLimitUsd: Number(policy.globalDailyLimitUsd ?? 5), globalMonthlyLimitUsd: Number(policy.globalMonthlyLimitUsd ?? 5),
        perRunLimitUsd: Number(policy.perRunLimitUsd ?? 2), perUserDailyLimitUsd: policy.perUserDailyLimitUsd == null ? '' : Number(policy.perUserDailyLimitUsd),
        maxInputTokens: Number(policy.maxInputTokens ?? 12000), maxOutputTokens: Number(policy.maxOutputTokens ?? 900), maxToolCalls: Number(policy.maxToolCalls ?? 5), parallelReads: Number(policy.parallelReads ?? 2),
      })
      savedFinanceDraft.value = JSON.stringify(financeDraft)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to load AI administration data.'
  } finally {
    loading.value = false
  }
}

async function saveProfileModel(field: 'fastModel' | 'standardModel' | 'advancedModel' | 'delegatedModel', event: Event) {
  const select = event.target as HTMLSelectElement
  const current = runtime.value
  if (!canManage.value || !current || savingConfig.value || current.settings[field] === select.value) return
  const previous = current.settings[field]
  savingConfig.value = true
  error.value = ''
  try {
    const saved = await api.aiV2.adminUpdateRuntimeSettings(current.version, { [field]: select.value })
    runtime.value = { ...saved, settings: { ...current.settings, [field]: saved.settings[field] } }
  } catch (err) {
    select.value = previous
    error.value = err instanceof Error ? err.message : 'Unable to save the profile model.'
  } finally { savingConfig.value = false }
}

async function saveRuntimeSettings() {
  if (!canManage.value || !runtime.value || savingConfig.value) return
  savingConfig.value = true
  error.value = ''
  try {
    runtime.value = await api.aiV2.adminUpdateRuntimeSettings(runtime.value.version, runtime.value.settings)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save execution settings.'
  } finally { savingConfig.value = false }
}

async function saveFinanceMode() {
  if (!canManage.value || !finance.value?.policy || savingConfig.value) return
  savingConfig.value = true
  error.value = ''
  try {
    await api.aiV2.adminUpdateFinanceMode(financeModeDraft.value)
    finance.value = await api.aiV2.adminFinance()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save financial control mode.'
  } finally { savingConfig.value = false }
}

async function saveDefaultModel(event: Event) {
  const select = event.target as HTMLSelectElement
  const selectedModel = select.value
  if (savingDefaultModel.value || savingConfig.value || selectedModel === defaultModel.value) return
  savingDefaultModel.value = true
  modelSaveNotice.value = 'Saving model…'
  error.value = ''
  try {
    const saved = await api.aiV2.adminUpdateDefaultModel(selectedModel || null)
    if (finance.value) finance.value = {
      ...finance.value, policy: { ...(finance.value.policy as Record<string, unknown>), selectedModel: saved.selectedModel },
    }
    modelSaveNotice.value = 'Model saved'
  } catch (err) {
    select.value = defaultModel.value
    modelSaveNotice.value = ''
    error.value = err instanceof Error ? err.message : 'Unable to save the model.'
  } finally { savingDefaultModel.value = false }
}

async function saveFinancePolicy() {
  if (!canManage.value || savingConfig.value || savingDefaultModel.value || !financeDirty.value) return
  savingConfig.value = true
  try {
    await api.aiV2.adminUpdateFinancePolicy({ ...financeDraft, priorSpentUsd: financeDraft.priorSpentUsd === '' ? null : financeDraft.priorSpentUsd, perUserDailyLimitUsd: financeDraft.perUserDailyLimitUsd === '' ? null : financeDraft.perUserDailyLimitUsd })
    finance.value = await api.aiV2.adminFinance()
    savedFinanceDraft.value = JSON.stringify(financeDraft)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save AI financial controls.'
  } finally { savingConfig.value = false }
}

async function saveProviderModel() {
  if (!canManage.value || savingConfig.value || !modelDraft.pricingConfirmed) return
  savingConfig.value = true
  try {
    await api.aiV2.adminUpsertFinanceModel({ ...modelDraft })
    modelDraft.pricingConfirmed = false
    finance.value = await api.aiV2.adminFinance()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save the provider model.'
  } finally { savingConfig.value = false }
}

async function previewRetention() {
  try { retentionPreview.value = await api.aiV2.adminRetentionDryRun() }
  catch (err) { error.value = err instanceof Error ? err.message : 'Unable to preview retention cleanup.' }
}

async function runRetention() {
  if (!retentionPreview.value || !window.confirm('Run the approved retention and deletion policy now?')) return
  try {
    retentionPreview.value = await api.aiV2.adminRetentionRun()
    retentionEvents.value = await api.aiV2.adminRetentionEvents()
  } catch (err) { error.value = err instanceof Error ? err.message : 'Unable to run retention cleanup.' }
}

async function createRetentionHold() {
  if (!retentionHoldDraft.conversationId.trim()) return
  try {
    await api.aiV2.adminCreateRetentionHold({ ...retentionHoldDraft, expiresAt: retentionHoldDraft.expiresAt ? new Date(retentionHoldDraft.expiresAt).toISOString() : undefined })
    retentionHoldDraft.conversationId = ''
    retentionEvents.value = await api.aiV2.adminRetentionEvents()
  } catch (err) { error.value = err instanceof Error ? err.message : 'Unable to create retention hold.' }
}

async function reconcileReservation(id: string, settled = false) {
  const raw = window.prompt(settled ? 'Verified total USD for this reservation' : 'Additional USD charge confirmed by the provider')
  if (!raw?.trim() || !Number.isFinite(Number(raw)) || Number(raw) < 0) return
  const evidence = window.prompt('Provider billing export or support case reference')
  if (!evidence || evidence.trim().length < 8) return
  try {
    await api.aiV2.adminReconcileFinanceReservation(id, Number(raw), evidence.trim(), settled)
    finance.value = await api.aiV2.adminFinance()
    if (settled) settledReservations.value = await api.aiV2.adminFinanceReservations(true)
  } catch (err) { error.value = err instanceof Error ? err.message : 'Unable to reconcile the reservation.' }
}

async function loadSettledReservations() {
  try {
    settledReservations.value = await api.aiV2.adminFinanceReservations(true)
  } catch (err) { error.value = err instanceof Error ? err.message : 'Unable to load settled reservations.' }
}

async function setToolEnabled(tool: Record<string, unknown>) {
  if (!canManage.value) return
  try {
    await api.aiV2.adminSetToolEnabled(String(tool.name), !tool.enabled)
    const result = await api.aiV2.adminTools()
    tools.value = result.items
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to update the tool state.'
  }
}

async function saveInstructionDraft() {
  const content = instructionDraft.value.trim()
  if (!content || savingConfig.value) return
  savingConfig.value = true
  try {
    await api.aiV2.adminCreateInstructionDraft(content)
    instructionDraft.value = ''
    instructions.value = await api.aiV2.adminInstructions()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save the instruction draft.'
  } finally {
    savingConfig.value = false
  }
}

async function savePolicyDraft() {
  if (savingConfig.value) return
  try {
    const config = JSON.parse(policyDraft.value) as unknown
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Policy must be a JSON object.')
    savingConfig.value = true
    await api.aiV2.adminCreatePolicyDraft(config as Record<string, unknown>)
    policyDraft.value = ''
    policies.value = await api.aiV2.adminPolicies()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to save the policy draft.'
  } finally {
    savingConfig.value = false
  }
}

function permissionSummary(tool: Record<string, unknown>) {
  const required = Array.isArray(tool.requiredPermissions) ? tool.requiredPermissions.map(String) : []
  const conditional = Array.isArray(tool.conditionalPermissions)
    ? (tool.conditionalPermissions as Array<Record<string, unknown>>).map(rule => `${String(rule.permission)} when ${String(rule.condition)}`)
    : []
  return [...required, ...conditional].join('; ')
}

async function openTrace(runId: string) {
  try {
    selectedTrace.value = await api.aiV2.adminTrace(runId)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to load this run trace.'
  }
}

onNuxtReady(load)

const adminColumns1: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Reservation ID', minWidth: '220px' }, { key: 'column1', label: 'Model', minWidth: '150px' }, { key: 'column2', label: 'Recorded USD', minWidth: '150px' }, { key: 'column3', label: 'Updated', minWidth: '150px' }]
const adminColumns2: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Reservation', minWidth: '220px' }, { key: 'column1', label: 'Model', minWidth: '150px' }, { key: 'column2', label: 'Known actual', minWidth: '150px' }, { key: 'column3', label: 'Reserved', minWidth: '150px' }, { key: 'column4', label: 'Updated', minWidth: '150px' }]
const adminColumns3: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Action', minWidth: '220px' }, { key: 'column1', label: 'Dry run', minWidth: '150px' }, { key: 'column2', label: 'Counts', minWidth: '150px' }, { key: 'column3', label: 'Created', minWidth: '150px' }]
const adminColumns4: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Tool', minWidth: '220px' }, { key: 'column1', label: 'Risk', minWidth: '150px' }, { key: 'column2', label: 'Required permissions', minWidth: '150px' }, { key: 'column3', label: 'Output allowlist', minWidth: '150px' }, { key: 'column4', label: 'Status', minWidth: '150px' }]
const adminColumns5: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Provider', minWidth: '220px' }, { key: 'column1', label: 'Model alias', minWidth: '150px' }, { key: 'column2', label: 'Version', minWidth: '150px' }, { key: 'column3', label: 'Status', minWidth: '150px' }]
const adminColumns6: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Version', minWidth: '220px' }, { key: 'column1', label: 'Status', minWidth: '150px' }, { key: 'column2', label: 'Created', minWidth: '150px' }, { key: 'column3', label: 'Content', minWidth: '150px' }]
const adminColumns7: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Version', minWidth: '220px' }, { key: 'column1', label: 'Status', minWidth: '150px' }, { key: 'column2', label: 'Created', minWidth: '150px' }, { key: 'column3', label: 'Configuration', minWidth: '150px' }]
const adminColumns8: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Approval', minWidth: '220px' }, { key: 'column1', label: 'Status', minWidth: '150px' }, { key: 'column2', label: 'Version', minWidth: '150px' }, { key: 'column3', label: 'Created', minWidth: '150px' }, { key: 'column4', label: 'Expires', minWidth: '150px' }]
const adminColumns9: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Run', minWidth: '220px' }, { key: 'column1', label: 'Task', minWidth: '150px' }, { key: 'column2', label: 'Stage', minWidth: '150px' }, { key: 'column3', label: 'Attempts', minWidth: '150px' }, { key: 'column4', label: 'Created', minWidth: '150px' }]
const adminColumns10: DataTableColumn<AdminTableRow>[] = [{ key: 'column0', label: 'Suite', minWidth: '220px' }, { key: 'column1', label: 'Version', minWidth: '150px' }, { key: 'column2', label: 'Created', minWidth: '150px' }]
</script>

<template>
  <main class="ai-admin-page">
    <AdminPageHeader title="AI Administration">
      <template #actions><NuxtLink class="btn btn-outline-secondary" to="/ai/workspace">Memory &amp; reports</NuxtLink><button type="button" class="btn btn-outline-secondary" :disabled="loading" @click="load"><i class="bi bi-arrow-clockwise" /> Refresh</button></template>
    </AdminPageHeader>

    <div v-if="!canAudit" class="permission-state"><i class="bi bi-shield-lock" /><strong>Owner AI management access required</strong><p>Use an active OWNER or CTO account with explicit <code>ai.use</code> and <code>ai.manage</code> grants from the existing permission system.</p></div>
    <div v-else-if="error" class="error-state" role="alert"><i class="bi bi-exclamation-circle" /> {{ error }}</div>
    <AdminContentSkeleton v-else-if="loading && !overview" label="Loading AI administration" variant="workspace" />
    <template v-else>
      <div class="admin-workspace">
        <nav class="sections" aria-label="AI administration sections">
          <select v-model="activeTab" class="form-select" aria-label="Administration section">
            <optgroup v-for="group in sections" :key="group.title" :label="group.title">
              <option v-for="[tab] in group.links" :key="tab">{{ tab }}</option>
            </optgroup>
          </select>
          <div v-for="group in sections" :key="group.title" class="section-group" role="group" :aria-label="group.title">
            <button v-for="[tab, icon] in group.links" :key="tab" type="button"
              :aria-current="activeTab === tab ? 'page' : undefined" @click="activeTab = tab">
              <i :class="['bi', 'bi-' + icon]" aria-hidden="true" />{{ tab }}
            </button>
          </div>
        </nav>

        <div class="ai-settings-content">
          <details class="provider-summary">
            <summary>
              <i class="bi" :class="providerSwitchOpen ? 'bi-shield-check' : 'bi-shield-lock'" aria-hidden="true" />
              Provider data sharing
              <span :class="{ enabled: providerSwitchOpen }">{{ providerSwitchOpen ? 'Enabled' : 'Blocked' }}</span>
              <i class="bi bi-chevron-down" aria-hidden="true" />
            </summary>
            <p>Server settings and privacy controls determine what can be sent to external providers.
              Only your own conversations and traces are visible. Draft orders require an enabled tool and your approval.</p>
          </details>

          <section v-if="activeTab === 'Overview'" class="tab-panel" aria-label="Overview">
            <div class="stat-grid">
              <article v-for="[key, label, icon] in metrics" :key="key">
                <small>{{ label }} <i :class="['bi', 'bi-' + icon]" aria-hidden="true" /></small>
                <strong>{{ overview?.[key] ?? 0 }}</strong>
              </article>
            </div>
            <div class="reports">
              <section>
                <h2>Task lifecycle</h2>
                <p>Company-wide tasks by status</p>
                <div v-for="[status, count] in taskCounts" :key="status" class="count-row">
                  <span>{{ status.replaceAll('_', ' ').toLowerCase() }}</span>
                  <div class="track" aria-hidden="true"><div :style="{ width: taskTotal ? count / taskTotal * 100 + '%' : '0%' }" /></div>
                  <strong>{{ count }}</strong>
                </div>
                <div v-if="!taskCounts.length" class="empty-state">No tasks have run yet.</div>
              </section>
              <section>
                <h2>Runtime errors</h2>
                <p>Provider and execution errors by type</p>
                <div v-for="(count, category) in (overview?.providerErrors as Record<string, number> || {})" :key="category" class="count-row">
                  <i class="bi bi-exclamation-circle" aria-hidden="true" />
                  <span>{{ String(category).replaceAll('_', ' ').toLowerCase() }}</span>
                  <strong>{{ count }}</strong>
                </div>
                <div v-if="!Object.keys(overview?.providerErrors || {}).length" class="empty-state">
                  <i class="bi bi-check-circle" aria-hidden="true" /> No recorded runtime errors.
                </div>
              </section>
            </div>
          </section>

      <section v-else-if="activeTab === 'Finance & access'" class="tab-panel">
        <div class="section-heading"><div><h2>Global AI control and financial limits</h2><p>Owner-only controls. Employee views never receive provider costs, budgets, or token usage.</p></div><span class="scope-pill">OWNER / CTO</span></div>
        <div class="decision-banner"><i class="bi bi-shield-lock" /><span>Emergency shutdown disables employee AI requests immediately. OpenAI business-data egress still requires deployment-level approval switches; this panel cannot override D-05/D-06.</span></div>
        <div class="stat-grid compact">
          <article><small>Global AI</small><strong>{{ runtime?.settings.emergencyShutdown ? 'Shutdown' : (finance?.policy as Record<string, unknown> | null)?.enabled ? 'Enabled' : 'Off' }}</strong><span>owner managed</span></article>
          <article><small>Selected model</small><strong>{{ (finance?.policy as Record<string, unknown> | null)?.selectedModel || 'Not configured' }}</strong><span>provider alias</span></article>
          <article><small>{{ currentFinanceMode === 'PROVIDER_ONLY' ? 'Managed budget remaining (inactive)' : 'Total budget remaining' }}</small><strong>{{ usageData.total?.remainingUsd == null ? 'Prior spend required' : usageData.total.remainingUsd.toFixed(4) + ' USD' }}</strong><span>{{ (usageData.total?.spentUsd ?? 0).toFixed(6) }} spent · {{ (usageData.total?.reservedUsd ?? 0).toFixed(6) }} reserved · {{ usageData.total?.priorSpentUsd?.toFixed(6) ?? 'unverified' }} prior USD</span></article>
          <article><small>Daily spend / reserved</small><strong>{{ (usageData.daily?.spentUsd ?? 0).toFixed(4) }} / {{ (usageData.daily?.reservedUsd ?? 0).toFixed(4) }} USD</strong><span>company aggregate</span></article>
          <article><small>Monthly spend / reserved</small><strong>{{ (usageData.monthly?.spentUsd ?? 0).toFixed(4) }} / {{ (usageData.monthly?.reservedUsd ?? 0).toFixed(4) }} USD</strong><span>company aggregate</span></article>
        </div>
        <details>
          <summary>Execution metrics by day and model</summary>
          <p>Last 30 days, grouped by UTC date. Costs are application charges. Cache and reasoning figures cover calls with provider details.</p>
          <div class="table-responsive">
            <table class="table">
              <thead><tr><th>Day / model</th><th>Completion</th><th>Calls</th><th>Input / output</th><th>Cache / reasoning</th><th>USD</th><th>Average time</th><th>Outcomes</th></tr></thead>
              <tbody>
                <tr v-for="row in executionMetrics" :key="row.period + row.model">
                  <td>{{ row.period }} · {{ row.model }}</td>
                  <td>{{ row.completed }}/{{ row.runs }} ({{ (100 * row.completed / row.runs).toFixed(0) }}%)</td>
                  <td>{{ row.calls }}</td>
                  <td>{{ row.input.toLocaleString('en-US') }} / {{ row.output.toLocaleString('en-US') }}</td>
                  <td>{{ row.observedInput ? (100 * row.cached / row.observedInput).toFixed(1) + '%' : '—' }} / {{ row.reasoning?.toLocaleString('en-US') ?? '—' }}</td>
                  <td>{{ row.cost.toFixed(6) }} total · {{ row.completed ? (row.completedCost / row.completed).toFixed(6) : '—' }} per completion · {{ row.failedCost.toFixed(6) }} failed/partial · {{ row.delegatedCost?.toFixed(6) ?? '—' }} delegated · {{ row.outputRetryCost?.toFixed(6) ?? '—' }} output retries</td>
                  <td>{{ row.durationMs == null ? '—' : (row.durationMs / 1000).toFixed(1) + ' s' }}</td>
                  <td>{{ Object.entries(row.termination).map(([outcome, count]) => outcome + ' ' + count).join(', ') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
        <form class="config-editor" @submit.prevent="saveFinanceMode">
          <label>Financial control mode
            <select v-model="financeModeDraft" :disabled="savingConfig || !finance?.policy">
              <option value="MANAGED">Managed budget</option>
              <option value="PROVIDER_ONLY">Provider only</option>
            </select>
          </label>
          <p>Provider only uses the provider’s credits and quotas. The CRM continues to record usage and charges. The selection applies to new runs.</p>
          <button type="submit" class="refresh-button" :disabled="savingConfig || !finance?.policy || financeModeDraft === currentFinanceMode">Save mode</button>
        </form>
        <form class="config-editor" @submit.prevent="saveFinancePolicy">
          <strong>Global policy</strong>
          <label class="inline-check"><input v-model="financeDraft.enabled" type="checkbox"> Enable AI for employees (subject to runtime gates)</label>
          <label>Selected owner-verified model
            <select :value="defaultModel" :disabled="savingDefaultModel || savingConfig || !finance?.policy" @change="saveDefaultModel">
              <option value="" :disabled="financeDraft.enabled">No model</option>
              <option v-for="model in providerModels" :key="String(model.modelAlias)" :value="String(model.modelAlias)" :disabled="!model.enabled">{{ model.modelAlias }}{{ model.enabled ? '' : ' (disabled)' }}</option>
            </select>
          </label>
          <small v-if="modelSaveNotice" role="status">{{ modelSaveNotice }}</small>
          <div class="form-grid"><label>Total budget USD<input v-model.number="financeDraft.globalTotalLimitUsd" type="number" min="0.000001" max="5" step="0.000001" required></label><label>Prior provider spend USD<input v-model.number="financeDraft.priorSpentUsd" type="number" min="0" step="0.000001"></label><label>Daily USD<input v-model.number="financeDraft.globalDailyLimitUsd" type="number" min="0.000001" step="0.01"></label><label>Monthly USD<input v-model.number="financeDraft.globalMonthlyLimitUsd" type="number" min="0.000001" step="0.01"></label><label>Per run USD<input v-model.number="financeDraft.perRunLimitUsd" type="number" min="0.000001" step="0.01"></label><label>Per employee daily USD<input v-model.number="financeDraft.perUserDailyLimitUsd" type="number" min="0.000001" step="0.01"></label><label>Input tokens / request<input v-model.number="financeDraft.maxInputTokens" type="number" min="1024" max="64000"></label><label>Output tokens / request<input v-model.number="financeDraft.maxOutputTokens" type="number" min="1" max="8192"></label><label>Tool calls / run<input v-model.number="financeDraft.maxToolCalls" type="number" min="0" max="40"></label><label>Parallel read tools<input v-model.number="financeDraft.parallelReads" type="number" min="1" max="4"></label></div>
          <button v-if="financeDirty" type="submit" class="refresh-button" :disabled="savingConfig || savingDefaultModel">Save financial policy</button>
        </form>
        <form class="config-editor" @submit.prevent="saveProviderModel">
          <strong>Provider model and owner-attested pricing</strong><p>Model identifier and current USD rates per million tokens must be checked against the provider account/pricing before saving.</p>
          <div class="form-grid"><label>Model identifier<input v-model.trim="modelDraft.modelAlias" maxlength="100" required></label><label>Input USD / 1M tokens<input v-model.number="modelDraft.inputCostPerMillionUsd" type="number" min="0.000001" step="0.000001" required></label><label>Output USD / 1M tokens<input v-model.number="modelDraft.outputCostPerMillionUsd" type="number" min="0.000001" step="0.000001" required></label></div>
          <label class="inline-check"><input v-model="modelDraft.enabled" type="checkbox"> Make model selectable</label><label class="inline-check"><input v-model="modelDraft.pricingConfirmed" type="checkbox" required> I verified this model ID and its current provider pricing</label>
          <button type="submit" class="refresh-button" :disabled="savingConfig || !modelDraft.pricingConfirmed">Save model</button>
        </form>
        <div class="section-heading"><div><h2>Unknown provider outcomes</h2><p>Amounts entered are additional actual charges, not the total for the run.</p></div></div>
        <details @toggle="loadSettledReservations">
          <summary>Recent settled reservations</summary>
          <div class="table-wrap">
            <DataTable table-id="ai-admin-1" :actions-width="220" :columns="adminColumns1" :rows="adminRows(settledReservations)" :show-page-size="false"><template #cell-column0="{ row: item }">{{ item.id }}</template><template #cell-column1="{ row: item }">{{ item.modelAlias }}</template><template #cell-column2="{ row: item }">{{ item.actualUsd }}</template><template #cell-column3="{ row: item }">{{ formatDateTime(String(item.updatedAt)) }}</template><template #actions="{ row: item }"><button type="button" class="text-button" @click="reconcileReservation(String(item.id), true)">Adjust from verified billing</button></template></DataTable>
          </div>
        </details>
        <div class="table-wrap"><DataTable table-id="ai-admin-2" :actions-width="110" :columns="adminColumns2" :rows="adminRows(usageData.unknownReservations ?? [])" :show-page-size="false"><template #cell-column0="{ row: item }">{{ String(item.id).slice(0, 8) }}</template><template #cell-column1="{ row: item }">{{ item.modelAlias }}</template><template #cell-column2="{ row: item }">{{ item.knownActualUsd }} USD</template><template #cell-column3="{ row: item }">{{ item.reservedUsd }} USD</template><template #cell-column4="{ row: item }">{{ formatDateTime(String(item.updatedAt)) }}</template><template #actions="{ row: item }"><button class="text-button" @click="reconcileReservation(String(item.id))">Reconcile</button></template></DataTable></div>
      </section>

      <section v-else-if="activeTab === 'Execution'" class="tab-panel">
        <form v-if="runtime" class="config-editor" @submit.prevent="saveRuntimeSettings">
          <strong>Execution settings · Version {{ runtime.version }}</strong>
          <label class="inline-check"><input v-model="runtime.settings.emergencyShutdown" type="checkbox"> Emergency shutdown</label>
          <label class="inline-check"><input v-model="runtime.settings.delegationEnabled" type="checkbox"> Allow the model to delegate</label>
          <div class="form-grid">
            <label>Parent execution profile
              <select v-model="runtime.settings.executionProfile"><option>Auto</option><option>Fast</option><option>Standard</option><option>Advanced</option></select><small>Auto uses request length, recent history and record count to select a configured profile.</small>
            </label>
            <label v-for="profile in (['fast', 'standard', 'advanced', 'delegated'] as const)" :key="profile">
              {{ profile[0]?.toUpperCase() + profile.slice(1) }} model
              <select :value="runtime.settings[`${profile}Model`]" :disabled="savingConfig" @change="saveProfileModel(`${profile}Model`, $event)">
                <option value="">{{ profile === 'delegated' ? 'Inherit parent model' : 'Use finance default model' }}</option>
                <option v-for="model in providerModels.filter(item => item.enabled)" :key="String(model.modelAlias)" :value="String(model.modelAlias)">{{ model.modelAlias }}</option>
              </select>
            </label>
            <label>Fast reasoning effort (GPT-6.2 Sol)
              <select v-model="runtime.settings.fastReasoningEffort"><option v-for="effort in reasoningEfforts" :key="effort">{{ effort }}</option></select>
            </label>
            <label>Standard reasoning effort
              <select v-model="runtime.settings.reasoningEffort"><option v-for="effort in reasoningEfforts" :key="effort">{{ effort }}</option></select>
            </label>
            <label>Advanced reasoning effort (GPT-6.2 Sol)
              <select v-model="runtime.settings.advancedReasoningEffort"><option v-for="effort in reasoningEfforts" :key="effort">{{ effort }}</option></select>
            </label>
            <label>Delegated reasoning effort
              <select v-model="runtime.settings.subagentReasoningEffort"><option v-for="effort in reasoningEfforts" :key="effort">{{ effort }}</option></select>
            </label>
            <label>Business changes
              <select v-model="runtime.settings.confirmationPolicy">
                <option value="required">Require confirmation for writes</option>
                <option value="writes_disabled">Disable writes</option>
              </select>
            </label>
            <label v-for="(label, field) in runtimeFields" :key="field">
              {{ label }}
              <input v-model.number="runtime.settings[field]" type="number" step="1" :min="runtime.limits[field]?.[0]" :max="runtime.limits[field]?.[1]" required>
            </label>
          </div>
          <fieldset>
            <legend>Tools allowed for subagents</legend>
            <label v-for="tool in delegationTools" :key="String(tool.name)" class="inline-check">
              <input v-model="runtime.settings.subagentToolAllowlist" type="checkbox" :value="String(tool.name)">
              {{ tool.name }}{{ tool.enabled ? '' : ' (disabled)' }}
            </label>
          </fieldset>
          <button type="submit" class="refresh-button" :disabled="savingConfig">Save execution settings</button>
        </form>
      </section>

      <section v-else-if="activeTab === 'Retention'" class="tab-panel">
        <div class="section-heading"><div><h2>Retention and deletion</h2><p>Approved schedule: content traces 7d, completed runs/messages 30d, synthetic evaluation results 90d, deletion request hard purge within 24h.</p></div><span class="scope-pill">DRY RUN FIRST</span></div>
        <div class="decision-banner"><i class="bi bi-exclamation-triangle" /><span>Review the preview before running cleanup. Active work, unexpired approvals and legal holds are protected. Restored backups must be re-purged.</span></div>
        <div class="action-row"><button class="refresh-button" @click="previewRetention">Preview cleanup</button><button class="refresh-button danger-button" :disabled="!retentionPreview" @click="runRetention">Run approved cleanup</button></div>
        <pre v-if="retentionPreview">{{ JSON.stringify(retentionPreview, null, 2) }}</pre>
        <form class="config-editor" @submit.prevent="createRetentionHold"><strong>Create retention hold</strong><p>Use an existing conversation ID supplied through an authorized legal or investigation process.</p><div class="form-grid"><label>Conversation ID<input v-model.trim="retentionHoldDraft.conversationId" required></label><label>Reason<select v-model="retentionHoldDraft.reasonCode"><option>LEGAL_HOLD</option><option>INVESTIGATION</option><option>OTHER</option></select></label><label>Expiry (optional)<input v-model="retentionHoldDraft.expiresAt" type="datetime-local"></label></div><button class="refresh-button" type="submit">Place hold</button></form>
        <div class="table-wrap"><DataTable table-id="ai-admin-3" :columns="adminColumns3" :rows="adminRows(retentionEvents)" :show-page-size="false"><template #cell-column0="{ row: event }">{{ event.action }}</template><template #cell-column1="{ row: event }">{{ event.dryRun ? 'Yes' : 'No' }}</template><template #cell-column2="{ row: event }"><code>{{ JSON.stringify(event.counts) }}</code></template><template #cell-column3="{ row: event }">{{ formatDateTime(String(event.createdAt)) }}</template></DataTable></div>
      </section>

      <section v-else-if="activeTab === 'Tools'" class="tab-panel">
        <div class="section-heading"><div><h2>Tool catalog</h2><p>Only code-owned handlers can be enabled. Permissions are checked by the backend.</p></div><span class="scope-pill">VERSIONED</span></div>
        <div class="table-wrap"><DataTable table-id="ai-admin-4" :actions-width="96" :columns="adminColumns4" :rows="adminRows(tools)" :show-page-size="false"><template #cell-column0="{ row: tool }"><strong>{{ tool.name }}</strong><small>v{{ tool.version }}</small></template><template #cell-column1="{ row: tool }"><span class="risk-pill">{{ tool.risk }}</span></template><template #cell-column2="{ row: tool }"><code>{{ permissionSummary(tool) }}</code></template><template #cell-column3="{ row: tool }"><code>{{ (tool.outputFields as string[]).join(', ') }}</code></template><template #cell-column4="{ row: tool }"><span class="enabled-pill" :class="{ off: !tool.enabled }">{{ tool.enabled ? 'Enabled' : 'Disabled' }}</span></template><template #actions="{ row: tool }"><button v-if="canManage" type="button" class="text-button" @click="setToolEnabled(tool)">{{ tool.enabled ? 'Disable' : 'Enable' }}</button></template></DataTable><p v-if="!tools.length" class="empty-state">No tool definitions found. Apply the additive V2 migration to register the read-only catalog.</p></div>
      </section>

      <section v-else-if="activeTab === 'Providers'" class="tab-panel">
        <div class="section-heading"><div><h2>Provider configuration</h2><p>Secret values are never returned to this panel.</p></div><span class="scope-pill">BLOCKED</span></div>
        <div class="decision-banner"><i class="bi bi-shield-lock" /><span>OpenAI credentials stay on the backend. Synthetic evaluation may use Responses API; real business-data egress requires explicit runtime switches and approved retention. No provider can be activated from this panel.</span></div>
        <div class="table-wrap"><DataTable table-id="ai-admin-5" :columns="adminColumns5" :rows="adminRows((providers?.items as Array<Record<string, unknown>> || []))" :show-page-size="false"><template #cell-column0="{ row: provider }">{{ provider.providerType }}</template><template #cell-column1="{ row: provider }">{{ provider.modelAlias }}</template><template #cell-column2="{ row: provider }">{{ provider.version }}</template><template #cell-column3="{ row: provider }">{{ provider.enabled ? 'Configured' : 'Disabled' }}</template></DataTable><p v-if="!(providers?.items as Array<unknown> | undefined)?.length" class="empty-state">No provider configuration is active or stored.</p></div>
      </section>

      <section v-else-if="activeTab === 'Instructions'" class="tab-panel">
        <div class="section-heading"><div><h2>Global instructions</h2><p>Drafts are versioned and not sent to an external provider.</p></div><span class="scope-pill">DRAFT ONLY</span></div>
        <label v-if="canManage" class="config-editor"><span>New instruction draft</span><textarea v-model="instructionDraft" rows="6" maxlength="12000" placeholder="Write a draft for review…" /><button type="button" class="refresh-button" :disabled="savingConfig || !instructionDraft.trim()" @click="saveInstructionDraft">Save draft</button></label>
        <div class="table-wrap"><DataTable table-id="ai-admin-6" :columns="adminColumns6" :rows="adminRows(instructions)" :show-page-size="false"><template #cell-column0="{ row: item }">{{ item.version }}</template><template #cell-column1="{ row: item }">{{ statusLabel(item.status) }}</template><template #cell-column2="{ row: item }">{{ formatDateTime(String(item.createdAt)) }}</template><template #cell-column3="{ row: item }"><details><summary>View draft</summary><pre>{{ item.content }}</pre></details></template></DataTable><p v-if="!instructions.length" class="empty-state">No instruction versions have been created.</p></div>
      </section>

      <section v-else-if="activeTab === 'Policies'" class="tab-panel">
        <div class="section-heading"><div><h2>AI policies</h2><p>Policy documents can be drafted here; activation is not exposed in this Gate A build.</p></div><span class="scope-pill">DRAFT ONLY</span></div>
        <label v-if="canManage" class="config-editor"><span>New policy JSON draft</span><textarea v-model="policyDraft" rows="6" placeholder='{"limits":{}}' /><button type="button" class="refresh-button" :disabled="savingConfig || !policyDraft.trim()" @click="savePolicyDraft">Save policy draft</button></label>
        <div class="table-wrap"><DataTable table-id="ai-admin-7" :columns="adminColumns7" :rows="adminRows(policies)" :show-page-size="false"><template #cell-column0="{ row: item }">{{ item.version }}</template><template #cell-column1="{ row: item }">{{ statusLabel(item.status) }}</template><template #cell-column2="{ row: item }">{{ formatDateTime(String(item.createdAt)) }}</template><template #cell-column3="{ row: item }"><pre>{{ JSON.stringify(item.config, null, 2) }}</pre></template></DataTable><p v-if="!policies.length" class="empty-state">No policy versions have been created.</p></div>
      </section>

      <section v-else-if="activeTab === 'Approvals'" class="tab-panel">
        <div class="section-heading"><div><h2>Approvals</h2><p>New DRAFT orders require the requester’s explicit, time-limited approval.</p></div><span class="scope-pill">{{ approvals?.gateBEnabled ? 'GATE B ON' : 'GATE B OFF' }}</span></div>
        <div class="table-wrap"><DataTable table-id="ai-admin-8" :columns="adminColumns8" :rows="adminRows(approvals?.items ?? [])" :show-page-size="false"><template #cell-column0="{ row: item }">{{ String(item.id).slice(0, 8) }}</template><template #cell-column1="{ row: item }">{{ statusLabel(item.status) }}</template><template #cell-column2="{ row: item }">{{ item.version }}</template><template #cell-column3="{ row: item }">{{ formatDateTime(String(item.createdAt)) }}</template><template #cell-column4="{ row: item }">{{ item.expiresAt ? formatDateTime(String(item.expiresAt)) : '—' }}</template></DataTable><p v-if="!approvals?.items.length" class="empty-state">No approval requests.</p></div>
      </section>

      <section v-else-if="activeTab === 'Tasks & runs'" class="tab-panel">
        <div class="section-heading"><div><h2>My task and run history</h2><p>Other employees’ conversations and traces are not visible here.</p></div><span class="scope-pill"><i class="bi bi-person-lock" /> Owner only</span></div>
        <div class="table-wrap"><DataTable table-id="ai-admin-9" :actions-width="110" :columns="adminColumns9" :rows="adminRows(runs)" :show-page-size="false"><template #cell-column0="{ row: run }"><strong class="mono">{{ String(run.id).slice(0, 8) }}</strong><small>{{ statusLabel(run.status) }}</small></template><template #cell-column1="{ row: run }">{{ (run.task as Record<string, unknown> | null)?.status ?? '—' }}</template><template #cell-column2="{ row: run }">{{ (run.task as Record<string, unknown> | null)?.currentStage ?? '—' }}</template><template #cell-column3="{ row: run }">{{ (run.task as Record<string, unknown> | null)?.attempt ?? 0 }}</template><template #cell-column4="{ row: run }">{{ formatDateTime(String(run.createdAt)) }}</template><template #actions="{ row: run }"><button type="button" class="text-button" @click="openTrace(String(run.id))">View trace</button></template></DataTable><p v-if="!runs.length" class="empty-state">No runs yet.</p></div>
        <div v-if="selectedTrace" class="trace-panel"><div class="section-heading"><div><h2>Run trace</h2><p class="mono">{{ selectedTrace.correlationId }}</p></div><button class="text-button" @click="selectedTrace = null">Close</button></div>
          <div v-if="traceMetrics.length" class="stat-grid">
            <article v-for="metric in traceMetrics" :key="metric.label"><small>{{ metric.label }}</small><strong>{{ metric.value }}</strong></article>
          </div>
          <details><summary>Per-request attribution and run events</summary><pre>{{ JSON.stringify(selectedTrace, null, 2) }}</pre></details>
        </div>
      </section>

      <section v-else class="tab-panel">
        <div class="section-heading"><div><h2>Evaluation fixtures</h2><p>Evaluation data is synthetic. Live provider evaluation is disabled.</p></div><span class="scope-pill">SYNTHETIC ONLY</span></div>
        <div class="stat-grid compact"><article><small>Fixture cases</small><strong>{{ evaluations?.cases.length ?? 0 }}</strong><span>available suites</span></article><article><small>Evaluation runs</small><strong>{{ evaluations?.runs.length ?? 0 }}</strong><span>persisted results</span></article></div>
        <div class="table-wrap"><DataTable table-id="ai-admin-10" :columns="adminColumns10" :rows="adminRows(evaluations?.cases ?? [])" :show-page-size="false"><template #cell-column0="{ row: item }">{{ item.suite }}</template><template #cell-column1="{ row: item }">{{ item.version }}</template><template #cell-column2="{ row: item }">{{ formatDateOnly(String(item.createdAt)) }}</template></DataTable><p v-if="!evaluations?.cases.length" class="empty-state">Synthetic evaluation fixtures will appear here.</p></div>
      </section>
        </div>
      </div>
    </template>
  </main>
</template>

<style scoped>
.ai-admin-page { color:var(--charcoal); container-type:inline-size }
.admin-workspace { display:grid; grid-template-columns:208px minmax(0,1fr); gap:24px; align-items:start }
.sections,.provider-summary,.stat-grid article,.reports section,.config-editor,.permission-state {
  background:var(--surface); border-radius:var(--radius-panel); padding:20px;
}
.sections { padding:12px; position:sticky; top:84px; max-height:calc(100dvh - 100px); overflow:auto }
.sections select { display:none }
.section-group + .section-group { margin-top:12px; padding-top:12px; border-top:1px solid var(--border) }
.section-group button,.provider-summary summary,.decision-banner,.inline-check,.action-row,.section-heading,.count-row,.stat-grid small {
  display:flex; align-items:center; gap:12px;
}
.section-group button { width:100%; min-height:40px; padding:0 12px; font-size:14px; color:var(--text-secondary); background:none; border:none; border-radius:var(--radius-control) }
.section-group button:hover { background:var(--surface-hover) }
.section-group button[aria-current] { color:var(--charcoal); font-weight:500; background:var(--surface-soft) }
.section-group i { font-size:16px }
.ai-admin-page :is(button,summary,input,select,textarea):focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px }
.ai-settings-content,.tab-panel { display:grid; gap:16px; grid-template-columns:minmax(0,1fr); font-size:14px; overflow-wrap:anywhere }
.provider-summary { padding:0 }
.provider-summary summary { list-style:none; font-weight:500; padding:16px 20px; border-radius:inherit }
.provider-summary summary::-webkit-details-marker { display:none }
.provider-summary summary span { margin-left:auto; font-size:13px; color:var(--warning) }
.provider-summary summary .enabled,.enabled-pill,.empty-state i { color:var(--success) }
.provider-summary[open] .bi-chevron-down { transform:rotate(180deg) }
.provider-summary p { padding:0 20px 16px; margin:0 }
.stat-grid,.reports,.form-grid { display:grid; gap:16px; grid-template-columns:repeat(4,minmax(0,1fr)) }
.stat-grid small,.section-heading { justify-content:space-between }
.stat-grid small { color:var(--text-secondary); font-size:14px }
.stat-grid i { font-size:18px; color:var(--charcoal) }
.stat-grid strong { display:block; margin-top:14px; font-size:36px; line-height:1.15; font-weight:400; font-variant-numeric:tabular-nums }
.stat-grid.compact { grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr)) }
.compact strong { font-size:20px; margin:8px 0 }
.reports { grid-template-columns:repeat(2,minmax(0,1fr)) }
.tab-panel h2,.config-editor>strong { font-size:20px; font-weight:500; letter-spacing:-.025em; margin:0 }
.tab-panel p,.provider-summary p,.compact span,.scope-pill,.config-editor small,.enabled-pill.off { color:var(--text-secondary); font-size:13px }
.tab-panel p { margin:4px 0 0 }
.reports p { margin-bottom:16px }
.count-row { min-height:46px; border-top:1px solid var(--border); font-size:13px }
.count-row span::first-letter { text-transform:uppercase }
.count-row strong { margin-left:auto; font-weight:500; font-variant-numeric:tabular-nums }
.track { width:38%; margin-left:auto; height:5px; background:var(--surface-soft); border-radius:5px }
.track + strong { margin-left:0; text-align:right; min-width:4ch }
.track div { height:100%; background:var(--charcoal); border-radius:inherit }
.count-row i,.error-state { color:var(--error) }
.empty-state { text-align:center; color:var(--text-secondary); padding:36px 0; font-size:14px }
.empty-state i,.permission-state i { display:block; font-size:24px; margin-bottom:8px }
.permission-state { max-width:440px; margin:10vh auto; text-align:center }
.decision-banner,.error-state { font-size:13px; padding:16px; border-radius:var(--radius-control); background:var(--surface) }
.error-state { background:var(--error-bg) }
.section-heading,.action-row { flex-wrap:wrap }
.config-editor { display:flex; flex-direction:column; align-items:flex-start; gap:16px; min-width:0 }
.form-grid { width:100%; grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr)) }
.config-editor label:not(.inline-check) { display:grid; gap:6px; align-content:start; width:100%; font-size:13px; font-weight:500 }
.config-editor :is(input:not([type=checkbox]),textarea,select) { width:100%; min-width:0; min-height:40px; border:1px solid transparent; background:var(--field-fill); color:inherit; border-radius:var(--radius-control); padding:8px 12px; font:inherit }
.inline-check input { width:16px; height:16px; accent-color:var(--charcoal) }
.refresh-button,.text-button { border:none; background:var(--charcoal); color:var(--surface); font-weight:500; font-size:14px; border-radius:var(--radius-control); padding:10px 16px }
.text-button { background:var(--surface-soft); color:var(--charcoal); padding:6px 10px; font-size:13px }
.danger-button { background:var(--error); color:var(--white) }
.refresh-button:disabled,.text-button:disabled { opacity:.5; cursor:not-allowed }
.refresh-button:enabled:hover,.text-button:enabled:hover { opacity:.82 }
.risk-pill { color:var(--warning) }
.table-wrap,.trace-panel { min-width:0 }
.mono,.config-editor textarea { font-family:ui-monospace,monospace }
.tab-panel pre { max-height:420px; overflow:auto; background:var(--surface); color:inherit; padding:16px; border-radius:var(--radius-control); font-size:12px }
@container (max-width:1060px) {
  .admin-workspace { grid-template-columns:minmax(0,1fr); gap:16px }
  .sections { padding:0; position:static; overflow:visible }
  .sections select { display:block; background-color:var(--surface); color:inherit; min-height:44px }
  .section-group { display:none }
}
@container (max-width:740px) {
  .stat-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
  .reports { grid-template-columns:minmax(0,1fr) }
  .stat-grid article,.config-editor,.provider-summary summary,.reports section { padding:14px }
  .stat-grid small,.provider-summary summary { gap:6px; font-size:13px }
  .stat-grid i { font-size:15px }
  .stat-grid:not(.compact) strong { font-size:30px }
}
</style>
