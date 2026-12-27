'use client'

import { ArrowRight, ChevronLeft, ChevronRight, Download, ReceiptText, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ClientError, downloadFromPost, swrFetcher } from '@/lib/client'
import { formatDate, formatMoney, STATUS_OPTIONS } from '@/lib/format'
import type { ExportFormat, InvoiceSummary, Supplier } from '@/lib/types'
import { cn } from '@/lib/utils'

interface ListResponse {
  data: InvoiceSummary[]
  pagination: { page: number; limit: number; total: number; pages: number }
}

const SELECT_CLASS =
  'h-9 rounded-md border border-input bg-background px-3 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40'

export function InvoicesClient() {
  const searchParams = useSearchParams()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState(searchParams.get('status') ?? 'ALL')
  const [supplierId, setSupplierId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Record<string, InvoiceSummary>>({})
  const [exporting, setExporting] = useState<ExportFormat | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, status, supplierId, from, to])

  const queryString = useMemo(() => {
    const params = new URLSearchParams()
    if (debouncedSearch) params.set('search', debouncedSearch)
    if (status !== 'ALL') params.set('status', status)
    if (supplierId) params.set('supplier_id', supplierId)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    params.set('page', String(page))
    params.set('limit', '15')
    return params.toString()
  }, [debouncedSearch, status, supplierId, from, to, page])

  const { data, error, isLoading, mutate } = useSWR<ListResponse>(`/api/v1/invoices?${queryString}`, swrFetcher, {
    refreshInterval: (latest) =>
      latest?.data.some((invoice) => invoice.status === 'PROCESSING' || invoice.status === 'UPLOADED') ? 2000 : 0,
    keepPreviousData: true,
  })
  const { data: suppliersData } = useSWR<{ data: Supplier[] }>('/api/v1/suppliers', swrFetcher)

  const rows = data?.data ?? []
  const pagination = data?.pagination
  const selectedList = Object.values(selected)
  const hasFilters = Boolean(debouncedSearch || status !== 'ALL' || supplierId || from || to)
  const pageAllSelected = rows.length > 0 && rows.every((row) => selected[row.id])

  function clearFilters() {
    setSearch('')
    setStatus('ALL')
    setSupplierId('')
    setFrom('')
    setTo('')
  }

  function toggleRow(invoice: InvoiceSummary) {
    setSelected((prev) => {
      const next = { ...prev }
      if (next[invoice.id]) delete next[invoice.id]
      else next[invoice.id] = invoice
      return next
    })
  }

  function togglePage() {
    setSelected((prev) => {
      const next = { ...prev }
      if (pageAllSelected) {
        rows.forEach((row) => delete next[row.id])
      } else {
        rows.forEach((row) => {
          next[row.id] = row
        })
      }
      return next
    })
  }

  async function exportSelected(format: ExportFormat) {
    if (selectedList.length === 0) return
    setExporting(format)
    try {
      await downloadFromPost(
        '/api/v1/exports',
        { format, invoice_ids: selectedList.map((invoice) => invoice.id) },
        `purchase-selection.${format}`,
      )
      toast.success(`Exported ${selectedList.length} bill${selectedList.length === 1 ? '' : 's'} as ${format.toUpperCase()}.`)
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Export failed.')
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ledger"
        title="Purchase bills"
        description="Search, filter and review every bill. Select bills to export them straight from this list."
        actions={
          <Button nativeButton={false} render={<Link href="/upload" />} className="h-9 px-3.5 text-[13px]">
            Upload bills
          </Button>
        }
      />

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search supplier, invoice number or file name"
              aria-label="Search invoices"
              className="h-9 w-full bg-background pr-9 pl-9 text-[13px]"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex lg:items-center">
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter by status"
              className={SELECT_CLASS}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
              aria-label="Filter by supplier"
              className={cn(SELECT_CLASS, 'max-w-[180px]')}
            >
              <option value="">All suppliers</option>
              {(suppliersData?.data ?? []).map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <span className="sr-only">From date</span>
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                aria-label="From invoice date"
                className="h-9 bg-background text-[12.5px]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <span className="sr-only">To date</span>
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                aria-label="To invoice date"
                className="h-9 bg-background text-[12.5px]"
              />
            </label>
          </div>
        </div>
        {hasFilters ? (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-[12.5px] text-muted-foreground">
              {pagination ? `${pagination.total} bill${pagination.total === 1 ? '' : 's'} match` : 'Filtering…'}
            </p>
            <button type="button" onClick={clearFilters} className="text-[12.5px] font-medium text-primary hover:underline">
              Clear filters
            </button>
          </div>
        ) : null}
      </section>

      {selectedList.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-accent/70 px-4 py-3">
          <p className="text-[13px] font-medium text-accent-foreground">
            {selectedList.length} bill{selectedList.length === 1 ? '' : 's'} selected
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {(['xlsx', 'csv', 'json', 'pdf'] as ExportFormat[]).map((format) => (
              <Button
                key={format}
                type="button"
                variant="outline"
                size="sm"
                disabled={exporting !== null}
                onClick={() => exportSelected(format)}
                className="bg-card text-[12px] uppercase"
              >
                {exporting === format ? (
                  <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
                ) : (
                  <Download className="size-3.5" aria-hidden="true" />
                )}
                {format}
              </Button>
            ))}
            <button
              type="button"
              onClick={() => setSelected({})}
              className="ml-1 text-[12.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Clear
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          Could not load invoices. Refresh the page to try again.
        </div>
      ) : isLoading && !data ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((key) => (
            <Skeleton key={key} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={Search}
            title="No bills match these filters"
            description="Try a different supplier, status or date range — or clear the filters to see everything."
            action={
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="No bills yet"
            description="Upload a purchase bill or queue a sample bill. Once it is read, it will appear here with its totals and review status."
            action={
              <Button nativeButton={false} render={<Link href="/upload" />}>
                Upload your first bill
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            }
          />
        )
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          {/* Desktop table */}
          <table className="hidden w-full text-left text-[13px] md:table">
            <caption className="sr-only">Purchase bills with status and totals</caption>
            <thead>
              <tr className="border-b border-border bg-background/40 text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                <th className="w-10 py-3 pr-0 pl-5">
                  <input
                    type="checkbox"
                    aria-label="Select all bills on this page"
                    checked={pageAllSelected}
                    onChange={togglePage}
                    className="size-4 accent-primary"
                  />
                </th>
                <th className="py-3 pr-4 pl-2 font-medium">Bill</th>
                <th className="py-3 pr-4 font-medium">Date</th>
                <th className="py-3 pr-4 text-right font-medium">Total</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="w-24 py-3 pr-5 font-medium">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((invoice) => (
                <tr key={invoice.id} className="group align-middle transition-colors hover:bg-muted/40">
                  <td className="py-3.5 pr-0 pl-5">
                    <input
                      type="checkbox"
                      aria-label={`Select bill ${invoice.invoice_number ?? invoice.original_file_name}`}
                      checked={Boolean(selected[invoice.id])}
                      onChange={() => toggleRow(invoice)}
                      className="size-4 accent-primary"
                    />
                  </td>
                  <td className="py-3.5 pr-4 pl-2">
                    <Link href={`/invoices/${invoice.id}`} className="block min-w-0">
                      <span className="block truncate font-medium text-foreground group-hover:text-primary">
                        {invoice.supplier_name ?? invoice.original_file_name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                        {invoice.invoice_number ?? 'Number pending'}
                        {invoice.item_count !== undefined ? ` · ${invoice.item_count} item${invoice.item_count === 1 ? '' : 's'}` : ''}
                      </span>
                    </Link>
                  </td>
                  <td className="py-3.5 pr-4 whitespace-nowrap text-muted-foreground">
                    {formatDate(invoice.invoice_date ?? invoice.created_at)}
                  </td>
                  <td className="py-3.5 pr-4 text-right font-medium whitespace-nowrap tabular-nums">
                    {formatMoney(invoice.grand_total, invoice.currency)}
                  </td>
                  <td className="py-3.5 pr-4">
                    <StatusBadge status={invoice.status} />
                  </td>
                  <td className="py-3.5 pr-5 text-right">
                    <Link
                      href={`/invoices/${invoice.id}`}
                      className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline"
                    >
                      {invoice.status === 'APPROVED' ? 'View' : 'Review'}
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile cards */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((invoice) => (
              <li key={invoice.id} className="flex items-start gap-3 px-4 py-3.5">
                <input
                  type="checkbox"
                  aria-label={`Select bill ${invoice.invoice_number ?? invoice.original_file_name}`}
                  checked={Boolean(selected[invoice.id])}
                  onChange={() => toggleRow(invoice)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <Link href={`/invoices/${invoice.id}`} className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium">
                        {invoice.supplier_name ?? invoice.original_file_name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                        {invoice.invoice_number ?? 'Number pending'} ·{' '}
                        {formatDate(invoice.invoice_date ?? invoice.created_at)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-[13px] font-medium tabular-nums">
                      {formatMoney(invoice.grand_total, invoice.currency)}
                    </span>
                  </span>
                  <span className="mt-2 flex items-center justify-between">
                    <StatusBadge status={invoice.status} />
                    <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary">
                      Open
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {pagination ? (
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
              <p className="text-[12.5px] text-muted-foreground">
                Page {pagination.page} of {pagination.pages} · {pagination.total} bill{pagination.total === 1 ? '' : 's'}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.pages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      )}
    </div>
  )
}
