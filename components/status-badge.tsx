import { AlertTriangle, CircleCheck, Loader2, TriangleAlert } from 'lucide-react'
import { STATUS_LABELS } from '@/lib/format'
import type { InvoiceStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export function StatusBadge({ status, className }: { status: InvoiceStatus; className?: string }) {
  if (status === 'APPROVED') {
    return (
      <span
        className={cn(
          'stamp-ink inline-flex -rotate-2 items-center gap-1 rounded-sm px-2 py-0.5 text-[10.5px] leading-4',
          className,
        )}
      >
        <CircleCheck className="size-3" aria-hidden="true" />
        Approved
      </span>
    )
  }
  const tone =
    status === 'NEEDS_REVIEW'
      ? 'border-destructive/30 bg-destructive/10 text-destructive'
      : status === 'FAILED'
        ? 'border-destructive bg-destructive text-destructive-foreground'
        : status === 'EXTRACTED'
          ? 'border-primary/25 bg-primary/10 text-primary'
          : 'border-border bg-muted text-muted-foreground'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tone,
        className,
      )}
    >
      {status === 'PROCESSING' || status === 'UPLOADED' ? (
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      ) : status === 'NEEDS_REVIEW' ? (
        <TriangleAlert className="size-3" aria-hidden="true" />
      ) : status === 'FAILED' ? (
        <AlertTriangle className="size-3" aria-hidden="true" />
      ) : null}
      {STATUS_LABELS[status]}
    </span>
  )
}
