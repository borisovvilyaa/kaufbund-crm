import type { AiV2ConversationSummary, AiV2Message, AiV2RunView } from '~/utils/api/types'

export function useAiV2() {
  const api = useApi()
  const conversations = ref<AiV2ConversationSummary[]>([])
  const activeConversationId = ref<string | null>(null)
  const messages = ref<AiV2Message[]>([])
  const activeRun = ref<AiV2RunView | null>(null)
  const isLoading = ref(false)
  const isSending = ref(false)
  const error = ref('')
  const stoppingRunId = ref<string | null>(null)
  const isCancelling = computed(() => runInProgress.value && stoppingRunId.value === activeRun.value?.id)
  const previewedRunId = ref<string | null>(null)
  function wasPreviewed(message: AiV2Message) {
    return message.role === 'ASSISTANT' && !!message.runId && message.runId === previewedRunId.value
  }
  let eventSource: EventSource | null = null
  let pollTimer: ReturnType<typeof setInterval> | undefined
  const pendingSubmissions = new Map<string, string>()
  const terminalStatuses = ['COMPLETED', 'FAILED', 'CANCELLED', 'OUTCOME_UNKNOWN']
  const runInProgress = computed(() => Boolean(activeRun.value && !terminalStatuses.includes(activeRun.value.status)))

  async function submissionKey(conversationId: string, text: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return `mks-ai-pending:${conversationId}:${hash}`
  }

  const activeConversation = computed(() =>
    conversations.value.find(item => item.id === activeConversationId.value) ?? null,
  )

  async function loadConversations() {
    const result = await api.aiV2.conversations({ limit: 50 })
    conversations.value = result.items
  }

  let loadVersion = 0
  async function openConversation(id: string) {
    const version = ++loadVersion
    closeStream()
    isLoading.value = true
    error.value = ''
    try {
      const result = await api.aiV2.getConversation(id)
      if (version !== loadVersion) return
      activeConversationId.value = id
      messages.value = result.messages
      activeRun.value = null
      await loadConversations()
      if (version !== loadVersion) return
      const latestPending = [...messages.value].reverse().find(message => message.role === 'USER' && message.status === 'ACCEPTED')
      if (latestPending) {
        const maybeRun = messages.value.find(message => message.id === latestPending.id)?.runId
        if (maybeRun) {
          const run = await api.aiV2.run(maybeRun)
          if (version !== loadVersion) return
          activeRun.value = run
          if (!terminalStatuses.includes(run.status)) connectRun(maybeRun)
        }
      }
    } catch (err) {
      if (version === loadVersion) error.value = messageOf(err)
    } finally {
      if (version === loadVersion) isLoading.value = false
    }
  }

  async function createConversation(title?: string) {
    const conversation = await api.aiV2.createConversation(title)
    await loadConversations()
    await openConversation(conversation.id)
    return conversation
  }

  async function renameConversation(id: string, title: string) {
    const updated = await api.aiV2.renameConversation(id, title)
    conversations.value = conversations.value.map((item) =>
      item.id === id ? { ...item, title: updated.title, updatedAt: updated.updatedAt } : item,
    )
    return updated
  }

  async function send(textValue: string, attachment?: import("./useAiWorkspace").AiAttachment, files: File[] = []) {
    const text = textValue.trim()
    if (!text || !activeConversationId.value || isSending.value || runInProgress.value) return false
    isSending.value = true
    error.value = ''
    const conversationId = activeConversationId.value
    try {
      const fingerprints = []
      for (const file of files) {
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
        fingerprints.push([file.name, Array.from(new Uint8Array(hash))])
      }
      const key = await submissionKey(conversationId, files.length ? JSON.stringify([text, attachment, fingerprints]) : attachment ? JSON.stringify([text,attachment]) : text)
      let savedId = pendingSubmissions.get(key)
      try { savedId ??= sessionStorage.getItem(key) ?? undefined } catch { /* Storage can be blocked. */ }
      const clientMessageId = savedId ?? crypto.randomUUID()
      pendingSubmissions.set(key, clientMessageId)
      try { sessionStorage.setItem(key, clientMessageId) } catch { /* In-memory retry remains available. */ }
      const accepted = await api.aiV2.sendMessage(conversationId, clientMessageId, text, attachment, files)
      pendingSubmissions.delete(key)
      try { sessionStorage.removeItem(key) } catch { /* No persistent storage was available. */ }
      if (activeConversationId.value !== conversationId) return true
      activeRun.value = {
        id: accepted.runId,
        status: accepted.status,
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        errorCode: null,
        correlationId: '',
        task: { id: accepted.taskId, status: accepted.status, currentStage: 'UNDERSTAND', attempt: 0 },
        response: null,
      }
      const localMessage: AiV2Message = {
        id: `local-${clientMessageId}`,
        conversationId,
        runId: accepted.runId,
        clientMessageId,
        sequence: messages.value.length ? Math.max(...messages.value.map(item => item.sequence)) + 1 : 1,
        role: 'USER',
        content: { text, ...(files.length ? {files:files.map(({name,size})=>({name,size}))} : {}) },
        status: 'ACCEPTED',
        createdAt: new Date().toISOString(),
      }
      if (!messages.value.some(message => message.clientMessageId === clientMessageId)) {
        messages.value.push(localMessage)
      }
      if (!terminalStatuses.includes(accepted.status)) connectRun(accepted.runId)
      else await refreshConversationAndRun(accepted.runId)
      await loadConversations()
      return true
    } catch (err) {
      error.value = messageOf(err)
      return false
    } finally {
      isSending.value = false
    }
  }

  const previewText = ref('')
  const finishingAnswer = ref(false)
  function connectRun(runId: string) {
    closeStream()
    const config = useRuntimeConfig()
    const base = String(config.public.apiBase).replace(/\/$/, '')
    const source = new EventSource(`${base}/ai/v2/runs/${encodeURIComponent(runId)}/events`, { withCredentials: true })
    eventSource = source
    const startPolling = () => {
      if (eventSource !== source) return
      // EventSource reconnects with Last-Event-ID. A bounded status poll also
      // recovers a terminal result after a browser/network interruption.
      if (!pollTimer) {
        pollTimer = setInterval(() => void refreshRun(runId), 1800)
      }
    }
    source.onerror = startPolling
    source.addEventListener('answer.preview', event => {
      if (eventSource !== source || activeRun.value?.id !== runId) return
      try {
        const preview = JSON.parse((event as MessageEvent<string>).data)
        if (preview.runId === runId && typeof preview.text === 'string') {
          if (preview.text.trim()) previewedRunId.value = runId
          previewText.value = preview.text.trim() ? preview.text : ''
        }
      } catch { previewText.value = '' }
    })
    for (const type of ['task.updated', 'message.completed', 'error', 'tool.started', 'tool.completed', 'tool.failed', 'agent.started', 'delegate.started', 'delegate.finished', 'agent.status', 'agent.completed', 'agent.failed', 'clarification_required', 'partial_result', 'final_answer']) {
      source.addEventListener(type, (event) => {
        if (eventSource !== source || activeRun.value?.id !== runId) return
        const messageEvent = event as MessageEvent<string>
        if (type === 'message.completed') {
          finishingAnswer.value = true
          void refreshConversationAndRun(runId).finally(() => {
            if (eventSource !== source) return
            finishingAnswer.value = false
            if (runInProgress.value) startPolling()
            else closeStream()
          })
        }
        else if (type === 'error' || type === 'agent.failed') void refreshRun(runId)
        else {
          try {
            const payload = JSON.parse(messageEvent.data) as { data?: { status?: string; stage?: string; tool?: string } }
            if (payload.data?.status === 'CANCEL_REQUESTED') {
              stoppingRunId.value = runId
              startPolling()
            }
            if (activeRun.value?.task && payload.data?.status) activeRun.value.task.status = payload.data.status
            if (activeRun.value?.task && payload.data?.stage) activeRun.value.task.currentStage = payload.data.stage
            const task = activeRun.value?.task
            const tool = payload.data?.tool?.toUpperCase()
            if (task && tool && type === 'tool.started') task.currentStage = tool
            if (task && tool && task.currentStage === tool && (type === 'tool.completed' || type === 'tool.failed')) {
              task.currentStage = 'REVIEW'
            }
          } catch { /* Ignore malformed nonterminal event data. */ }
        }
      })
    }
  }

  async function cancelActiveRun() {
    const runId = activeRun.value?.id
    if (!runId || isCancelling.value) return
    stoppingRunId.value = runId
    try {
      const result = await api.aiV2.cancelRun(runId)
      if (activeRun.value?.id !== runId || !runInProgress.value) return
      if (result.status === 'CANCELLED') {
        activeRun.value.status = 'CANCELLED'
        closeStream()
      } else {
        if (!result.cancellationRequested) stoppingRunId.value = null
        if (!pollTimer) pollTimer = setInterval(() => void refreshRun(runId), 1800)
        await refreshRun(runId)
      }
    } catch (err) {
      if (activeRun.value?.id !== runId) return
      stoppingRunId.value = null
      error.value = messageOf(err)
    }
  }

  async function refreshRun(runId: string) {
    try {
      const latest = await api.aiV2.run(runId)
      if (activeRun.value?.id !== runId || !runInProgress.value) return
      activeRun.value = latest
      if (terminalStatuses.includes(latest.status)) {
        closeStream()
        await refreshConversationAndRun(runId)
      }
    } catch (err) {
      error.value = messageOf(err)
    }
  }

  async function refreshConversationAndRun(runId: string) {
    const conversationId = activeConversationId.value
    if (!conversationId || activeRun.value?.id !== runId) return
    try {
      const [run, conversation] = await Promise.all([api.aiV2.run(runId), api.aiV2.getConversation(conversationId)])
      if (activeConversationId.value !== conversationId || activeRun.value?.id !== runId) return
      activeRun.value = run
      messages.value = conversation.messages
      await loadConversations()
    } catch (err) { error.value = messageOf(err) }
  }

  function closeStream() {
    finishingAnswer.value = false
    previewText.value = ''
    eventSource?.close()
    eventSource = null
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = undefined
  }

  function messageOf(err: unknown) {
    return err instanceof Error ? err.message : 'AI request failed'
  }

  onScopeDispose(closeStream)

  return {
    conversations,
    activeConversationId,
    activeConversation,
    messages,
    activeRun,
    isLoading,
    isSending,
    runInProgress,
    previewText,
    finishingAnswer,
    wasPreviewed,
    error,
    isCancelling,
    loadConversations,
    openConversation,
    createConversation,
    renameConversation,
    send,
    cancelActiveRun,
    closeStream,
  }
}
