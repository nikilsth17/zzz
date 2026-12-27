import { canManageWorkspace } from '@/lib/auth'
import { crossOriginRejected, fail, forbiddenOrigin, handleError, json, requireAuth } from '@/lib/http'
import { revokeApiKey } from '@/lib/repo'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function DELETE(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    if (!canManageWorkspace(auth.role)) {
      return fail('Only workspace owners and admins can revoke API keys.', 403)
    }
    const { id } = await params
    const revoked = revokeApiKey(auth.company.id, id)
    if (!revoked) return fail('API key not found or already revoked.', 404)
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
