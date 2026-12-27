import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  rateLimit,
  requireAuth,
  tooManyRequests,
} from '@/lib/http'
import { ingestBuffer } from '@/lib/intake'
import { detectMime, MAX_UPLOAD_BYTES } from '@/lib/storage'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_FILES_PER_REQUEST = 10

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const limit = rateLimit(`upload:${auth.user.id}`, 60, 10 * 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)

    let form: FormData
    try {
      form = await req.formData()
    } catch {
      return fail('Upload must be sent as multipart form data.', 400)
    }
    const files = form.getAll('files').filter((entry): entry is File => entry instanceof File)
    if (files.length === 0) return fail('Choose at least one bill to upload.', 400)
    if (files.length > MAX_FILES_PER_REQUEST) {
      return fail(`Upload up to ${MAX_FILES_PER_REQUEST} bills per batch.`, 400)
    }

    const accepted: Array<{ id: string; file_name: string; status: string }> = []
    const rejected: Array<{ file_name: string; reason: string }> = []

    for (const file of files) {
      const name = file.name || 'upload'
      if (file.size === 0) {
        rejected.push({ file_name: name, reason: 'File is empty.' })
        continue
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        rejected.push({ file_name: name, reason: `File is larger than ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.` })
        continue
      }
      const buffer = Buffer.from(await file.arrayBuffer())
      const mime = detectMime(buffer)
      if (!mime) {
        rejected.push({ file_name: name, reason: 'Only PDF, PNG and JPG bills are supported.' })
        continue
      }
      const { invoice } = ingestBuffer({
        companyId: auth.company.id,
        userId: auth.user.id,
        currency: auth.company.currency,
        originalFileName: name,
        buffer,
      })
      accepted.push({ id: invoice.id, file_name: invoice.original_file_name, status: invoice.status })
    }

    if (accepted.length === 0) {
      return fail('None of the selected files could be accepted.', 422, { rejected })
    }
    return json({ invoices: accepted, rejected }, 201)
  } catch (error) {
    return handleError(error)
  }
}

export async function GET() {
  return fail('Use POST with multipart form data to upload bills.', 405)
}
