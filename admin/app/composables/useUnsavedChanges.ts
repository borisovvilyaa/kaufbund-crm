export function useUnsavedChanges(dirty: () => boolean) {
  const ask = useConfirmation()
  const discard = () => !dirty() || ask('Discard unsaved changes?', 'Discard')
  function warn(event: BeforeUnloadEvent) {
    if (!dirty()) return
    event.preventDefault()
    event.returnValue = true
  }
  onBeforeRouteLeave(discard)
  onMounted(() => window.addEventListener('beforeunload', warn))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))
  return discard
}
