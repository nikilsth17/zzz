import type { InvoiceStatus } from './types'

export function formatMoney(value: number | null | undefined, currency = 'NPR'): string {
  const amount = Number(value ?? 0)
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

export function formatCompactMoney(value: number | null | undefined, currency = 'NPR'): string {
  const amount = Number(value ?? 0)
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      notation: amount >= 100000 ? 'compact' : 'standard',
      maximumFractionDigits: amount >= 100000 ? 1 : 0,
    }).format(amount)
  } catch {
    return `${currency} ${Math.round(amount)}`
  }
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number)
  if (!year || !m) return month
  return new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(new Date(year, m - 1, 1))
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  UPLOADED: 'Queued',
  PROCESSING: 'Reading',
  EXTRACTED: 'Extracted',
  NEEDS_REVIEW: 'Needs review',
  APPROVED: 'Approved',
  FAILED: 'Failed',
}

export const STATUS_OPTIONS: Array<{ value: InvoiceStatus | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'NEEDS_REVIEW', label: 'Needs review' },
  { value: 'EXTRACTED', label: 'Extracted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PROCESSING', label: 'Reading' },
  { value: 'FAILED', label: 'Failed' },
]

export const CURRENCIES = ['NPR', 'INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'AED']

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}
