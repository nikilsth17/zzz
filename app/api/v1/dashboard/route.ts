import { handleError, json, requireAuth } from '@/lib/http'
import { toInvoiceSummary } from '@/lib/invoices'
import { fromMinor } from '@/lib/money'
import { getDashboardData } from '@/lib/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requireAuth()
    const data = getDashboardData(auth.company.id)
    return json({
      counts: data.counts,
      total_invoices: data.totalInvoices,
      in_progress: data.counts.UPLOADED + data.counts.PROCESSING,
      monthly: data.monthly.map((m) => ({
        month: m.month,
        total: fromMinor(m.totalMinor),
        count: m.count,
      })),
      recent: data.recent.map((invoice) => toInvoiceSummary(invoice)),
      approved_value: fromMinor(data.approvedValueMinor),
      pending_value: fromMinor(data.pendingValueMinor),
      failed_jobs: data.failedJobs,
      currency: auth.company.currency,
    })
  } catch (error) {
    return handleError(error)
  }
}
