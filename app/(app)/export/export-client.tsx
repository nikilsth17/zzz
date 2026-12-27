'use client'

import { CircleAlert, Download, FileSpreadsheet, Loader2, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ClientError, downloadFromPost, swrFetcher } from '@/lib/client'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import type { ExportFormat, InvoiceSummary } from '@/lib/types'
import { cn } from '@/lib/utils'

interface ExportTemplate {
  id: string
  name: string
  format: ExportFormat
  config: { include_line_items?: boolean; status_filter?: string }
  created_at: string
}

interface ExportLog {
  id: string
  format: ExportFormat
  scope: string
  file_name: string
  invoice_count: number
  created_at: string
  user_name: string | null
}

const FORMATS: Array<{ value: ExportFormat; name: string; description: string }> = [
  { value: 'xlsx', name: 'Excel workbook', description: 'Invoices, line items and summary sheets.' },
  { value: 'csv', name: 'CSV rows', description: 'Flat rows for spreadsheets and importers.' },
  { value: 'json', name: 'Standard JSON', description: 'Cleaned purchase documents for systems.' },
  { value: 'pdf', name: 'PDF register', description: 'Printable purchase register with totals.' },
]

export function ExportClient() {
  const [format, setFormat] = useState<ExportFormat>('xlsx')
  const [includeLineItems, setIncludeLineItems] = useState(true)
  const [selected, setSelected] = useState<Record<string, InvoiceSummary>>({})
  const [templateId, setTemplateId] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [exporting, setExporting] = useState(false)

  const { data: invoicesData } = useSWR<{ data: InvoiceSummary[] }>('/api/v1/invoices?limit=100', swrFetcher, {
    keepPreviousData: true,
  })
  const {
    data: templatesData,
    mutate: mutateTemplates,
  } = useSWR<{ data: ExportTemplate[] }>('/api/v1/export-templates', swrFetcher)
  const {
    data: historyData,
    mutate: mutateHistory,
  } = useSWR<{ data: ExportLog[] }>('/api/v1/exports', swrFetcher)

  const invoices = invoicesData?.data ?? []
  const templates = templatesData?.data ?? []
  const history = historyData?.data ?? []
  const approvedCount = invoices.filter((invoice) => invoice.status === 'APPROVED').length
  const selectedList = Object.values(selected)
  const hasSelection = selectedList.length > 0
  const exportCount = hasSelection ? selectedList.length : approvedCount
  const canExport = exportCount > 0 && !exporting
  const selectedFormat = FORMATS.find((entry) => entry.value === format) ?? FORMATS[0]

  const selectedInvoicesTotal = useMemo(
    () => selectedList.reduce((sum, invoice) => sum + invoice.grand_total, 0),
    [selectedList],
  )

  function toggle(invoice: InvoiceSummary) {
    setSelected((prev) => {
      const next = { ...prev }
      if (next[invoice.id]) delete next[invoice.id]
      else next[invoice.id] = invoice
      return next
    })
  }

  function selectAllApproved() {
    const next: Record<string, InvoiceSummary> = {}
    invoices
      .filter((invoice) => invoice.status === 'APPROVED')
      .forEach((invoice) => {
        next[invoice.id] = invoice
      })
    setSelected(next)
  }

  function applyTemplate(id: string) {
    setTemplateId(id)
    const template = templates.find((entry) => entry.id === id)
    if (!template) return
    setFormat(template.format)
    setIncludeLineItems(template.config.include_line_items !== false)
  }

  async function saveTemplate() {
    const name = templateName.trim()
    if (name.length < 2) {
      toast.error('Give the template a name of at least 2 characters.')
      return
    }
    setSavingTemplate(true)
    try {
      const result = await api<{ template: ExportTemplate }>('/api/v1/export-templates', {
        method: 'POST',
        body: JSON.stringify({
          name,
          format,
          config: { include_line_items: includeLineItems },
        }),
      })
      setTemplateName('')
      setTemplateId(result.template.id)
      await mutateTemplates()
      toast.success('Template saved.')
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not save the template.')
    } finally {
      setSavingTemplate(false)
    }
  }

  async function deleteTemplate() {
    if (!templateId) return
    try {
      await api(`/api/v1/export-templates/${templateId}`, { method: 'DELETE' })
      setTemplateId('')
      await mutateTemplates()
      toast.success('Template removed.')
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not remove the template.')
    }
  }

  async function runExport() {
    if (!canExport) return
    setExporting(true)
    try {
      const payload: Record<string, unknown> = {
        format,
        include_line_items: includeLineItems,
      }
      if (templateId) payload.template_id = templateId
      if (hasSelection) payload.invoice_ids = selectedList.map((invoice) => invoice.id)
      await downloadFromPost('/api/v1/exports', payload, `purchase-register.${format}`)
      toast.success(`Exported ${exportCount} bill${exportCount === 1 ? '' : 's'} as ${format.toUpperCase()}.`)
      await mutateHistory()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Output"
        title="Export center"
        description="Turn approved purchases into files your accountant or ERP can read. Pick specific bills or export every approved one — each export is logged."
      />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
        <div className="min-w-0 space-y-5">
          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="display text-base leading-tight">Bills to include</h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  {hasSelection
                    ? `${selectedList.length} bill${selectedList.length === 1 ? '' : 's'} picked · ${formatMoney(selectedInvoicesTotal, selectedList[0]?.currency ?? 'NPR')}`
                    : `Nothing picked — every approved bill (${approvedCount}) will be exported.`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={selectAllApproved}
                  disabled={approvedCount === 0}
                >
                  Select all approved
                </Button>
                {hasSelection ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSelected({})}>
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>

            {!invoicesData ? (
              <div className="mt-4 space-y-2">
                <Skeleton className="h-12 rounded-lg" />
                <Skeleton className="h-12 rounded-lg" />
              </div>
            ) : invoices.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-border px-4 py-6 text-center text-[13px] text-muted-foreground">
                No bills yet.{' '}
                <Link href="/upload" className="font-medium text-primary hover:underline">
                  Upload a bill
                </Link>{' '}
                to get started.
              </p>
            ) : (
              <ul className="mt-4 max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-background/50">
                {invoices.map((invoice) => (
                  <li key={invoice.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={Boolean(selected[invoice.id])}
                        onChange={() => toggle(invoice)}
                        className="size-4 shrink-0 accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">
                          {invoice.supplier_name ?? invoice.original_file_name}
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {invoice.invoice_number ?? 'Number pending'} · {formatDate(invoice.invoice_date ?? invoice.created_at)}
                        </span>
                      </span>
                      <span className="hidden shrink-0 text-[12.5px] tabular-nums sm:block">
                        {formatMoney(invoice.grand_total, invoice.currency)}
                      </span>
                      <StatusBadge status={invoice.status} className="shrink-0" />
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="display text-base leading-tight">Format</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Choose how the file should be written.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Export format">
              {FORMATS.map((entry) => {
                const active = format === entry.value
                return (
                  <button
                    key={entry.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setFormat(entry.value)}
                    className={cn(
                      'flex items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors',
                      active
                        ? 'border-primary bg-accent/60 ring-1 ring-primary'
                        : 'border-border bg-background/50 hover:border-primary/40 hover:bg-muted/40',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-9 w-12 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold tracking-wider',
                        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground',
                      )}
                    >
                      {entry.value.toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium">{entry.name}</span>
                      <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">{entry.description}</span>
                    </span>
                  </button>
                )
              })}
            </div>
            {format === 'csv' ? (
              <label className="mt-4 flex items-start gap-2.5 rounded-lg border border-border bg-background/50 px-3.5 py-3 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={includeLineItems}
                  onChange={(event) => setIncludeLineItems(event.target.checked)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span>
                  <span className="block font-medium">One row per line item</span>
                  <span className="block text-muted-foreground">Uncheck for one summary row per bill.</span>
                </span>
              </label>
            ) : null}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="display text-base leading-tight">Reusable template</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              Save the format and options above as a preset for next time.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="template_select">Use a saved template</Label>
                <select
                  id="template_select"
                  value={templateId}
                  onChange={(event) => applyTemplate(event.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <option value="">No template — use the options above</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} ({template.format.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end gap-2">
                {templateId ? (
                  <Button type="button" variant="outline" size="icon" aria-label="Delete selected template" onClick={deleteTemplate} className="size-9 text-muted-foreground hover:text-destructive">
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="template_name">Save current options as</Label>
                <Input
                  id="template_name"
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                  placeholder="e.g. Monthly accountant pack"
                  className="h-9 bg-background text-[13px]"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={saveTemplate}
                  disabled={savingTemplate || templateName.trim().length < 2}
                  className="h-9 px-3.5 text-[13px]"
                >
                  {savingTemplate ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  Save template
                </Button>
              </div>
            </div>
          </section>

          <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-[0_12px_32px_-18px_rgba(15,71,54,0.5)] backdrop-blur">
            <p className="text-[12.5px] text-muted-foreground">
              {exportCount === 0
                ? 'Approve at least one bill — or pick bills above — to export.'
                : `${exportCount} bill${exportCount === 1 ? '' : 's'} · ${selectedFormat.name}`}
            </p>
            <Button type="button" onClick={runExport} disabled={!canExport} className="h-9 px-4 text-[13px]">
              {exporting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-4" aria-hidden="true" />
              )}
              Export {format.toUpperCase()}
            </Button>
          </div>
        </div>

        <section className="min-w-0 rounded-xl border border-border bg-card xl:sticky xl:top-6">
          <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-4">
            <h2 className="display text-base leading-tight">Export history</h2>
            <span className="text-[12px] text-muted-foreground">{history.length} recent</span>
          </div>
          {!historyData ? (
            <div className="space-y-2 px-5 pb-5">
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
            </div>
          ) : history.length === 0 ? (
            <div className="border-t border-border px-5 py-10 text-center">
              <FileSpreadsheet className="mx-auto mb-2 size-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-[13px] font-medium">No exports yet</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                Your first export will be listed here with its format, size and author.
              </p>
            </div>
          ) : (
            <ul className="max-h-[560px] divide-y divide-border overflow-y-auto border-t border-border">
              {history.map((log) => (
                <li key={log.id} className="flex items-start gap-3 px-5 py-3.5">
                  <span className="mt-0.5 flex h-6 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-background text-[10px] font-bold tracking-wider text-muted-foreground">
                    {log.format.toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-medium">{log.file_name}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                      {log.invoice_count} bill{log.invoice_count === 1 ? '' : 's'} · {log.user_name ?? 'Unknown'} ·{' '}
                      {formatDateTime(log.created_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {exportCount === 0 && invoices.length > 0 ? (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <CircleAlert className="size-3.5" aria-hidden="true" />
          Tip: approved bills are exportable by default. You can also pick pending bills above for a working file.
        </p>
      ) : null}
    </div>
  )
}
