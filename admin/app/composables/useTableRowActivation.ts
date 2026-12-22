export function useTableRowActivation() {
  function click(event: MouseEvent, action: () => void) {
    const target = event.target
    if (target instanceof Element && target.closest('a, button, input, select, textarea')) return
    action()
  }

  function keydown(event: KeyboardEvent, action: () => void) {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    action()
  }

  return { click, keydown }
}
