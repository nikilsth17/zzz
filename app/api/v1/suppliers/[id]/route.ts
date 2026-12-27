import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { deleteSupplier, listSuppliers, updateSupplier } from '@/lib/repo'
import { supplierSchema } from '@/lib/schemas'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const input = await parseJson(req, supplierSchema.partial())
    const supplier = updateSupplier(auth.company.id, id, input)
    if (!supplier) return fail('Supplier not found.', 404)
    return json({ supplier })
  } catch (error) {
    return handleError(error)
  }
}

export async function DELETE(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const existing = listSuppliers(auth.company.id).find((supplier) => supplier.id === id)
    if (!existing) return fail('Supplier not found.', 404)
    if ((existing.invoice_count ?? 0) > 0) {
      return fail('This supplier is linked to invoices. Reassign those invoices before deleting.', 409)
    }
    deleteSupplier(auth.company.id, id)
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
