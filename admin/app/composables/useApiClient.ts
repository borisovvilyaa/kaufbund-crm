import { apiErrorMessage } from '~/utils/ui-error'
import type { ApiErrorBody } from '~/utils/api/types'

export class ApiError extends Error {
  statusCode: number
  body: ApiErrorBody

  constructor(statusCode: number, body: ApiErrorBody) {
    super(apiErrorMessage(statusCode, body))
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.body = body
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface RequestOptions {
  method?: HttpMethod
  body?: unknown
  query?: object
  auth?: boolean
  idempotencyKey?: string
}

function buildQuery(query?: RequestOptions['query']): Record<string, string> | undefined {
  if (!query) return undefined
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
    out[key] = String(value)
  }
  return Object.keys(out).length ? out : undefined
}

/**
 * Low-level HTTP client for the NestJS store API.
 * Sends the API's HttpOnly session cookie when `auth` is true (default).
 */
export function useApiClient() {
  const config = useRuntimeConfig()
  const auth = useAuthStore()
  const expired = useState('staff-session-expired', () => false)

  function mayForwardServerCookie(apiBase: string, requestHost: string | undefined) {
    if (!requestHost) return false
    // Relative API calls are handled by this app's fixed-upstream proxy.
    if (apiBase === '/api') return true
    try {
      const api = new URL(apiBase)
      const host = requestHost.split(':')[0]?.toLowerCase()
      const apiHost = api.hostname.toLowerCase()
      const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
      if (host === apiHost) return true
      if (localHosts.has(host ?? '') && localHosts.has(apiHost)) return true
      return false
    } catch {
      return false
    }
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, query, auth: useAuth = true } = options
    const publicBase = config.public.apiBase as string
    const baseURL = import.meta.server && publicBase !== '/api' && config.apiInternalBase
      ? config.apiInternalBase
      : publicBase
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    }

    if (import.meta.server && useAuth) {
      const requestHeaders = useRequestHeaders(['cookie', 'host'])
      if (
        requestHeaders.cookie &&
        mayForwardServerCookie(
          publicBase,
          requestHeaders.host,
        )
      ) {
        const sessionCookie = requestHeaders.cookie
          .split(';')
          .map((cookie) => cookie.trim())
          .find((cookie) => cookie.startsWith('mks_admin_session='))
        if (sessionCookie) headers.cookie = sessionCookie
      }
    }

    if (body !== undefined && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
    }

    try {
      return await $fetch<T>(path, {
        baseURL,
        ...(import.meta.server ? { timeout: 5000 } : {}),
        ...(path === '/auth/login' ? { timeout: 15000, retry: 0 } : {}),
        method,
        headers,
        credentials: 'include',
        retryStatusCodes: [408, 409, 425, 500, 502, 503, 504],
        query: buildQuery(query),
        body: body as BodyInit | Record<string, unknown> | null | undefined,
      })
    } catch (err: unknown) {
      const fetchErr = err as {
        statusCode?: number
        status?: number
        data?: ApiErrorBody
        message?: string
        response?: { _data?: ApiErrorBody }
      }
      const httpStatus = fetchErr.statusCode || fetchErr.status
      const status = httpStatus || 500
      const data = fetchErr.data || fetchErr.response?._data || {
        message: httpStatus
          ? fetchErr.message || `API request failed (${status})`
          : 'Could not reach the API. Check the connection and try again.',
        code: httpStatus ? undefined : 'NETWORK_ERROR',
      }

      if (status === 401 && useAuth) {
        if (import.meta.client && auth.isAuthenticated) expired.value = true
        auth.clearSession()
        if (import.meta.client) {
          await navigateTo('/login')
        }
      }

      throw new ApiError(status, data)
    }
  }

  return {
    get: <T>(path: string, query?: RequestOptions['query'], auth = true) =>
      request<T>(path, { method: 'GET', query, auth }),
    post: <T>(path: string, body?: unknown, auth = true, idempotencyKey?: string) =>
      request<T>(path, { method: 'POST', body, auth, idempotencyKey }),
    put: <T>(path: string, body?: unknown, auth = true) =>
      request<T>(path, { method: 'PUT', body, auth }),
    patch: <T>(path: string, body?: unknown, auth = true) =>
      request<T>(path, { method: 'PATCH', body, auth }),
    delete: <T>(path: string, auth = true) =>
      request<T>(path, { method: 'DELETE', auth }),
  }
}
