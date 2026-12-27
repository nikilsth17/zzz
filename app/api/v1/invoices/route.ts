import { handleError, json, requireAuth } from '@/lib/http'
import { toInvoiceSummary } from '@/lib/invoices'
import { listInvoices } from '@/lib/repo'
import { invoiceListQuerySchema } from '@/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const auth = await requireAuth()
    const url = new URL(req.url)
    const query = invoiceListQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const result = listInvoices(auth.company.id, {
      search: query.search,
      status: query.status,
      supplierId: query.supplier_id,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit ?? 20,
    })
    return json({
      data: result.rows.map((row) => ({ ...toInvoiceSummary(row), item_count: row.item_count })),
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
