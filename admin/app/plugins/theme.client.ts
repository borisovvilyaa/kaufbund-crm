export default defineNuxtPlugin(() => {
  const { hydrate } = useTheme()
  hydrate()
})
