import { getRequestURL, setResponseHeader } from 'h3'

export default defineEventHandler((event) => {
  const requestUrl = getRequestURL(event)
  const config = useRuntimeConfig(event)
  let apiOrigin = requestUrl.origin

  try {
    apiOrigin = new URL(String(config.public.apiBase || '/api'), requestUrl.origin).origin
  } catch {
    apiOrigin = requestUrl.origin
  }

  const connectSources = ["'self'", apiOrigin]
  const isProduction = process.env.NODE_ENV === 'production'
  if (!isProduction) connectSources.push('ws:', 'wss:')

  const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `img-src 'self' data: blob:${isProduction ? '' : ' http:'} https:`,
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https:",
    "font-src 'self' data: https:",
    `connect-src ${connectSources.join(' ')}`,
  ].join('; ')

  setResponseHeader(event, 'Content-Security-Policy', contentSecurityPolicy)
  setResponseHeader(event, 'X-Frame-Options', 'DENY')
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'Referrer-Policy', 'strict-origin-when-cross-origin')
})
