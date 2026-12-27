import { extractApiKey, fail, handleError, json, rateLimit, tooManyRequests } from '@/lib/http'
import { buildStandardDocument } from '@/lib/documents/standard'
import { getInvoice, resolveApiKey } from '@/lib/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(req: Request, { params }: RouteContext) {
  try {
    const key = extractApiKey(req)
    if (!key) {
      return fail('Provide an API key with "Authorization: Bearer <key>" or "X-API-Key: <key>".', 401)
    }
    const resolved = resolveApiKey(key)
    if (!resolved) return fail('The API key is invalid or has been revoked.', 401)

    const limit = rateLimit(`api:${resolved.keyId}`, 120, 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)

    const { id } = await params
    const invoice = getInvoice(id, resolved.companyId)
    if (!invoice || invoice.status !== 'APPROVED') {
      return fail('Approved purchase not found.', 404)
    }
    return json({ data: { id: invoice.id, ...buildStandardDocument(invoice) } })
  } catch (error) {
    return handleError(error)
  }
}
