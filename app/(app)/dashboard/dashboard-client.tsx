'use client'

import { ArrowRight, ArrowUpRight, CircleAlert, FileCheck2, ReceiptText, TriangleAlert, UploadCloud } from 'lucide-react'
import Link from 'next/link'
import useSWR from 'swr'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { swrFetcher } from '@/lib/client'
import { formatCompactMoney, formatDate, formatMoney, monthLabel } from '@/lib/format'
import type { InvoiceStatus, InvoiceSummary } from '@/lib/types'
import { cn } from '@/lib/utils'

interface DashboardResponse {
  counts: Record<InvoiceStatus, number>
  total_invoices: number
  in_progress: number
  monthly: Array<{ month: string; total: number; count: number }>
  recent: InvoiceSummary[]
  approved_value: number
  pending_value: number
  failed_jobs: number
  currency: string
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
}: {
  label: string
  value: string
  hint: string
  icon: typeof ReceiptText
  tone?: 'default' | 'danger' | 'primary'
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">{label}</p>
        <Icon
          className={cn(
            'size-4 shrink-0',
            tone === 'danger' ? 'text-destructive' : tone === 'primary' ? 'text-primary' : 'text-muted-foreground/70',
          )}
          aria-hidden="true"
        />
      </div>
      <p
        className={cn(
          'display mt-3 text-[2rem] leading-none tracking-tight tabular-nums',
          tone === 'danger' && 'text-destructive',
        )}
      >
        {value}
      </p>
      <p className="mt-2.5 text-[12.5px] leading-snug text-muted-foreground">{hint}</p>
    </div>
  )
}

