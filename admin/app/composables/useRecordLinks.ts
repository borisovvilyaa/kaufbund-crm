type Resource = 'orders' | 'products' | 'clients'
export type RecordLink = { resource: Resource; id: string; label: string }
export function useRecordLinks() {
  const auth = useAuthStore()
  const key = 'record-links:' + auth.user?.id
  const recent = useState<RecordLink[]>(key, () => [])
  const stars = useState<string[]>('stars:' + key, () => [])
  const path = (r: RecordLink) => '/' + r.resource + '/' + r.id
  onMounted(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(saved))
        stars.value = saved.filter(
          (s) => typeof s === 'string' && /^\/(orders|products|clients)\/[\da-f-]{36}$/i.test(s),
        )
    } catch {
      /* Memory-only preferences */
    }
  })
  function visit(r: RecordLink) {
    recent.value = [r, ...recent.value.filter((item) => path(item) !== path(r))].slice(0, 20)
  }
  function toggle(r: RecordLink) {
    const url = path(r)
    stars.value = stars.value.includes(url) ? stars.value.filter((x) => x !== url) : [url, ...stars.value]
    try {
      localStorage.setItem(key, JSON.stringify(stars.value))
    } catch {
      /* Memory only */
    }
  }
  return { recent, stars, path, visit, toggle }
}
