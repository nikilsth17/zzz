'use client'

import { ArrowRight, CircleAlert, FileText, Image as ImageIcon, Loader2, ScanLine, UploadCloud } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api, apiForm, ClientError, swrFetcher } from '@/lib/client'
import { formatBytes, formatDate, formatMoney } from '@/lib/format'
import type { InvoiceSummary } from '@/lib/types'
import { cn } from '@/lib/utils'

interface SampleBill {
  id: string
  label: string
  supplier: string
  note: string
  mime: string
}

interface UploadFeedback {
  name: string
  size: number
  state: 'uploading' | 'done' | 'error'
  message?: string
  invoiceId?: string
}

const MAX_BYTES = 8 * 1024 * 1024
const ACCEPTED = ['application/pdf', 'image/png', 'image/jpeg']

export function UploadClient() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [feedback, setFeedback] = useState<UploadFeedback[]>([])
  const [pendingSample, setPendingSample] = useState<string | null>(null)

  const {
    data: invoicesData,
    mutate: mutateInvoices,
  } = useSWR<{ data: InvoiceSummary[] }>('/api/v1/invoices?limit=8', swrFetcher, {
    refreshInterval: (latest) =>
      latest?.data.some((invoice) => invoice.status === 'PROCESSING' || invoice.status === 'UPLOADED') ? 2000 : 0,
    keepPreviousData: true,
  })
  const { data: samplesData, isLoading: samplesLoading } = useSWR<{ data: SampleBill[] }>('/api/v1/invoices/sample', swrFetcher)
  const invoices = invoicesData?.data ?? []
  const samples = samplesData?.data ?? []

  async function uploadFiles(fileList: File[]) {
    if (fileList.length === 0 || uploading) return
    if (fileList.length > 10) {
      toast.error('Upload up to 10 bills at a time.')
      return
    }
    const localRejects: UploadFeedback[] = []
    const accepted: File[] = []
    for (const file of fileList) {
      if (file.size > MAX_BYTES) {
        localRejects.push({ name: file.name, size: file.size, state: 'error', message: 'Larger than 8 MB.' })
      } else if (file.size === 0) {
        localRejects.push({ name: file.name, size: file.size, state: 'error', message: 'File is empty.' })
      } else if (file.type && !ACCEPTED.includes(file.type)) {
        localRejects.push({ name: file.name, size: file.size, state: 'error', message: 'Only PDF, PNG or JPG.' })
      } else {
        accepted.push(file)
      }
    }

    if (accepted.length === 0) {
      setFeedback(localRejects)
      toast.error('None of those files could be queued.')
      return
    }

    setUploading(true)
    setFeedback([
      ...accepted.map((file) => ({ name: file.name, size: file.size, state: 'uploading' as const })),
      ...localRejects,
    ])

    const form = new FormData()
    accepted.forEach((file) => form.append('files', file))

    try {
      const result = await apiForm<{
        invoices: Array<{ id: string; file_name: string; status: string }>
        rejected: Array<{ file_name: string; reason: string }>
      }>('/api/v1/invoices/upload', form)

      const uploaded = new Map(result.invoices.map((invoice) => [invoice.file_name, invoice]))
      setFeedback([
        ...accepted.map((file) => {
          const match = uploaded.get(file.name)
          return match
            ? ({ name: file.name, size: file.size, state: 'done', invoiceId: match.id } as UploadFeedback)
            : ({ name: file.name, size: file.size, state: 'error', message: 'Not accepted.' } as UploadFeedback)
        }),
        ...result.rejected.map((reject) => ({
          name: reject.file_name,
          size: 0,
          state: 'error' as const,
          message: reject.reason,
        })),
        ...localRejects,
      ])
      toast.success(`${result.invoices.length} bill${result.invoices.length === 1 ? '' : 's'} queued for reading.`)
      await mutateInvoices()
    } catch (error) {
      const message = error instanceof ClientError ? error.message : 'Upload failed. Please try again.'
      setFeedback([
        ...accepted.map((file) => ({ name: file.name, size: file.size, state: 'error' as const, message })),
        ...localRejects,
      ])
      toast.error(message)
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    const files = Array.from(event.dataTransfer.files ?? [])
    void uploadFiles(files)
  }

  async function processSample(sampleId: string) {
    setPendingSample(sampleId)
    try {
      await api('/api/v1/invoices/sample', { method: 'POST', body: JSON.stringify({ sample_id: sampleId }) })
      toast.success('Sample bill queued — reading takes a few seconds.')
      await mutateInvoices()
    } catch (error) {
      toast.error(error instanceof ClientError ? error.message : 'Could not queue the sample bill.')
    } finally {
      setPendingSample(null)
    }
  }

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Intake"
        title="Add purchase bills"
        description="Upload PDF, PNG or JPG bills up to 8 MB each. Each file is read by OCR, parsed, and checked before it reaches your review queue."
        actions={
          <Button nativeButton={false} variant="outline" render={<Link href="/invoices" />} className="h-9 px-3.5 text-[13px]">
            View all invoices
          </Button>
        }
      />

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node)) return
            setDragging(false)
          }}
          onDrop={onDrop}
          className={cn(
            'relative flex flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors sm:py-14',
            dragging ? 'border-primary bg-accent/60' : 'border-border bg-background/50',
          )}
        >
          {uploading ? <span className="scan-line" aria-hidden="true" /> : null}
          <span
            className={cn(
              'mb-4 flex size-14 items-center justify-center rounded-full border transition-colors',
              dragging ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-primary',
            )}
          >
            {uploading ? (
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            ) : (
              <ScanLine className="size-6" aria-hidden="true" />
            )}
          </span>
          <h2 className="display text-xl leading-tight text-balance">
            {uploading ? 'Uploading and queuing…' : dragging ? 'Drop to add these bills' : 'Drop bills here to scan them in'}
          </h2>
          <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
            PDF, PNG or JPG · up to 10 bills per batch · 8 MB each. Originals are stored privately and can be
            previewed side by side with the extracted data.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="h-10 px-4 text-sm"
            >
              <UploadCloud className="size-4" aria-hidden="true" />
              Choose files
            </Button>
            <span className="text-[12.5px] text-muted-foreground">or drag and drop</span>
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            className="sr-only"
            aria-label="Choose bill files to upload"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              void uploadFiles(files)
            }}
          />
        </div>

        {feedback.length > 0 ? (
          <ul className="mt-4 space-y-2" aria-live="polite">
            {feedback.map((entry, index) => (
              <li
                key={`${entry.name}-${index}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3.5 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{entry.name}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      {entry.state === 'uploading'
                        ? 'Uploading…'
                        : entry.state === 'done'
                          ? `${formatBytes(entry.size)} · queued for OCR`
                          : (entry.message ?? 'Could not be uploaded.')}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  {entry.state === 'done' && entry.invoiceId ? (
                    <Link
                      href={`/invoices/${entry.invoiceId}`}
                      className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline"
                    >
                      Open
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  ) : entry.state === 'error' ? (
                    <CircleAlert className="size-4 text-destructive" aria-label="Rejected" />
                  ) : (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Uploading" />
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="min-w-0 rounded-xl border border-border bg-card">
          <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-4">
            <h2 className="display text-lg leading-tight">Recent uploads</h2>
            <Link href="/invoices" className="inline-flex items-center gap-1 text-[12.5px] text-primary hover:underline">
              All invoices
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          {!invoicesData ? (
            <div className="space-y-2 px-5 pb-5">
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
            </div>
          ) : invoices.length === 0 ? (
            <p className="border-t border-border px-5 py-8 text-center text-[13px] text-muted-foreground">
              Nothing uploaded yet. Your bills will appear here the moment they are queued.
            </p>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {invoices.map((invoice) => (
                <li key={invoice.id}>
                  <Link
                    href={`/invoices/${invoice.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium">
                        {invoice.supplier_name ?? invoice.original_file_name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                        {invoice.invoice_number ?? 'Number pending'} ·{' '}
                        {formatDate(invoice.invoice_date ?? invoice.created_at)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="hidden text-[13px] tabular-nums sm:block">
                        {invoice.grand_total > 0 ? formatMoney(invoice.grand_total, invoice.currency) : '—'}
                      </span>
                      <StatusBadge status={invoice.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-xl border border-border bg-card p-5 sm:p-6">
          <div className="mb-1 flex items-center gap-2">
            <h2 className="display text-lg leading-tight">No bill handy?</h2>
          </div>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            Queue a sample bill and watch it go through the real OCR and validation pipeline.
          </p>
          {samplesLoading ? (
            <div className="mt-4 space-y-2">
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {samples.map((sample) => {
                const isPdf = sample.mime === 'application/pdf'
                return (
                  <li
                    key={sample.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-border bg-background/60 p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[13px] font-medium">
                        {isPdf ? (
                          <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <span className="truncate">{sample.label}</span>
                      </p>
                      <p className="mt-1 text-[12px] leading-snug text-muted-foreground">{sample.note}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pendingSample !== null}
                      onClick={() => processSample(sample.id)}
                      className="shrink-0"
                    >
                      {pendingSample === sample.id ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      Process
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
