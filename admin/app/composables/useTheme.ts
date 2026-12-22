const STORAGE_KEY = 'admin.theme.preference'

function applyTheme() {
  if (!import.meta.client) return
  const root = document.documentElement
  root.classList.remove('dark')
  root.dataset.theme = 'light'
  root.dataset.bsTheme = 'light'
  root.style.colorScheme = 'light'
}

export function useTheme() {
  const resolved = useState<'light'>('admin-theme-resolved', () => 'light')

  function hydrate() {
    if (!import.meta.client) return
    localStorage.removeItem(STORAGE_KEY)
    applyTheme()
  }

  return { resolved, hydrate, applyTheme }
}
