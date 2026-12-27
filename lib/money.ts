/**
 * All monetary values are stored as integer minor units (paisa/cents) so that
 * no floating point drift ever reaches the ledger. Quantities and tax rates
 * stay as floats because they are not money.
 */

export const CURRENCY_SYMBOLS: Record<string, string> = {
  NPR: 'Rs.',
  INR: 'Rs.',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AUD: 'A$',
  CAD: 'C$',
  AED: 'AED',
  CNY: '¥',
}

export function currencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency.toUpperCase()] ?? currency.toUpperCase()
}

export function toMinor(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''))
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

export function minorOrNull(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100)
}

export function fromMinor(minor: number | null | undefined): number {
  if (minor === null || minor === undefined) return 0
  return Math.round(Number(minor)) / 100
}

export function formatMinor(minor: number | null | undefined, currency = 'NPR'): string {
  const value = fromMinor(minor)
  return `${currencySymbol(currency)} ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/** Reads a human number from OCR text: handles thousands separators and stray symbols. */
export function parseNumberToken(token: string | null | undefined): number | null {
  if (!token) return null
  // Drop any leading currency prefix ("Rs.", "$", "NPR") before collecting digits,
  // otherwise the dot in "Rs." is mistaken for a decimal separator.
  let cleaned = token
    .trim()
    .replace(/^[^\d-]+/, '')
    .replace(/[^\d.,\-]/g, '')
  if (!cleaned) return null
  const lastComma = cleaned.lastIndexOf(',')
  const lastDot = cleaned.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal separator.
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.')
    } else {
      cleaned = cleaned.replace(/,/g, '')
    }
  } else if (lastComma > -1) {
    const decimals = cleaned.length - lastComma - 1
    cleaned = decimals === 3 ? cleaned.replace(/,/g, '') : cleaned.replace(/,/g, '.')
  }
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export interface ComputedItem {
  net_minor: number
  tax_minor: number
  line_total_minor: number
}

export function computeItem(item: {
  quantity: number
  unit_price_minor: number
  discount_minor: number
  tax_rate: number
}): ComputedItem {
  const gross = Math.round(item.quantity * item.unit_price_minor)
  const net = gross - item.discount_minor
  const tax = Math.round((net * item.tax_rate) / 100)
  return {
    net_minor: net,
    tax_minor: tax,
    line_total_minor: net + tax,
  }
}

export interface ComputedTotals {
  subtotal_minor: number
  discount_total_minor: number
  tax_total_minor: number
  grand_total_minor: number
}

/** Tax-exclusive calculation used across parsing, validation and exports. */
export function computeTotals(
  items: Array<{
    quantity: number
    unit_price_minor: number
    discount_minor: number
    tax_rate: number
  }>,
): ComputedTotals {
  let gross = 0
  let discount = 0
  let tax = 0
  for (const item of items) {
    gross += Math.round(item.quantity * item.unit_price_minor)
    discount += item.discount_minor
    tax += computeItem(item).tax_minor
  }
  return {
    subtotal_minor: gross,
    discount_total_minor: discount,
    tax_total_minor: tax,
    grand_total_minor: gross - discount + tax,
  }
}

export function minorToDecimalString(minor: number): string {
  return fromMinor(minor).toFixed(2)
}
