import { NextResponse } from 'next/server'
import { ZodError, type ZodType } from 'zod'
import { AuthError, getAuth } from './auth'
import type { AuthContext } from './types'

export function json<T>(data: T, status = 200, headers?: HeadersInit): NextResponse {
  return NextResponse.json(data, { status, headers })
}

export function fail(message: string, status = 400, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status })
}

export function handleError(error: unknown): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status)
  if (error instanceof ApiError) return fail(error.message, error.status, error.data)
  if (error instanceof ZodError) {
    return fail(error.issues[0]?.message ?? 'Invalid request payload.', 422, {
      issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    })
  }
  console.error('[v0] Unexpected API error:', error)
  return fail('Unexpected server error.', 500)
}

export async function parseJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    throw new ApiError('Request body must be valid JSON.', 400)
  }
  return schema.parse(body)
}

export class ApiError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(message: string, status = 400, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

export async function requireAuth(): Promise<AuthContext> {
  const auth = await getAuth()
  if (!auth) throw new ApiError('Authentication required.', 401)
  return auth
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') ?? 'local'
}

interface RateBucket {
  count: number
  resetAt: number
}

declare global {
  // eslint-disable-next-line no-var
  var __psRateBuckets: Map<string, RateBucket> | undefined
}

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const buckets = (globalThis.__psRateBuckets ??= new Map())
  const now = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { ok: true, retryAfterSec: 0 }
  }
  bucket.count += 1
  if (bucket.count > limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) }
  }
  return { ok: true, retryAfterSec: 0 }
}

export function tooManyRequests(retryAfterSec: number): NextResponse {
  return fail('Too many requests. Please slow down and try again shortly.', 429, { retryAfterSec })
}

/**
 * CSRF defence for cookie-authenticated mutations: the browser must be on the
 * same host as the request. API-key calls are exempt (no ambient cookie).
 */
export function crossOriginRejected(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return false
  const origin = req.headers.get('origin')
  if (!origin) return false
  let originHost: string
  try {
    originHost = new URL(origin).host.toLowerCase()
  } catch {
    return true
  }
  const allowed = new Set<string>()
  const host = req.headers.get('host')
  if (host) allowed.add(host.toLowerCase())
  const forwardedHost = req.headers.get('x-forwarded-host')
  if (forwardedHost) {
    forwardedHost.split(',').forEach((h) => allowed.add(h.trim().toLowerCase()))
  }
  return !allowed.has(originHost)
}

export function forbiddenOrigin(): NextResponse {
  return fail('Request origin is not allowed.', 403)
}

export function parsePagination(url: URL, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? String(defaultLimit), 10) || defaultLimit))
  return { page, limit, offset: (page - 1) * limit }
}

/** Reads an API key from "Authorization: Bearer" or "X-API-Key". */
export function extractApiKey(req: Request): string | null {
  const direct = req.headers.get('x-api-key')
  if (direct && direct.trim()) return direct.trim()
  const authorization = req.headers.get('authorization')
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim()
    return token || null
  }
  return null
}
