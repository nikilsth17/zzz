import { fail, handleError, requireAuth } from '@/lib/http'
import { getInvoice } from '@/lib/repo'
import { readUpload } from '@/lib/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

/**
 * Serves the original bill only to an authenticated member of the owning
 * company. Files are never placed in a public directory.
 */
export async function GET(_req: Request, { params }: RouteContext) {
  try {
    const auth = await requireAuth()
    const { id } = await params
    const invoice = getInvoice(id, auth.company.id)
    if (!invoice) return fail('Invoice not found.', 404)

    let buffer: Buffer
    try {
      buffer = readUpload(invoice.stored_name)
    } catch {
      return fail('The stored file is missing for this invoice.', 410)
    }

    return new Response(buffer as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': invoice.file_mime,
        'Content-Length': String(buffer.length),
        'Content-Disposition': `inline; filename="${invoice.original_file_name.replace(/["\\\r\n]/g, '_')}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return handleError(error)
  }
}
