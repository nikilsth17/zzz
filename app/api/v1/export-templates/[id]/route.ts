import { crossOriginRejected, fail, forbiddenOrigin, handleError, json, requireAuth } from '@/lib/http'
import { deleteExportTemplate } from '@/lib/repo'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function DELETE(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const removed = deleteExportTemplate(auth.company.id, id)
    if (!removed) return fail('Template not found.', 404)
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
