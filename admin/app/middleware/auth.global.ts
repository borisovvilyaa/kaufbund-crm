export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore()
  auth.hydrate()

  if (!auth.sessionChecked) {
    try {
      await auth.fetchMe()
    } catch {
      auth.clearSession()
    }
  }

  const isLogin = to.path === '/login'

  if (!auth.isAuthenticated && !isLogin) {
    return navigateTo('/login')
  }

  if (auth.isAuthenticated && isLogin) {
    return navigateTo('/')
  }
})
