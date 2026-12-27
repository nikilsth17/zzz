import { z } from 'zod'
import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  rateLimit,
  requireAuth,
  tooManyRequests,
} from '@/lib/http'
import { ingestSampleBill } from '@/lib/intake'
import { SAMPLE_BILLS } from '@/lib/samples'

export const runtime = 'nodejs'

const sampleSchema = z.object({
  sample_id: z.string().min(1).max(80),
})

export async function GET() {
  return json({ data: SAMPLE_BILLS })
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const limit = rateLimit(`sample:${auth.user.id}`, 30, 10 * 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)
    const input = await parseJson(req, sampleSchema)
    const result = ingestSampleBill({
      companyId: auth.company.id,
      userId: auth.user.id,
      currency: auth.company.currency,
      sampleId: input.sample_id,
    })
    if (!result) return fail('Unknown sample bill.', 404)
    return json(
      { invoice: { id: result.invoice.id, file_name: result.invoice.original_file_name, status: result.invoice.status } },
      201,
    )
  } catch (error) {
    return handleError(error)
  }
}
