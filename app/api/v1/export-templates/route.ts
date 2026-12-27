import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { createExportTemplate, listExportTemplates } from '@/lib/repo'
import { templateSchema } from '@/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requireAuth()
    return json({ data: listExportTemplates(auth.company.id) })
  } catch (error) {
    return handleError(error)
  }
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const input = await parseJson(req, templateSchema)
    const existing = listExportTemplates(auth.company.id).find(
      (template) => template.name.toLowerCase() === input.name.toLowerCase(),
    )
    if (existing) return fail('A template with this name already exists.', 409)
    const template = createExportTemplate(auth.company.id, input.name, input.format, input.config)
    return json({ template }, 201)
  } catch (error) {
    return handleError(error)
  }
}