function MonthlyChart({ data, currency }: { data: DashboardResponse['monthly']; currency: string }) {
  const max = Math.max(1, ...data.map((entry) => entry.total))
  const summary = data
    .map((entry) => `${monthLabel(entry.month)} ${formatCompactMoney(entry.total, currency)}`)
    .join(', ')
  return (
    <div>
      <div className="flex h-48 items-end gap-2 sm:gap-3" role="img" aria-label={`Monthly purchase value: ${summary}`}>
        {data.map((entry, index) => {
          const height = entry.total > 0 ? Math.max(7, Math.round((entry.total / max) * 100)) : 0
          const current = index === data.length - 1
          return (
            <div
              key={entry.month}
              className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
              title={`${monthLabel(entry.month)}: ${formatMoney(entry.total, currency)} · ${entry.count} bill${entry.count === 1 ? '' : 's'}`}
            >
              <span className="hidden text-[10px] leading-none whitespace-nowrap text-muted-foreground tabular-nums sm:block">
                {entry.total > 0 ? formatCompactMoney(entry.total, currency) : '—'}
              </span>
              <span className="text-[10px] leading-none whitespace-nowrap text-muted-foreground tabular-nums sm:hidden">
                {entry.total > 0 ? formatCompactMoney(entry.total, currency).replace(currency, '').trim() : '—'}
              </span>
              <div
                className={cn(
                  'w-full max-w-11 rounded-t-[3px] transition-colors',
                  current ? 'bg-primary' : 'bg-primary/45 group-hover:bg-primary/75',
                )}
                style={{ height: `${height}%` }}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex gap-2 border-t border-border pt-2 sm:gap-3">
        {data.map((entry) => (
          <span key={entry.month} className="flex-1 text-center text-[11px] tracking-wide text-muted-foreground uppercase">
            {monthLabel(entry.month)}
          </span>
        ))}
      </div>
    </div>
  )
}

function Onboarding() {
  return (
    <div className="rounded-2xl border border-border bg-card p-6 sm:p-9">
      <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Start here</p>
      <h2 className="display mt-2 max-w-xl text-2xl leading-tight text-balance sm:text-[1.8rem]">
        Bring in your first purchase bill and watch it get checked.
      </h2>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Upload a PDF or a photo of a bill. PurchaseScan reads the supplier, line items, tax and totals, tests the
        arithmetic, and holds anything doubtful until you approve it.
      </p>
      <ol className="mt-7 grid gap-5 border-t border-border pt-6 sm:grid-cols-3">
        {[
          ['Upload', 'Drop a PDF, PNG or JPG bill — or process one of the sample bills.'],
          ['Review', 'Check the extracted fields and totals. Fix anything flagged.'],
          ['Approve & export', 'Sign off, then export JSON, Excel, CSV or PDF.'],
        ].map(([title, detail], index) => (
          <li key={title}>
            <span className="text-[11px] font-semibold tracking-widest text-muted-foreground tabular-nums">
              0{index + 1}
            </span>
            <p className="display mt-1 text-base font-semibold">{title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{detail}</p>
          </li>
        ))}
      </ol>
      <div className="mt-8 flex flex-wrap gap-2.5">
        <Button nativeButton={false} render={<Link href="/upload" />} className="h-10 px-4 text-sm">
          <UploadCloud className="size-4" aria-hidden="true" />
          Upload a bill
        </Button>
        <Button nativeButton={false} variant="outline" render={<Link href="/invoices" />} className="h-10 px-4 text-sm">
          Browse invoices
        </Button>
      </div>
    </div>
  )
}

export function DashboardClient() {
  const { data, error, isLoading } = useSWR<DashboardResponse>('/api/v1/dashboard', swrFetcher, {
    refreshInterval: (latest) => (latest && latest.in_progress > 0 ? 2000 : 0),
    keepPreviousData: true,
  })

  if (isLoading && !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-16 w-72" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-32 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
        <CircleAlert className="mb-2 size-5" aria-hidden="true" />
        Could not load the dashboard. Refresh the page to try again.
      </div>
    )
  }

  const currency = data.currency
  const waiting = data.counts.NEEDS_REVIEW + data.counts.EXTRACTED
  const queue = data.recent.filter((invoice) => invoice.status === 'NEEDS_REVIEW' || invoice.status === 'EXTRACTED')
  const approvedThisMonth = data.monthly[data.monthly.length - 1]?.count ?? 0

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Overview"
        title="Your purchase desk"
        description="Every bill from upload to approved export, with the arithmetic checked along the way."
        actions={
          <>
            <Button nativeButton={false} variant="outline" render={<Link href="/export" />} className="h-9 px-3.5 text-[13px]">
              Export center
            </Button>
            <Button nativeButton={false} render={<Link href="/upload" />} className="h-9 px-3.5 text-[13px]">
              <UploadCloud className="size-4" aria-hidden="true" />
              Upload bills
            </Button>
          </>
        }
      />

      {data.total_invoices === 0 ? (
        <Onboarding />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Bills in workspace"
              value={String(data.total_invoices)}
              hint={`${data.counts.NEEDS_REVIEW} need review · ${data.in_progress} being read`}
              icon={ReceiptText}
            />
            <StatCard
              label="Approved value"
              value={formatCompactMoney(data.approved_value, currency)}
              hint={`${data.counts.APPROVED} approved bill${data.counts.APPROVED === 1 ? '' : 's'} ready to export`}
              icon={FileCheck2}
              tone="primary"
            />
            <StatCard
              label="Waiting for review"
              value={String(waiting)}
              hint={`${formatCompactMoney(data.pending_value, currency)} in bills awaiting sign-off`}
              icon={TriangleAlert}
            />
            <StatCard
              label="Failed jobs"
              value={String(data.failed_jobs)}
              hint={
                data.failed_jobs > 0
                  ? 'Open a failed bill and reprocess it from the original file.'
                  : 'No bill has failed processing.'
              }
              icon={CircleAlert}
              tone={data.failed_jobs > 0 ? 'danger' : 'default'}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
            <section className="min-w-0 rounded-xl border border-border bg-card p-5 sm:p-6">
              <div className="mb-5 flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="display text-lg leading-tight">Purchase value</h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">Last six months, by invoice date</p>
                </div>
                <p className="text-[12px] text-muted-foreground">{approvedThisMonth} bill(s) this month</p>
              </div>
              <MonthlyChart data={data.monthly} currency={currency} />
            </section>

            <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 sm:p-6">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="display text-lg leading-tight">Next to review</h2>
                <Link href="/invoices?status=NEEDS_REVIEW" className="text-[12.5px] text-primary hover:underline">
                  View all
                </Link>
              </div>
              {queue.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border px-4 py-8 text-center">
                  <FileCheck2 className="mb-2 size-5 text-primary" aria-hidden="true" />
                  <p className="text-sm font-medium">Nothing is waiting.</p>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">
                    {data.counts.APPROVED > 0
                      ? 'Every read bill has been signed off.'
                      : 'Upload a bill to get started.'}
                  </p>
                </div>
              ) : (
                <ul className="-mx-2 flex-1 divide-y divide-border">
                  {queue.slice(0, 5).map((invoice) => (
                    <li key={invoice.id}>
                      <Link
                        href={`/invoices/${invoice.id}`}
                        className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-medium">
                            {invoice.supplier_name ?? 'Unknown supplier'}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                            {invoice.invoice_number ?? 'No number'} · {formatDate(invoice.invoice_date ?? invoice.created_at)}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2.5">
                          <span className="text-[13px] tabular-nums">{formatMoney(invoice.grand_total, invoice.currency)}</span>
                          <StatusBadge status={invoice.status} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-4 sm:px-6">
              <h2 className="display text-lg leading-tight">Latest bills</h2>
              <Link href="/invoices" className="inline-flex items-center gap-1 text-[12.5px] text-primary hover:underline">
                All invoices
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
            <ul className="divide-y divide-border border-t border-border">
              {data.recent.map((invoice) => (
                <li key={invoice.id}>
                  <Link
                    href={`/invoices/${invoice.id}`}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-muted/50 sm:grid-cols-[1.4fr_0.8fr_0.7fr_auto] sm:px-6"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium">
                        {invoice.supplier_name ?? invoice.original_file_name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                        {invoice.invoice_number ?? 'Number pending'}
                      </span>
                    </span>
                    <span className="hidden text-[13px] text-muted-foreground sm:block">
                      {formatDate(invoice.invoice_date ?? invoice.created_at)}
                    </span>
                    <span className="hidden text-right text-[13px] font-medium tabular-nums sm:block">
                      {formatMoney(invoice.grand_total, invoice.currency)}
                    </span>
                    <span className="flex items-center justify-end gap-3">
                      <StatusBadge status={invoice.status} />
                      <ArrowUpRight className="size-4 text-muted-foreground/60" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  )
}
