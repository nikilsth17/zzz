import path from 'node:path'
import { createInvoice } from './repo'
import type { InvoiceRecord } from './types'
import { enqueueInvoiceJob } from './pipeline/queue'
import { detectMime, saveUpload, type SupportedMime } from './storage'
import { sampleBillBuffer, getSampleBill } from './samples'

export interface IngestResult {
  invoice: InvoiceRecord
  mime: SupportedMime
}

/** Stores an uploaded file and queues it for OCR / parsing. */
export function ingestBuffer(input: {
  companyId: string
  userId: string | null
  currency: string
  originalFileName: string
  buffer: Buffer
}): IngestResult {
  const mime = detectMime(input.buffer)
  if (!mime) throw new Error('Unsupported file type. Upload a PDF, PNG or JPG file.')
  const safeName = path.basename(input.originalFileName || 'upload').replace(/[^\w.\- ()]/g, '_').slice(0, 180) || 'upload'
  const saved = saveUpload(input.companyId, input.buffer, mime)
  const invoice = createInvoice({
    companyId: input.companyId,
    userId: input.userId,
    originalFileName: safeName,
    storedName: saved.storedName,
    mime,
    size: saved.size,
    currency: input.currency,
  })
  enqueueInvoiceJob(invoice.id)
  return { invoice, mime }
}

export function ingestSampleBill(input: {
  companyId: string
  userId: string | null
  currency: string
  sampleId: string
}): IngestResult | null {
  const sample = getSampleBill(input.sampleId)
  if (!sample) return null
  const buffer = sampleBillBuffer(sample.id)
  return ingestBuffer({
    companyId: input.companyId,
    userId: input.userId,
    currency: input.currency,
    originalFileName: sample.id,
    buffer,
  })
}
