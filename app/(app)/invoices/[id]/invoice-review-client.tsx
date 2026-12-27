'use client'

import {
  ArrowLeft,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ScanLine,
  Trash2,
  TriangleAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ScanFrame } from '@/components/scan-frame'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ClientError, downloadFromPost, swrFetcher } from '@/lib/client'
import { CURRENCIES, formatBytes, formatDate, formatDateTime, formatMoney } from '@/lib/format'
import type { ExtractionLogView, InvoiceView } from '@/lib/invoices'
import type { ExportFormat, ValidationIssue } from '@/lib/types'
import { cn } from '@/lib/utils'

interface ItemRow {
  key: string
  product_id: string | null
  product_name: string
  quantity: string
  unit: string
  unit_price: string
  discount: string
  tax_rate: string
}

interface FormState {
  invoice_number: string
  invoice_date: string
  supplier_name: string
  supplier_tax_number: string
  currency: string
  subtotal: string
  discount_total: string
  tax_total: string
  grand_total: string
  items: ItemRow[]
}

const INPUT_CLASS =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60'

const CELL_INPUT_CLASS =
  'h-8 w-full rounded-md border border-input bg-background px-2 text-[12.5px] tabular-nums outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

const ACTION_LABELS: Record<string, string> = {
  extract: 'Text extracted from the document',
  parse: 'Fields and line items parsed',
  edit: 'Details corrected by a reviewer',
  approve: 'Invoice approved',
  reprocess: 'Reprocessing requested',
}

function rowKey(): string {
  return Math.random().toString(36).slice(2, 10)
}

function formFromInvoice(invoice: InvoiceView): FormState {
  return {
    invoice_number: invoice.invoice_number ?? '',
    invoice_date: invoice.invoice_date ?? '',
    supplier_name: invoice.supplier.name ?? '',
    supplier_tax_number: invoice.supplier.tax_number ?? '',
    currency: invoice.currency,
    subtotal: invoice.subtotal.toFixed(2),
    discount_total: invoice.discount_total.toFixed(2),
    tax_total: invoice.tax_total.toFixed(2),
    grand_total: invoice.grand_total.toFixed(2),
    items: invoice.items.map((item, index) => ({
      key: `${item.id}-${index}-${rowKey()}`,
      product_id: item.product_id,
      product_name: item.product_name,
      quantity: String(item.quantity),
      unit: item.unit ?? '',
      unit_price: item.unit_price.toFixed(2),
      discount: item.discount.toFixed(2),
      tax_rate: String(item.tax_rate),
    })),
  }
}

function computedLine(row: ItemRow) {
  const quantity = Number(row.quantity) || 0
  const unitPrice = Number(row.unit_price) || 0
  const discount = Number(row.discount) || 0
  const taxRate = Number(row.tax_rate) || 0
  const net = Math.max(0, quantity * unitPrice - discount)
  const tax = (net * taxRate) / 100
  return { net, tax, total: net + tax }
}

function snapshot(invoice: InvoiceView) {
  const raw = invoice.logs?.find((log) => log.raw_text)
  return { rawText: raw?.raw_text ?? null }
}

function ProcessingView({ invoice }: { invoice: InvoiceView }) {
  return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[0.95fr_1.05fr]">
      <section className="rounded-xl border border-border bg-card p-4">
        <p className="mb-3 flex items-center gap-2 text-[13px] font-medium">
          <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
          {invoice.file.name}
        </p>
        <ScanFrame>
          <div className="overflow-hidden rounded-md border border-border bg-muted/40">
            {invoice.file.mime === 'application/pdf' ? (
              <iframe
                src={`/api/v1/invoices/${invoice.id}/file#view=FitH`}
                title="Original bill document"
                className="h-[520px] w-full bg-white"
              />
            ) : (
              <div className="flex max-h-[520px] justify-center overflow-auto p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/v1/invoices/${invoice.id}/file`} alt="Original bill" className="h-auto max-w-full rounded-sm shadow" />
              </div>
            )}
          </div>
        </ScanFrame>
      </section>
      <section className="relative flex min-h-[340px] flex-col justify-center overflow-hidden rounded-xl border border-border bg-card p-6">
        <span className="scan-line" aria-hidden="true" />
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Reading the bill</p>
        <h2 className="display mt-2 text-2xl leading-tight text-balance">Extracting supplier, items, tax and totals…</h2>
        <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
          The page is being preprocessed, OCR or Gemini is reading the layout, and the fields are being validated. This usually takes a few seconds — the
          review screen opens by itself.
        </p>
        <ul className="mt-6 space-y-2 text-[13px] text-muted-foreground">
          {['Preprocess and classify the document', 'Read text with OCR or Gemini Vision', 'Parse fields and check arithmetic'].map(
            (step, index) => (
              <li key={step} className="flex items-center gap-2.5">
                {index === 0 ? (
                  <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                ) : (
                  <span className="size-1.5 rounded-full bg-border" aria-hidden="true" />
                )}
                {step}
              </li>
            ),
          )}
        </ul>
      </section>
    </div>
  )
}

