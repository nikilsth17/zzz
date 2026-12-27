import { crossOriginRejected, forbiddenOrigin, handleError, json, requireAuth } from '@/lib/http'
import { approveInvoice } from '@/lib/invoices'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const invoice = approveInvoice(auth, id)
    return json({ invoice })
  } catch (error) {
    return handleError(error)
  }
}
