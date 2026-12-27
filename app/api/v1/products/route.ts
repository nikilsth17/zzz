import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  requireAuth,
} from '@/lib/http'
import { listProducts, upsertProduct } from '@/lib/repo'
import { productSchema } from '@/lib/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const auth = await requireAuth()
    const search = new URL(req.url).searchParams.get('search')?.trim() || undefined
    return json({ data: listProducts(auth.company.id, search) })
  } catch (error) {
    return handleError(error)
  }
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const input = await parseJson(req, productSchema)
    const exists = listProducts(auth.company.id).some(
      (product) => product.name.toLowerCase() === input.name.toLowerCase(),
    )
    if (exists) return fail('A product with this name already exists.', 409)
    const product = upsertProduct(auth.company.id, input)
    return json({ product }, 201)
  } catch (error) {
    return handleError(error)
  }
}