function IssueBanner({ issues, status, approvedAt }: { issues: ValidationIssue[]; status: string; approvedAt: string | null }) {
  const blocking = issues.filter((issue) => issue.severity === 'blocking')
  const warnings = issues.filter((issue) => issue.severity === 'warning')

  if (issues.length === 0) {
    if (status === 'APPROVED') {
      return (
        <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-accent/70 px-4 py-3 text-[13px] text-accent-foreground">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Approved on {formatDateTime(approvedAt)}. This bill is included in exports and integration results.
            Editing it sends it back through review.
          </p>
        </div>
      )
    }
    return (
      <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-accent/60 px-4 py-3 text-[13px] text-accent-foreground">
        <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          All checks passed — totals agree with the line items and no duplicate was found. Give the fields a last
          look, then approve.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
      <div className="flex items-start gap-3">
        {blocking.length > 0 ? (
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        ) : (
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">
            {blocking.length > 0
              ? `${blocking.length} blocking issue${blocking.length === 1 ? '' : 's'} to resolve before approval`
              : `${warnings.length} thing${warnings.length === 1 ? '' : 's'} worth checking`}
          </p>
          <ul className="mt-2 space-y-1.5">
            {[...blocking, ...warnings].map((issue, index) => (
              <li key={`${issue.code}-${index}`} className="flex gap-2 text-[12.5px] leading-relaxed text-foreground/85">
                <span
                  className={cn(
                    'mt-1.5 size-1.5 shrink-0 rounded-full',
                    issue.severity === 'blocking' ? 'bg-destructive' : 'bg-destructive/50',
                  )}
                  aria-hidden="true"
                />
                <span>
                  <span className="font-medium">{issue.severity === 'blocking' ? 'Required: ' : 'Check: '}</span>
                  {issue.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

function ActivityCard({ invoice, rawText }: { invoice: InvoiceView; rawText: string | null }) {
  const logs: ExtractionLogView[] = invoice.logs ?? []
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="display text-base leading-tight">Activity</h2>
      {logs.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-muted-foreground">No activity has been recorded yet.</p>
      ) : (
        <ol className="mt-3 space-y-3 border-l border-border pl-4">
          {logs.map((log) => (
            <li key={log.id} className="relative">
              <span className="absolute top-1.5 -left-[21px] size-2 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
              <p className="text-[12.5px] font-medium">{ACTION_LABELS[log.action] ?? log.action}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <Clock className="size-3" aria-hidden="true" />
                {formatDateTime(log.created_at)}
              </p>
            </li>
          ))}
        </ol>
      )}
      {(() => {
        const extractLog = logs.find((log) => log.action === 'extract' && log.raw_output)
        const diagnostics = extractLog?.raw_output as Record<string, any> | undefined
        const gemini = diagnostics?.gemini as Record<string, any> | undefined
        const conflicts = Array.isArray(diagnostics?.conflicts) ? diagnostics.conflicts as Array<{ field: string; vision: unknown; ocr: unknown }> : []
        if (!diagnostics) return null
        return (
          <div className="mt-4 space-y-2 rounded-lg border border-border bg-background/60 p-3">
            <p className="text-[12.5px] font-medium">Extraction diagnostics</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
              <dt>Classification</dt><dd className="text-right text-foreground">{String(diagnostics.classification ?? 'UNKNOWN')}</dd>
              <dt>Engine</dt><dd className="text-right text-foreground">{String(diagnostics.selectedEngine ?? 'OCR_DETERMINISTIC')}</dd>
              <dt>Gemini</dt><dd className="text-right text-foreground">{gemini?.skipped ? 'Skipped' : gemini?.success ? 'Succeeded' : gemini?.error?.code ?? 'Not used'}</dd>
              {typeof gemini?.model === 'string' ? <><dt>Model</dt><dd className="truncate text-right text-foreground">{gemini.model}</dd></> : null}
            </dl>
            {conflicts.length > 0 ? (
              <p className="border-t border-border pt-2 text-[11.5px] text-amber-700">
                {conflicts.length} OCR/Gemini conflict{conflicts.length === 1 ? '' : 's'} require review.
              </p>
            ) : null}
          </div>
        )
      })()}
      {rawText ? (
        <details className="mt-4 rounded-lg border border-border bg-background/60">
          <summary className="cursor-pointer px-3 py-2.5 text-[12.5px] font-medium select-none">
            Raw OCR text
          </summary>
          <pre className="max-h-64 overflow-auto border-t border-border px-3 py-3 text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {rawText}
          </pre>
        </details>
      ) : null}
    </section>
  )
}

export function InvoiceReviewClient({ invoiceId }: { invoiceId: string }) {
  const router = useRouter()
  const { data, error, isLoading, mutate } = useSWR<{ invoice: InvoiceView }>(
    `/api/v1/invoices/${invoiceId}`,
    swrFetcher,
    {
      refreshInterval: (latest) =>
        latest && (latest.invoice.status === 'PROCESSING' || latest.invoice.status === 'UPLOADED') ? 1500 : 0,
      keepPreviousData: true,
    },
  )
  const invoice = data?.invoice

  const [form, setForm] = useState<FormState | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [baseStamp, setBaseStamp] = useState('')
  const [saving, setSaving] = useState(false)
  const [approving, setApproving] = useState(false)
  const [reprocessing, setReprocessing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [zoom, setZoom] = useState(100)

  const applyServerInvoice = useCallback(
    async (next: InvoiceView, revalidate = true) => {
      setForm(formFromInvoice(next))
      setLoadedFor(next.id)
      setBaseStamp(next.updated_at)
      setDirty(false)
      await mutate({ invoice: next }, { revalidate })
    },
    [mutate],
  )

  // Hydrate the editable form from the server unless the reviewer has local edits.
  useEffect(() => {
    if (!invoice) return
    if (invoice.status === 'PROCESSING' || invoice.status === 'UPLOADED' || invoice.status === 'FAILED') return
    const isSameInvoice = loadedFor === invoice.id
    if (isSameInvoice && invoice.updated_at === baseStamp) return
    if (isSameInvoice && dirty) return
    setForm(formFromInvoice(invoice))
    setLoadedFor(invoice.id)
    setBaseStamp(invoice.updated_at)
    setDirty(false)
  }, [invoice, loadedFor, baseStamp, dirty])

  const patchForm = (patch: Partial<FormState>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))
    setDirty(true)
  }

  const patchItem = (key: string, patch: Partial<ItemRow>) => {
    setForm((prev) =>
      prev
        ? { ...prev, items: prev.items.map((row) => (row.key === key ? { ...row, ...patch } : row)) }
        : prev,
    )
    setDirty(true)
  }

  const computedItems = useMemo(() => (form?.items ?? []).map(computedLine), [form?.items])
  const computedNetSubtotal = useMemo(
    () => (form?.items ?? []).reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unit_price) || 0), 0),
    [form?.items],
  )
  const computedDiscount = useMemo(
    () => (form?.items ?? []).reduce((sum, row) => sum + (Number(row.discount) || 0), 0),
    [form?.items],
  )
  const computedTax = useMemo(() => computedItems.reduce((sum, line) => sum + line.tax, 0), [computedItems])

  const statedDiffers = useMemo(() => {
    if (!form || form.items.length === 0) return false
    const diff = (a: string, b: number) => Math.abs((Number(a) || 0) - b) > 0.011
    return (
      diff(form.subtotal, computedNetSubtotal) ||
      diff(form.discount_total, computedDiscount) ||
      diff(form.tax_total, computedTax) ||
      diff(form.grand_total, computedNetSubtotal - computedDiscount + computedTax)
    )
  }, [form, computedNetSubtotal, computedDiscount, computedTax])

  function applyItemTotals() {
    if (!form) return
    patchForm({
      subtotal: computedNetSubtotal.toFixed(2),
      discount_total: computedDiscount.toFixed(2),
      tax_total: computedTax.toFixed(2),
      grand_total: (computedNetSubtotal - computedDiscount + computedTax).toFixed(2),
    })
  }

  function addItem() {
    if (!form) return
    const previousRate = form.items.length > 0 ? form.items[form.items.length - 1].tax_rate : '13'
    patchForm({
      items: [
        ...form.items,
        {
          key: rowKey(),
          product_id: null,
          product_name: '',
          quantity: '1',
          unit: '',
          unit_price: '0',
          discount: '0',
          tax_rate: previousRate || '0',
        },
      ],
    })
  }

  function removeItem(key: string) {
    if (!form) return
    patchForm({ items: form.items.filter((row) => row.key !== key) })
  }

  function buildPayload(source: FormState) {
    return {
      invoice_number: source.invoice_number.trim() || null,
      invoice_date: source.invoice_date || null,
      supplier_name: source.supplier_name.trim() || null,
      supplier_tax_number: source.supplier_tax_number.trim() || null,
      currency: source.currency,
      subtotal: Number(source.subtotal) || 0,
      discount_total: Number(source.discount_total) || 0,
      tax_total: Number(source.tax_total) || 0,
      grand_total: Number(source.grand_total) || 0,
      auto_totals: false,
      items: source.items.map((row) => ({
        product_name: row.product_name.trim(),
        quantity: Number(row.quantity) || 0,
        unit: row.unit.trim() || null,
        unit_price: Number(row.unit_price) || 0,
        discount: Number(row.discount) || 0,
        tax_rate: Number(row.tax_rate) || 0,
        product_id: row.product_id,
      })),
    }
  }

  async function save(showToast = true): Promise<InvoiceView | null> {
    if (!form || !invoice) return null
    setSaving(true)
    try {
      const result = await api<{ invoice: InvoiceView }>(`/api/v1/invoices/${invoice.id}`, {
        method: 'PATCH',
        body: JSON.stringify(buildPayload(form)),
      })
      await applyServerInvoice(result.invoice)
      if (showToast) {
        toast.success(
          result.invoice.status === 'NEEDS_REVIEW'
            ? 'Saved — some details still need attention.'
            : 'Changes saved.',
        )
      }
      return result.invoice
    } catch (err) {
      const message =
        err instanceof ClientError
          ? err.message
          : 'Could not save the changes. Check the fields and try again.'
      toast.error(message)
      return null
    } finally {
      setSaving(false)
    }
  }

  async function approve() {
    if (!invoice || !form) return
    setApproving(true)
    try {
      if (dirty) {
        const saved = await save(false)
        if (!saved) return
      }
      const result = await api<{ invoice: InvoiceView }>(`/api/v1/invoices/${invoice.id}/approve`, {
        method: 'POST',
      })
      await applyServerInvoice(result.invoice, true)
      toast.success('Invoice approved. It can now be exported and synced.')
    } catch (err) {
      const message = err instanceof ClientError ? err.message : 'Could not approve this invoice.'
      toast.error(message)
      await mutate()
    } finally {
      setApproving(false)
    }
  }

  async function reprocess() {
    if (!invoice) return
    setReprocessing(true)
    try {
      await api(`/api/v1/invoices/${invoice.id}/reprocess`, { method: 'POST' })
      setDirty(false)
      setLoadedFor(null)
      setBaseStamp('')
      setConfirmDelete(false)
      toast('Reading the bill again — this takes a few seconds.')
      await mutate()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not start reprocessing.')
    } finally {
      setReprocessing(false)
    }
  }

  async function remove() {
    if (!invoice) return
    setDeleting(true)
    try {
      await api(`/api/v1/invoices/${invoice.id}`, { method: 'DELETE' })
      toast.success('Bill deleted.')
      router.replace('/invoices')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not delete this bill.')
      setDeleting(false)
    }
  }

  async function exportThis(format: ExportFormat) {
    if (!invoice) return
    setExporting(format)
    try {
      await downloadFromPost('/api/v1/exports', { format, invoice_ids: [invoice.id] }, `invoice-${invoice.invoice_number ?? 'bill'}.${format}`)
      toast.success(`Exported as ${format.toUpperCase()}.`)
      setExportOpen(false)
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Export failed.')
    } finally {
      setExporting(null)
    }
  }

  if (isLoading && !invoice) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-8 w-40" />
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-[480px] rounded-xl" />
          <Skeleton className="h-[480px] rounded-xl" />
        </div>
      </div>
    )
  }

  if (error || !invoice) {
    return (
      <div className="space-y-4">
        <Link href="/invoices" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          All invoices
        </Link>
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          <CircleAlert className="mb-2 size-5" aria-hidden="true" />
          This bill could not be found in your workspace.
        </div>
      </div>
    )
  }

  const isProcessing = invoice.status === 'PROCESSING' || invoice.status === 'UPLOADED'
  const isFailed = invoice.status === 'FAILED'
  const isApproved = invoice.status === 'APPROVED'
  const fileUrl = `/api/v1/invoices/${invoice.id}/file`
  const isPdf = invoice.file.mime === 'application/pdf'
  const rawText = snapshot(invoice).rawText

  const header = (
    <div className="space-y-4">
      <Link href="/invoices" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All invoices
      </Link>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="display text-2xl leading-tight break-words sm:text-[1.75rem]">
              {invoice.invoice_number ? `Invoice ${invoice.invoice_number}` : invoice.file.name}
            </h1>
            <StatusBadge status={invoice.status} />
          </div>
          <p className="mt-1.5 text-[13px] text-muted-foreground">
            {invoice.supplier.name ?? 'Supplier not identified'}
            {invoice.invoice_date ? ` · ${formatDate(invoice.invoice_date)}` : ''} · {invoice.file.name}
          </p>
        </div>
        {!isProcessing ? (
          <div className="flex flex-wrap items-center gap-2">
            {!isApproved ? (
              <Button
                type="button"
                variant="outline"
                onClick={reprocess}
                disabled={reprocessing || deleting}
                className="h-9 px-3 text-[13px]"
              >
                {reprocessing ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-4" aria-hidden="true" />
                )}
                Reprocess
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => setExportOpen(true)}
              disabled={isFailed}
              className="h-9 px-3 text-[13px]"
            >
              <Download className="size-4" aria-hidden="true" />
              Export
            </Button>
            {!isApproved ? (
              <Button
                type="button"
                onClick={approve}
                disabled={approving || saving || deleting || invoice.blocking_count > 0}
                title={
                  invoice.blocking_count > 0
                    ? 'Resolve the blocking issues before approving.'
                    : undefined
                }
                className="h-9 px-3.5 text-[13px]"
              >
                {approving ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="size-4" aria-hidden="true" />
                )}
                Approve invoice
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Delete bill"
              disabled={deleting}
              onClick={() => setConfirmDelete((value) => !value)}
              className="size-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>
      {confirmDelete ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3">
          <p className="text-[13px] text-foreground">
            Delete this bill, its extracted data and the stored file? This cannot be undone.
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="destructive" onClick={remove} disabled={deleting} className="h-8 text-[12.5px]">
              {deleting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="size-3.5" aria-hidden="true" />}
              Delete bill
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)} disabled={deleting} className="h-8 text-[12.5px]">
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )

  if (isProcessing) {
    return (
      <div className="space-y-6">
        {header}
        <ProcessingView invoice={invoice} />
      </div>
    )
  }

  if (isFailed) {
    return (
      <div className="space-y-6">
        {header}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[0.95fr_1.05fr]">
          <section className="rounded-xl border border-border bg-card p-4">
            <ScanFrame>
              <div className="flex max-h-[460px] justify-center overflow-auto rounded-md border border-border bg-muted/40 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl} alt={`Original bill ${invoice.file.name}`} className="h-auto max-w-full rounded-sm shadow" />
              </div>
            </ScanFrame>
          </section>
          <section className="flex flex-col justify-center rounded-xl border border-destructive/30 bg-destructive/5 p-6">
            <CircleAlert className="size-6 text-destructive" aria-hidden="true" />
            <h2 className="display mt-3 text-xl leading-tight">We could not read this bill</h2>
            <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-foreground/80">
              {invoice.processing_note ?? 'The document may be blurry, cropped or not a purchase bill.'}
            </p>
            <p className="mt-2 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              Try a sharper photo or the original PDF, or reprocess this file after checking it. If it keeps failing,
              delete it and upload a clearer copy.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="button" onClick={reprocess} disabled={reprocessing} className="h-9 px-3.5 text-[13px]">
                {reprocessing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
                Reprocess file
              </Button>
              <Button nativeButton={false} variant="outline" render={<Link href="/upload" />} className="h-9 px-3.5 text-[13px]">
                Upload another bill
              </Button>
            </div>
          </section>
        </div>
      </div>
    )
  }

  if (!form) {
    return (
      <div className="space-y-5">
        {header}
        <Skeleton className="h-[420px] rounded-xl" />
      </div>
    )
  }

  const issuesFor = (field: string) => invoice.issues.filter((issue) => issue.field === field)
  const fieldClass = (field: string) => cn(INPUT_CLASS, issuesFor(field).length > 0 && 'border-destructive focus-visible:border-destructive')
  const itemIssueFields = invoice.issues.filter((issue) => issue.field.startsWith('items.'))
  const blockingCount = invoice.blocking_count

  return (
    <div className="space-y-6">
      {header}
      <IssueBanner issues={invoice.issues} status={invoice.status} approvedAt={invoice.approved_at} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-start">
        {/* Preview column */}
        <div className="space-y-4 lg:sticky lg:top-6">
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate text-[13px] font-medium">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{invoice.file.name}</span>
                </p>
                <p className="mt-0.5 pl-6 text-[11.5px] text-muted-foreground">
                  {isPdf ? 'PDF' : invoice.file.mime === 'image/png' ? 'PNG image' : 'JPG image'} · {formatBytes(invoice.file.size)}
                  {invoice.file.pages && invoice.file.pages > 1 ? ` · ${invoice.file.pages} pages` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {!isPdf ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setZoom((value) => Math.max(50, value - 25))}
                      aria-label="Zoom out"
                      className="flex size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground"
                    >
                      <ZoomOut className="size-3.5" aria-hidden="true" />
                    </button>
                    <span className="w-10 text-center text-[11.5px] text-muted-foreground tabular-nums">{zoom}%</span>
                    <button
                      type="button"
                      onClick={() => setZoom((value) => Math.min(200, value + 25))}
                      aria-label="Zoom in"
                      className="flex size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground"
                    >
                      <ZoomIn className="size-3.5" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted"
                >
                  Open
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            <ScanFrame>
              <div className="relative overflow-hidden rounded-md border border-border bg-muted/40">
                {isPdf ? (
                  <iframe src={`${fileUrl}#view=FitH`} title={`Original bill ${invoice.file.name}`} className="h-[560px] w-full bg-white" />
                ) : (
                  <div className="flex max-h-[620px] justify-center overflow-auto p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={fileUrl}
                      alt={`Original bill from ${invoice.supplier.name ?? 'supplier'}`}
                      style={{ width: `${zoom}%` }}
                      className="h-auto max-w-none rounded-sm bg-white shadow-md"
                    />
                  </div>
                )}
                {isApproved ? (
                  <span className="stamp-ink pointer-events-none absolute right-5 bottom-5 rounded-md px-3 py-1.5 text-base sm:text-lg">
                    Approved
                  </span>
                ) : null}
              </div>
            </ScanFrame>

            {invoice.processing_note ? (
              <p className="mt-3 flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {invoice.processing_note}
              </p>
            ) : null}
          </section>

          <ActivityCard invoice={invoice} rawText={rawText} />
        </div>

        {/* Editor column */}
        <div className="space-y-5">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="display text-base leading-tight">Bill details</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Compare with the original and correct anything that is off.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="supplier_name">Supplier name</Label>
                <Input
                  id="supplier_name"
                  value={form.supplier_name}
                  onChange={(event) => patchForm({ supplier_name: event.target.value })}
                  placeholder="Supplier as printed on the bill"
                  className={fieldClass('supplier_name')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier_tax_number">Supplier tax / PAN number</Label>
                <Input
                  id="supplier_tax_number"
                  value={form.supplier_tax_number}
                  onChange={(event) => patchForm({ supplier_tax_number: event.target.value })}
                  placeholder="Optional"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invoice_number">Invoice number</Label>
                <Input
                  id="invoice_number"
                  value={form.invoice_number}
                  onChange={(event) => patchForm({ invoice_number: event.target.value })}
                  placeholder="e.g. INV-001"
                  className={fieldClass('invoice_number')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invoice_date">Invoice date</Label>
                <Input
                  id="invoice_date"
                  type="date"
                  value={form.invoice_date}
                  onChange={(event) => patchForm({ invoice_date: event.target.value })}
                  className={fieldClass('invoice_date')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="currency">Currency</Label>
                <select
                  id="currency"
                  value={form.currency}
                  onChange={(event) => patchForm({ currency: event.target.value })}
                  className={cn(INPUT_CLASS, 'appearance-none')}
                >
                  {Array.from(new Set([...CURRENCIES, form.currency])).map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="display text-base leading-tight">Line items</h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  Quantity × unit price − discount, plus tax. Line totals update as you type.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addItem}>
                <Plus className="size-3.5" aria-hidden="true" />
                Add item
              </Button>
            </div>

            {itemIssueFields.length > 0 ? (
              <ul className="mt-3 space-y-1 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2">
                {itemIssueFields.map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className="text-[12px] leading-relaxed text-destructive">
                    {issue.message}
                  </li>
                ))}
              </ul>
            ) : null}

            {form.items.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-border px-4 py-8 text-center">
                <p className="text-[13px] font-medium">No line items on this bill yet.</p>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  Add the rows printed on the bill so totals can be checked and exported.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={addItem} className="mt-3">
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add the first item
                </Button>
              </div>
            ) : (
              <>
                {/* Desktop editor table */}
                <div className="mt-4 hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[620px] text-left">
                    <thead>
                      <tr className="text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
                        <th className="pb-2 pr-2 font-medium">Product</th>
                        <th className="w-[68px] pb-2 pr-2 font-medium">Qty</th>
                        <th className="w-[62px] pb-2 pr-2 font-medium">Unit</th>
                        <th className="w-[92px] pb-2 pr-2 font-medium">Unit price</th>
                        <th className="w-[82px] pb-2 pr-2 font-medium">Discount</th>
                        <th className="w-[62px] pb-2 pr-2 font-medium">Tax %</th>
                        <th className="w-[96px] pb-2 pr-2 text-right font-medium">Line total</th>
                        <th className="w-[34px] pb-2">
                          <span className="sr-only">Remove</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.items.map((row, index) => {
                        const line = computedItems[index]
                        return (
                          <tr key={row.key} className="border-t border-border align-middle">
                            <td className="py-2 pr-2">
                              <Input
                                value={row.product_name}
                                onChange={(event) => patchItem(row.key, { product_name: event.target.value })}
                                aria-label={`Product name, row ${index + 1}`}
                                placeholder="Product or service"
                                className={cn(CELL_INPUT_CLASS, 'px-2')}
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                value={row.quantity}
                                onChange={(event) => patchItem(row.key, { quantity: event.target.value })}
                                aria-label={`Quantity, row ${index + 1}`}
                                className={CELL_INPUT_CLASS}
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <Input
                                value={row.unit}
                                onChange={(event) => patchItem(row.key, { unit: event.target.value })}
                                aria-label={`Unit, row ${index + 1}`}
                                placeholder="kg"
                                className={CELL_INPUT_CLASS}
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                value={row.unit_price}
                                onChange={(event) => patchItem(row.key, { unit_price: event.target.value })}
                                aria-label={`Unit price, row ${index + 1}`}
                                className={CELL_INPUT_CLASS}
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                value={row.discount}
                                onChange={(event) => patchItem(row.key, { discount: event.target.value })}
                                aria-label={`Discount, row ${index + 1}`}
                                className={CELL_INPUT_CLASS}
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                max="100"
                                value={row.tax_rate}
                                onChange={(event) => patchItem(row.key, { tax_rate: event.target.value })}
                                aria-label={`Tax rate, row ${index + 1}`}
                                className={CELL_INPUT_CLASS}
                              />
                            </td>
                            <td className="py-2 pr-2 text-right text-[12.5px] font-medium whitespace-nowrap tabular-nums">
                              {formatMoney(line.total, form.currency)}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => removeItem(row.key)}
                                aria-label={`Remove ${row.product_name || `row ${index + 1}`}`}
                                className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile editor cards */}
                <ul className="mt-4 space-y-3 md:hidden">
                  {form.items.map((row, index) => {
                    const line = computedItems[index]
                    return (
                      <li key={row.key} className="rounded-lg border border-border bg-background/60 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex-1 space-y-1">
                            <span className="text-[11px] tracking-wide text-muted-foreground uppercase">Product</span>
                            <Input
                              value={row.product_name}
                              onChange={(event) => patchItem(row.key, { product_name: event.target.value })}
                              placeholder="Product or service"
                              className={CELL_INPUT_CLASS}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => removeItem(row.key)}
                            aria-label={`Remove ${row.product_name || `row ${index + 1}`}`}
                            className="mt-5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2.5">
                          {(
                            [
                              ['Qty', 'quantity', row.quantity, 'decimal'],
                              ['Unit', 'unit', row.unit, 'text'],
                              ['Unit price', 'unit_price', row.unit_price, 'decimal'],
                              ['Discount', 'discount', row.discount, 'decimal'],
                              ['Tax %', 'tax_rate', row.tax_rate, 'decimal'],
                            ] as const
                          ).map(([label, field, value, mode]) => (
                            <label key={field} className="space-y-1">
                              <span className="block text-[11px] tracking-wide text-muted-foreground uppercase">{label}</span>
                              <Input
                                type={mode === 'decimal' ? 'number' : 'text'}
                                inputMode={mode === 'decimal' ? 'decimal' : undefined}
                                step={mode === 'decimal' ? 'any' : undefined}
                                min={mode === 'decimal' ? '0' : undefined}
                                value={value}
                                onChange={(event) => patchItem(row.key, { [field]: event.target.value } as Partial<ItemRow>)}
                                className={CELL_INPUT_CLASS}
                              />
                            </label>
                          ))}
                          <div className="space-y-1">
                            <span className="block text-[11px] tracking-wide text-muted-foreground uppercase">Line total</span>
                            <p className="flex h-8 items-center justify-end text-[13px] font-medium tabular-nums">
                              {formatMoney(line.total, form.currency)}
                            </p>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="display text-base leading-tight">Totals check</h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  Compare what the line items add up to with what is printed on the bill.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={applyItemTotals} disabled={form.items.length === 0}>
                Copy item totals into bill
              </Button>
            </div>

            <div className="mt-4 grid gap-6 md:grid-cols-2">
              <div>
                <p className="text-[10.5px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  From line items
                </p>
                <dl className="mt-2.5 space-y-2 text-[13px]">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Subtotal (qty × price)</dt>
                    <dd className="tabular-nums">{formatMoney(computedNetSubtotal, form.currency)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Discount</dt>
                    <dd className="tabular-nums">{formatMoney(computedDiscount, form.currency)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Tax</dt>
                    <dd className="tabular-nums">{formatMoney(computedTax, form.currency)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-border pt-2 text-[14px] font-semibold">
                    <dt>Grand total</dt>
                    <dd className="tabular-nums">
                      {formatMoney(computedNetSubtotal - computedDiscount + computedTax, form.currency)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div>
                <p className="text-[10.5px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Stated on the bill
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="subtotal" className="text-[12px] font-normal text-muted-foreground">
                      Subtotal
                    </Label>
                    <Input
                      id="subtotal"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={form.subtotal}
                      onChange={(event) => patchForm({ subtotal: event.target.value })}
                      className={cn(CELL_INPUT_CLASS, 'h-9')}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="discount_total" className="text-[12px] font-normal text-muted-foreground">
                      Discount
                    </Label>
                    <Input
                      id="discount_total"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={form.discount_total}
                      onChange={(event) => patchForm({ discount_total: event.target.value })}
                      className={cn(CELL_INPUT_CLASS, 'h-9')}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tax_total" className="text-[12px] font-normal text-muted-foreground">
                      Tax
                    </Label>
                    <Input
                      id="tax_total"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={form.tax_total}
                      onChange={(event) => patchForm({ tax_total: event.target.value })}
                      className={cn(CELL_INPUT_CLASS, 'h-9')}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="grand_total" className="text-[12px] font-normal text-muted-foreground">
                      Grand total
                    </Label>
                    <Input
                      id="grand_total"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={form.grand_total}
                      onChange={(event) => patchForm({ grand_total: event.target.value })}
                      className={cn(CELL_INPUT_CLASS, 'h-9 border-primary/40 font-semibold')}
                    />
                  </div>
                </div>
              </div>
            </div>

            {statedDiffers ? (
              <p className="mt-3 flex items-start gap-2 text-[12.5px] leading-relaxed text-destructive">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                The stated totals do not match the line items. Fix the lines or the totals — or copy the item totals
                into the bill if the bill was misread.
              </p>
            ) : null}
          </section>

          {/* Sticky action bar */}
          <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-[0_12px_32px_-18px_rgba(15,71,54,0.5)] backdrop-blur">
            <p className="text-[12.5px] text-muted-foreground">
              {dirty ? (
                <span className="inline-flex items-center gap-2 font-medium text-foreground">
                  <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                  Unsaved changes
                </span>
              ) : isApproved ? (
                'Approved — editing reopens this bill for review.'
              ) : blockingCount > 0 ? (
                `Resolve ${blockingCount} blocking issue${blockingCount === 1 ? '' : 's'} to approve.`
              ) : (
                'No unsaved changes.'
              )}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => save()}
                disabled={!dirty || saving || approving || deleting}
                className="h-9 px-3.5 text-[13px]"
              >
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
                Save changes
              </Button>
              {!isApproved ? (
                <Button
                  type="button"
                  onClick={approve}
                  disabled={approving || saving || deleting || blockingCount > 0}
                  className="h-9 px-3.5 text-[13px]"
                >
                  {approving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
                  {dirty ? 'Save & approve' : 'Approve invoice'}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export this bill</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Downloads this single bill in the chosen format. Every export is recorded in the export history.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['xlsx', 'csv', 'json', 'pdf'] as ExportFormat[]).map((format) => (
              <Button
                key={format}
                type="button"
                variant="outline"
                disabled={exporting !== null}
                onClick={() => exportThis(format)}
                className="h-10 justify-between px-3.5 text-[13px]"
              >
                {format === 'xlsx' ? 'Excel workbook' : format === 'csv' ? 'CSV rows' : format === 'json' ? 'Standard JSON' : 'PDF register'}
                {exporting === format ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-4" aria-hidden="true" />
                )}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
