import { createError, defineEventHandler, getHeader, getRequestURL, proxyRequest } from 'h3'

/** Fixed upstream: browser cookies stay host-only on the admin origin. */
export default defineEventHandler(event => {
  const config = useRuntimeConfig(event)
  const base = String(config.apiInternalBase || config.public.apiBase).replace(/\/$/, '')
  let upstream: URL
  try { upstream = new URL(base) } catch { throw createError({ statusCode: 503, statusMessage: 'API upstream is not configured' }) }
  if (!['http:', 'https:'].includes(upstream.protocol)) throw createError({ statusCode: 503, statusMessage: 'Invalid API upstream' })
  const url = getRequestURL(event)
  const path = url.pathname.slice('/api'.length)
  return proxyRequest(event, `${base}${path}${url.search}`, {
    streamRequest: true,
    headers: { 'x-forwarded-proto': getHeader(event, 'x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.slice(0, -1) },
  })
})
