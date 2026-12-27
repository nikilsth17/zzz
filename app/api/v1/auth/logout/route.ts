import { destroySession } from '@/lib/auth'
import { crossOriginRejected, forbiddenOrigin, handleError, json } from '@/lib/http'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    await destroySession()
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
