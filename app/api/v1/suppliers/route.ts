import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { listSuppliers, upsertSupplier } from '@/lib/repo'
import { supplierSchema } from '@/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const auth = await requireAuth()
    const search = new URL(req.url).searchParams.get('search')?.trim() || undefined
    return json({ data: listSuppliers(auth.company.id, search) })
  } catch (error) {
    return handleError(error)
  }
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const input = await parseJson(req, supplierSchema)
    const exists = listSuppliers(auth.company.id).some(
      (supplier) => supplier.name.toLowerCase() === input.name.toLowerCase(),
    )
    if (exists) return fail('A supplier with this name already exists.', 409)
    const supplier = upsertSupplier(auth.company.id, input)
    return json({ supplier }, 201)
  } catch (error) {
    return handleError(error)
  }
}
