import { canManageWorkspace } from '@/lib/auth'
import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { createApiKey, listApiKeys } from '@/lib/repo'
import { apiKeySchema } from '@/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requireAuth()
    return json({ data: listApiKeys(auth.company.id), can_manage: canManageWorkspace(auth.role) })
  } catch (error) {
    return handleError(error)
  }
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    if (!canManageWorkspace(auth.role)) {
      return fail('Only workspace owners and admins can create API keys.', 403)
    }
    const input = await parseJson(req, apiKeySchema)
    const created = createApiKey(auth.company.id, input.name, auth.user.id)
    return json({ api_key: created }, 201)
  } catch (error) {
    return handleError(error)
  }
}
