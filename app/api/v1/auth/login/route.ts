import { authenticate, createSession, getUserCompany } from '@/lib/auth'
import {
  clientIp,
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  rateLimit,
  tooManyRequests,
} from '@/lib/http'
import { loginSchema } from '@/lib/schemas'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const ipLimit = rateLimit(`login-ip:${clientIp(req)}`, 25, 5 * 60 * 1000)
    if (!ipLimit.ok) return tooManyRequests(ipLimit.retryAfterSec)
    const input = await parseJson(req, loginSchema)
    const accountLimit = rateLimit(`login-account:${input.email}`, 8, 5 * 60 * 1000)
    if (!accountLimit.ok) return tooManyRequests(accountLimit.retryAfterSec)

    const user = authenticate(input.email, input.password)
    if (!user) return fail('Email or password is incorrect.', 401)
    await createSession(user.id)
    const membership = getUserCompany(user.id)
    return json({
      user,
      company: membership
        ? { id: membership.company.id, name: membership.company.name, currency: membership.company.currency }
        : null,
    })
  } catch (error) {
    return handleError(error)
  }
}
