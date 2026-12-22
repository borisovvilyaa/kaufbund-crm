// Memory only. Never persist search terms or offsets across sign-ins.
export function useListReturn(loading: Ref<boolean>, fields: Record<string, Ref<string | number>>) {
  const route = useRoute()
  const auth = useAuthStore()
  const key = 'list-return:' + route.path
  const saved = useState<{ owner: string; url: string; y: number; values: Record<string, string | number> } | null>(key, () => null)
  const snapshot = saved.value
  saved.value = null
  if (snapshot && snapshot.owner === auth.user?.id && snapshot.url === route.fullPath) {
    for (const [field, value] of Object.entries(snapshot.values)) {
      if (fields[field]) fields[field].value = value
    }
    const stop = watch(loading, pending => {
      if (pending) return
      stop()
      requestAnimationFrame(() => { if (location.pathname === route.path) window.scrollTo(0, snapshot.y) })
    }, {flush:'post'})
  }
  onBeforeRouteLeave((to, from) => {
    saved.value = auth.user && to.path.startsWith(from.path + '/') ? {
      owner:auth.user.id, url:from.fullPath, y:window.scrollY,
      values:Object.fromEntries(Object.entries(fields).map(([key, field]) => [key,field.value])),
    } : null
  })
}
