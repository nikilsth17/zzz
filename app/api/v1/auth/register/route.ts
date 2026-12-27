import { createSession, registerAccount } from '@/lib/auth'
import {
  clientIp,
  crossOriginRejected,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  rateLimit,
  tooManyRequests,
} from '@/lib/http'
import { registerSchema } from '@/lib/schemas'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const limit = rateLimit(`register:${clientIp(req)}`, 12, 60 * 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)
    const input = await parseJson(req, registerSchema)
    const { user, company } = registerAccount(input)
    await createSession(user.id)
    return json({ user, company: { id: company.id, name: company.name, currency: company.currency } }, 201)
  } catch (error) {
    return handleError(error)
  }
}
