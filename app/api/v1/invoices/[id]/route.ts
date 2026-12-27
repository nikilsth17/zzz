import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { getInvoiceView, updateInvoiceFromInput } from '@/lib/invoices'
import { deleteInvoice } from '@/lib/repo'
import { invoiceUpdateSchema } from '@/lib/schemas'
import { deleteUpload } from '@/lib/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: RouteContext) {
  try {
    const auth = await requireAuth()
    const { id } = await params
    const view = getInvoiceView(auth.company.id, id, true)
    if (!view) return fail('Invoice not found.', 404)
    return json({ invoice: view })
  } catch (error) {
    return handleError(error)
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const input = await parseJson(req, invoiceUpdateSchema)
    const invoice = updateInvoiceFromInput(auth, id, input)
    return json({ invoice })
  } catch (error) {
    return handleError(error)
  }
}

export async function DELETE(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const existing = getInvoiceView(auth.company.id, id)
    if (!existing) return fail('Invoice not found.', 404)
    if (existing.status === 'PROCESSING' || existing.status === 'UPLOADED') {
      return fail('Wait for processing to finish before deleting this invoice.', 409)
    }
    const removed = deleteInvoice(id, auth.company.id)
    if (removed) deleteUpload(removed.stored_name)
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
