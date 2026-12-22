export type AiAttachment = {
  entityType?: 'Client' | 'Order' | 'Product'
  entityIds?: string[]
  noteIds?: string[]
}
export type DigestKind = 'stock' | 'customers' | 'sales' | 'dormant'
export type Digest = {
  kind: DigestKind
  enabled: boolean
  minute:number; threshold:number; hour: number
  weekday: number | null
  nextAt: string
  history: { at: string; report: string }[]
}
export type Workspace = {
  notes: { id: string; body: string; shared: boolean }[]
  digests: Digest[]
  allowed: DigestKind[]
}
export const digestLabels = {
  sales: 'Weekly sales',
  stock: 'Stock risk',
  customers: 'Inactive customers',
  dormant: 'Slow-moving products',
}
export function useAiPageContext(get: () => { ids?: string[]; filters?: string }) {
  const page = useState<{ path: string; ids?: string[]; filters?: string } | null>('ai-page', () => null)
  const route = useRoute()
  const path = route.path
  watchEffect(() => {
    if (route.path === path) page.value = { path, ...get() }
  })
  onBeforeUnmount(() => {
    if (page.value?.path === path) page.value = null
  })
}

export type WorkspaceAction =
  | { action: 'memory'; body: string }
  | { action: 'schedule'; report: DigestKind; minute:number; threshold:number; hour: number; weekday: number | null }
