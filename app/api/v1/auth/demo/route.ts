import { createSession } from '@/lib/auth'
import { createDemoWorkspace } from '@/lib/demo'
import {
  clientIp,
  crossOriginRejected,
  forbiddenOrigin,
  handleError,
  json,
  rateLimit,
  tooManyRequests,
} from '@/lib/http'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const limit = rateLimit(`demo:${clientIp(req)}`, 6, 30 * 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)
    const { user, company } = createDemoWorkspace()
    await createSession(user.id)
    return json({ user, company }, 201)
  } catch (error) {
    return handleError(error)
  }
}
