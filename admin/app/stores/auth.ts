import { defineStore } from 'pinia'
import type { AuthUser, LoginPayload } from '~/utils/api/types'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as AuthUser | null,
    hydrated: false,
    sessionChecked: false,
  }),

  getters: {
    isAuthenticated: (state) => state.sessionChecked && Boolean(state.user),
    displayName: (state) =>
      state.user
        ? `${state.user.firstName} ${state.user.lastName}`.trim()
        : '',
    role: (state) => state.user?.role ?? null,
    hasPermission: (state) => {
      return (code: string) => {
        if (!state.user) return false
        if (state.user.role === 'OWNER' || state.user.role === 'CTO') return true
        return state.user.permissions.includes(code)
      }
    },
  },

  actions: {
    hydrate() {
      if (!import.meta.client || this.hydrated) return
      // Remove tokens left by older releases; browser auth now uses an HttpOnly cookie.
      localStorage.removeItem('mks_admin_token')
      this.hydrated = true
    },

    async login(payload: LoginPayload) {
      const api = useApi()
      const res = await api.auth.login(payload)
      this.user = res.user
      this.sessionChecked = true
      return res.user
    },

    async fetchMe() {
      const api = useApi()
      try {
        this.user = await api.auth.me()
        return this.user
      } finally {
        this.sessionChecked = true
      }
    },

    clearSession() {
      if(import.meta.client && this.user) {
        useState('record-links:' + this.user.id).value = []
        useState('order-lines:' + this.user.id).value = []
        try {
          const prefix = 'order-draft:' + this.user.id
          for (const key of Object.keys(sessionStorage)) if (key === prefix || key.startsWith(prefix+':')) sessionStorage.removeItem(key)
        } catch {}
      }
      this.user = null
      this.sessionChecked = true
    },

    async logout() {
      try {
        await useApi().auth.logout()
      } finally {
        this.clearSession()
      }
    },
  },
})
