import { get } from '@/lib/db'
import { extractApiKey, fail, handleError, json, rateLimit, tooManyRequests } from '@/lib/http'
import { buildStandardDocument } from '@/lib/documents/standard'
import { getInvoiceItems, listInvoices, resolveApiKey } from '@/lib/repo'
import { integrationPurchaseQuerySchema } from '@/lib/schemas'
import type { InvoiceWithItems } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const key = extractApiKey(req)
    if (!key) {
      return fail('Provide an API key with "Authorization: Bearer <key>" or "X-API-Key: <key>".', 401)
    }
    const resolved = resolveApiKey(key)
    if (!resolved) return fail('The API key is invalid or has been revoked.', 401)

    const limit = rateLimit(`api:${resolved.keyId}`, 120, 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)

    const url = new URL(req.url)
    const query = integrationPurchaseQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const status = query.status ?? 'APPROVED'

    const result = listInvoices(resolved.companyId, {
      status,
      supplierId: query.supplier_id,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit ?? 20,
    })

    const data = result.rows.map((row) => {
      const invoice = get<InvoiceWithItems>(`SELECT * FROM invoices WHERE id = ? AND company_id = ?`, row.id, resolved.companyId)
      return {
        id: row.id,
        ...buildStandardDocument({ ...invoice!, items: getInvoiceItems(row.id) }),
      }
    })

    return json({
      data,
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        pages: Math.max(1, Math.ceil(result.total / result.limit)),
      },
    })
  } catch (error) {
    return handleError(error)
  }
}
