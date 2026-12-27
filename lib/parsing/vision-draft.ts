import { minorOrNull, toMinor } from '../money'
import type { ParsedInvoiceDraft } from '../types'
import type { GeminiExtraction } from '../vision'

export function fieldValue(field: unknown): unknown {
  if (!field || typeof field !== 'object') return null
  return (field as { value?: unknown }).value ?? null
}

const text = (field: unknown) => fieldValue(field) as string | null
const num = (field: unknown) => fieldValue(field) as number | null

/** Turns "083/3/30" or "29-03-083" into YYYY-MM-DD. The calendar (BS or AD) is left as written. */
export function normalizeBillDate(value: string | null): string | null {
  if (!value) return null
  const latin = value.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)).trim()
  const parts = latin.split(/[-/.\s]+/)
  if (parts.length !== 3 || !parts.every((part) => /^\d+$/.test(part))) return null
  const yearFirst = parts[0].length >= 3
  const [y, month, d] = yearFirst ? parts : [...parts].reverse()
  const day = d
  if (y.length < 3) return null
  const year = y.length === 3 ? `2${y}` : y
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 32) return null
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

export function reconcileVisionDraft(draft: ParsedInvoiceDraft, vision: GeminiExtraction): ParsedInvoiceDraft {
  const notes = [...draft.notes]
  const items = vision.items.flatMap((item) => {
    const name = text(item.description)
    const amount = num(item.amount)
    const rate = num(item.unitPrice)
    if (!name && amount === null && rate === null) return []

    const quantity = num(item.quantity) ?? 1
    const discount = num(item.discount) ?? 0
    // Many pads leave Rate blank, so derive it from the line amount.
    const unitPrice = rate ?? (amount !== null && quantity > 0 ? (amount + discount) / quantity : 0)
    if (rate === null) notes.push(`Rate for "${name ?? 'an item'}" was not written; check the calculated value.`)
    if (num(item.quantity) === null) notes.push(`Quantity for "${name ?? 'an item'}" was unreadable; 1 was assumed.`)

    const unitPriceMinor = toMinor(unitPrice)
    const discountMinor = toMinor(discount)
    return [{
      product_name: name ?? 'Uncertain item description',
      quantity,
      unit: text(item.unit),
      unit_price_minor: unitPriceMinor,
      discount_minor: discountMinor,
      tax_rate: num(item.taxRate) ?? 0,
      net_minor: Math.max(0, Math.round(quantity * unitPriceMinor) - discountMinor),
    }]
  })

  notes.push(...vision.warnings)
  if (items.length > 0) notes.push('Line items were extracted or reconciled with Gemini Vision.')
  const date = text(vision.invoice.date)

  return {
    ...draft,
    invoice_number: text(vision.invoice.invoiceNumber) ?? draft.invoice_number,
    invoice_date: normalizeBillDate(date) ?? draft.invoice_date,
    supplier_name: text(vision.supplier.name) ?? draft.supplier_name,
    supplier_tax_number: text(vision.supplier.panNumber) ?? draft.supplier_tax_number,
    supplier_address: text(vision.supplier.address) ?? draft.supplier_address,
    currency: text(vision.currency) ?? draft.currency,
    subtotal_minor: minorOrNull(num(vision.totals.subtotal)),
    discount_total_minor: minorOrNull(num(vision.totals.discountTotal)),
    tax_total_minor: minorOrNull(num(vision.totals.vatAmount)),
    grand_total_minor: minorOrNull(num(vision.totals.grandTotal)),
    detected_tax_rate: null,
    items: items.length > 0 ? items : draft.items,
    notes,
  }
}
