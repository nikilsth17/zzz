import { crossOriginRejected, fail, forbiddenOrigin, handleError, json, requireAuth } from '@/lib/http'
import { getInvoice, logExtraction, updateInvoice } from '@/lib/repo'
import { enqueueInvoiceJob } from '@/lib/pipeline/queue'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(req: Request, { params }: RouteContext) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const { id } = await params
    const invoice = getInvoice(id, auth.company.id)
    if (!invoice) return fail('Invoice not found.', 404)
    if (invoice.status === 'PROCESSING' || invoice.status === 'UPLOADED') {
      return fail('This invoice is already being processed.', 409)
    }
    logExtraction({
      invoiceId: invoice.id,
      companyId: auth.company.id,
      action: 'reprocess',
      details: { requested_by: auth.user.email, previous_status: invoice.status },
      createdBy: auth.user.id,
    })
    updateInvoice(invoice.id, auth.company.id, { approved_at: null, approved_by: null })
    const job = enqueueInvoiceJob(invoice.id)
    return json({ status: 'PROCESSING', job_id: job.jobId }, 202)
  } catch (error) {
    return handleError(error)
  }
}
