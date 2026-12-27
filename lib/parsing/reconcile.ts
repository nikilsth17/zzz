import { computeTotals } from '../money'
import type { ParsedInvoiceDraft, ParsedItemDraft } from '../types'

type TotalsFields = Pick<
  ParsedInvoiceDraft,
  'subtotal_minor' | 'discount_total_minor' | 'tax_total_minor' | 'grand_total_minor'
>

/** How far a candidate item list is from the totals printed on the bill. */
function itemsError(items: ParsedItemDraft[], totals: TotalsFields): number {
  if (items.length === 0) return Number.POSITIVE_INFINITY
  const computed = computeTotals(
    items.map((item) => ({
      quantity: item.quantity,
      unit_price_minor: item.unit_price_minor,
      discount_minor: item.discount_minor,
      tax_rate: item.tax_rate,
    })),
  )
  let error = 0
  let compared = 0
  const check = (computedMinor: number, statedMinor: number | null) => {
    if (statedMinor === null || statedMinor === 0) return
    compared += 1
    error += Math.abs(computedMinor - statedMinor) / Math.max(1, Math.abs(statedMinor))
  }
  check(computed.grand_total_minor, totals.grand_total_minor)
  check(computed.subtotal_minor, totals.subtotal_minor)
  check(computed.tax_total_minor, totals.tax_total_minor)
  check(computed.discount_total_minor, totals.discount_total_minor)
  return compared === 0 ? 0.5 : error
}

/**
 * Merges two OCR passes of the same document. The primary pass is optimised
 * for table rows; the fallback pass recovers large letterheads the primary
 * pass skipped. Line items are taken from whichever pass reconciles with the
 * printed totals.
 */
export function reconcileDrafts(
  primary: ParsedInvoiceDraft,
  fallback: ParsedInvoiceDraft,
): ParsedInvoiceDraft {
  const merged: ParsedInvoiceDraft = {
    ...primary,
    invoice_number: primary.invoice_number ?? fallback.invoice_number,
    invoice_date: primary.invoice_date ?? fallback.invoice_date,
    supplier_name: primary.supplier_name ?? fallback.supplier_name,
    supplier_tax_number: primary.supplier_tax_number ?? fallback.supplier_tax_number,
    supplier_address: primary.supplier_address ?? fallback.supplier_address,
    currency: primary.currency ?? fallback.currency,
    subtotal_minor: primary.subtotal_minor ?? fallback.subtotal_minor,
    discount_total_minor: primary.discount_total_minor ?? fallback.discount_total_minor,
    tax_total_minor: primary.tax_total_minor ?? fallback.tax_total_minor,
    grand_total_minor: primary.grand_total_minor ?? fallback.grand_total_minor,
    detected_tax_rate: primary.detected_tax_rate ?? fallback.detected_tax_rate,
    items: primary.items,
    notes: [...primary.notes],
  }

  const primaryError = itemsError(primary.items, merged)
  const fallbackError = itemsError(fallback.items, merged)
  if (primary.items.length === 0 && fallback.items.length > 0) {
    merged.items = fallback.items
  } else if (
    fallback.items.length > 0 &&
    fallbackError + 0.005 < primaryError &&
    fallbackError < 0.02
  ) {
    merged.items = fallback.items
  }

  for (const note of fallback.notes) {
    if (!merged.notes.includes(note)) merged.notes.push(note)
  }
  merged.notes.push('Two OCR passes were reconciled to recover fields from a mixed layout.')
  return merged
}

export function isDraftComplete(draft: ParsedInvoiceDraft): boolean {
  return Boolean(
    draft.invoice_number &&
      draft.invoice_date &&
      draft.supplier_name &&
      draft.grand_total_minor !== null &&
      draft.items.length > 0,
  )
}
