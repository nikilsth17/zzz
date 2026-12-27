import { all, get, run } from '../db'
import {
  createProcessingJob,
  latestJobForInvoice,
  setInvoiceStatus,
  updateProcessingJob,
  type JobRecord,
} from '../repo'
import { runInvoiceProcessing } from './process'

/**
 * In-process replacement for a BullMQ worker: one FIFO queue, configurable
 * concurrency, retry with exponential backoff, durable job rows in the
 * database so a restart can recover unfinished invoices.
 */

const MAX_ATTEMPTS = 3
const BACKOFF_BASE_MS = 1500
const CONCURRENCY = 1

interface QueueTask {
  invoiceId: string
  jobRowId: string
  attempt: number
  notBefore: number
}

interface QueueState {
  pending: QueueTask[]
  activeInvoiceIds: Set<string>
  activeWorkers: number
  scheduledRetry: ReturnType<typeof setTimeout> | null
}

declare global {
  // eslint-disable-next-line no-var
  var __psInvoiceQueue: QueueState | undefined
}

function state(): QueueState {
  if (!globalThis.__psInvoiceQueue) {
    globalThis.__psInvoiceQueue = {
      pending: [],
      activeInvoiceIds: new Set(),
      activeWorkers: 0,
      scheduledRetry: null,
    }
  }
  return globalThis.__psInvoiceQueue
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function enqueueInvoiceJob(invoiceId: string): { jobId: string; jobRowId: string } {
  const s = state()
  if (s.activeInvoiceIds.has(invoiceId) || s.pending.some((task) => task.invoiceId === invoiceId)) {
    const latest = latestJobForInvoice(invoiceId)
    if (latest) return { jobId: latest.job_id, jobRowId: latest.id }
  }
  // One job id per invoice prevents duplicate processing of the same upload.
  const jobId = `invoice-processing:${invoiceId}`
  const job = createProcessingJob(invoiceId, jobId)
  s.pending.push({ invoiceId, jobRowId: job.id, attempt: 1, notBefore: 0 })
  setInvoiceStatus(invoiceId, 'PROCESSING')
  void drain()
  return { jobId, jobRowId: job.id }
}

async function drain(): Promise<void> {
  const s = state()
  while (s.activeWorkers < CONCURRENCY && s.pending.length > 0) {
    const next = s.pending[0]
    if (next.notBefore > Date.now()) {
      if (!s.scheduledRetry) {
        const delay = Math.max(100, next.notBefore - Date.now())
        s.scheduledRetry = setTimeout(() => {
          s.scheduledRetry = null
          void drain()
        }, delay)
      }
      return
    }
    s.pending.shift()
    s.activeWorkers += 1
    s.activeInvoiceIds.add(next.invoiceId)
    void runTask(next).finally(() => {
      s.activeWorkers -= 1
      s.activeInvoiceIds.delete(next.invoiceId)
      void drain()
    })
  }
}

async function runTask(task: QueueTask): Promise<void> {
  const startedAt = new Date().toISOString()
  updateProcessingJob(task.jobRowId, {
    status: 'ACTIVE',
    attempts: task.attempt,
    started_at: startedAt,
    error_message: null,
  })
  try {
    await runInvoiceProcessing(task.invoiceId)
    updateProcessingJob(task.jobRowId, {
      status: 'COMPLETED',
      completed_at: new Date().toISOString(),
      error_message: null,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown processing error'
    console.error('[v0] Invoice processing failed:', task.invoiceId, message)
    if (task.attempt < MAX_ATTEMPTS) {
      updateProcessingJob(task.jobRowId, { status: 'QUEUED', error_message: message })
      state().pending.push({
        ...task,
        attempt: task.attempt + 1,
        notBefore: Date.now() + BACKOFF_BASE_MS * Math.pow(2, task.attempt - 1),
      })
    } else {
      updateProcessingJob(task.jobRowId, {
        status: 'FAILED',
        error_message: message,
        completed_at: new Date().toISOString(),
      })
      setInvoiceStatus(task.invoiceId, 'FAILED', `Processing failed: ${message}`)
    }
  }
}

/**
 * Called once when the server boots: re-queues invoices that were left
 * mid-flight by a restart, and uploads that never received a job.
 */
export function recoverPendingJobs(): void {
  const s = state()
  try {
    const unfinished = all<JobRecord>(
      `SELECT j.* FROM invoice_processing_jobs j
       WHERE j.status IN ('QUEUED', 'ACTIVE')
       ORDER BY j.created_at ASC`,
    )
    for (const job of unfinished) {
      if (s.activeInvoiceIds.has(job.invoice_id) || s.pending.some((t) => t.invoiceId === job.invoice_id)) continue
      s.pending.push({ invoiceId: job.invoice_id, jobRowId: job.id, attempt: job.attempts + 1, notBefore: 0 })
    }
    const orphaned = all<{ id: string }>(
      `SELECT i.id FROM invoices i
       WHERE i.status = 'UPLOADED'
         AND NOT EXISTS (SELECT 1 FROM invoice_processing_jobs j WHERE j.invoice_id = i.id)`,
    )
    for (const invoice of orphaned) {
      const job = createProcessingJob(invoice.id, `invoice-processing:${invoice.id}`)
      s.pending.push({ invoiceId: invoice.id, jobRowId: job.id, attempt: 1, notBefore: 0 })
    }
    if (s.pending.length > 0) {
      console.log('[v0] Recovered pending invoice jobs:', s.pending.length)
      void drain()
    }
  } catch (error) {
    console.error('[v0] Could not recover pending jobs:', error)
  }
}

export function latestJob(invoiceId: string): JobRecord | undefined {
  return get<JobRecord>(
    `SELECT * FROM invoice_processing_jobs WHERE invoice_id = ? ORDER BY created_at DESC LIMIT 1`,
    invoiceId,
  )
}
