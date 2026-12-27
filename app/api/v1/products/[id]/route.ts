import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { deleteProduct, updateProduct } from '@/lib/repo'
import { productSchema } from '@/lib/schemas'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const input = await parseJson(req, productSchema.partial())
    const product = updateProduct(auth.company.id, id, input)
    if (!product) return fail('Product not found.', 404)
    return json({ product })
  } catch (error) {
    return handleError(error)
  }
}

export async function DELETE(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const removed = deleteProduct(auth.company.id, id)
    if (!removed) return fail('Product not found.', 404)
    return json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
