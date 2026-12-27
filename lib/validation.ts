import { computeItem, computeTotals, fromMinor } from './money'
import type { ValidationIssue } from './types'

export interface ValidationInvoiceInput {
  invoice_number: string | null
  invoice_date: string | null
  supplier_name: string | null
  supplier_tax_number?: string | null
  subtotal_minor: number
  discount_total_minor: number
  tax_total_minor: number
  grand_total_minor: number
}

export interface ValidationItemInput {
  product_name: string
  quantity: number
  unit_price_minor: number
  discount_minor: number
  tax_rate: number
  line_total_minor?: number
}

export interface ValidationInput {
  invoice: ValidationInvoiceInput
  items: ValidationItemInput[]
  duplicate?: { id: string; invoice_number: string | null } | null
  today?: Date
}

export function validateInvoice(input: ValidationInput): ValidationIssue[] {
  const { invoice, items } = input
  const issues: ValidationIssue[] = []

  if (!invoice.invoice_number || invoice.invoice_number.trim() === '') {
    issues.push({
      code: 'INVOICE_NUMBER_MISSING',
      field: 'invoice_number',
      message: 'Invoice number is missing.',
      severity: 'blocking',
    })
  }
  if (!invoice.invoice_date || invoice.invoice_date.trim() === '') {
    issues.push({
      code: 'INVOICE_DATE_MISSING',
      field: 'invoice_date',
      message: 'Invoice date is missing.',
      severity: 'blocking',
    })
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(invoice.invoice_date) || Number.isNaN(Date.parse(invoice.invoice_date))) {
    issues.push({
      code: 'INVOICE_DATE_INVALID',
      field: 'invoice_date',
      message: 'Invoice date is not a valid date.',
      severity: 'blocking',
    })
  } else {
    const today = input.today ?? new Date()
    const parsed = new Date(`${invoice.invoice_date}T00:00:00Z`)
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    if (parsed.getTime() > todayUtc + 24 * 60 * 60 * 1000) {
      issues.push({
        code: 'INVOICE_DATE_FUTURE',
        field: 'invoice_date',
        message: 'Invoice date is in the future. Confirm it is correct.',
        severity: 'warning',
      })
    }
  }
  if (!invoice.supplier_name || invoice.supplier_name.trim() === '') {
    issues.push({
      code: 'SUPPLIER_MISSING',
      field: 'supplier_name',
      message: 'Supplier name is missing.',
      severity: 'blocking',
    })
  }
  if (input.duplicate) {
    issues.push({
      code: 'DUPLICATE_INVOICE',
      field: 'invoice_number',
      message: `Possible duplicate: invoice ${input.duplicate.invoice_number ?? 'with the same number'} from this supplier already exists.`,
      severity: 'blocking',
    })
  }

  const tolerance = Math.max(1, items.length)

  items.forEach((item, index) => {
    const label = item.product_name?.trim() || `Row ${index + 1}`
    if (!item.product_name || item.product_name.trim() === '') {
      issues.push({
        code: 'ITEM_NAME_MISSING',
        field: `items.${index}.product_name`,
        message: `Row ${index + 1} has no product name.`,
        severity: 'blocking',
      })
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      issues.push({
        code: 'ITEM_QTY_INVALID',
        field: `items.${index}.quantity`,
        message: `${label}: quantity must be greater than zero.`,
        severity: 'blocking',
      })
    }
    if (!Number.isFinite(item.unit_price_minor) || item.unit_price_minor < 0) {
      issues.push({
        code: 'ITEM_PRICE_INVALID',
        field: `items.${index}.unit_price_minor`,
        message: `${label}: unit price cannot be negative.`,
        severity: 'blocking',
      })
    }
    if (!Number.isFinite(item.discount_minor) || item.discount_minor < 0) {
      issues.push({
        code: 'ITEM_DISCOUNT_INVALID',
        field: `items.${index}.discount_minor`,
        message: `${label}: discount cannot be negative.`,
        severity: 'blocking',
      })
    }
    const gross = Math.round((item.quantity || 0) * (item.unit_price_minor || 0))
    if (item.discount_minor > gross && gross > 0) {
      issues.push({
        code: 'ITEM_DISCOUNT_EXCEEDS',
        field: `items.${index}.discount_minor`,
        message: `${label}: discount is larger than the line amount.`,
        severity: 'blocking',
      })
    }
    if (!Number.isFinite(item.tax_rate) || item.tax_rate < 0 || item.tax_rate > 100) {
      issues.push({
        code: 'ITEM_TAX_INVALID',
        field: `items.${index}.tax_rate`,
        message: `${label}: tax rate must be between 0 and 100.`,
        severity: 'blocking',
      })
    }
    if (typeof item.line_total_minor === 'number' && Number.isFinite(item.line_total_minor)) {
      const computed = computeItem(item)
      if (Math.abs(computed.line_total_minor - item.line_total_minor) > 1) {
        issues.push({
          code: 'LINE_TOTAL_MISMATCH',
          field: `items.${index}.line_total_minor`,
          message: `${label}: line total ${fromMinor(item.line_total_minor).toFixed(2)} does not match qty x price - discount + tax (${fromMinor(computed.line_total_minor).toFixed(2)}).`,
          severity: 'warning',
        })
      }
    }
  })

  if (items.length === 0) {
    issues.push({
      code: 'NO_LINE_ITEMS',
      field: 'items',
      message: 'No line items were extracted. Add the product rows before exporting.',
      severity: 'warning',
    })
  }

  if (invoice.grand_total_minor <= 0) {
    issues.push({
      code: 'GRAND_TOTAL_INVALID',
      field: 'grand_total_minor',
      message: 'Grand total is missing or zero.',
      severity: 'blocking',
    })
  }

  if (items.length > 0) {
    const computed = computeTotals(items)
    const computedNetSubtotal = computed.subtotal_minor - computed.discount_total_minor

    if (Math.abs(invoice.grand_total_minor - computed.grand_total_minor) > tolerance) {
      issues.push({
        code: 'GRAND_TOTAL_MISMATCH',
        field: 'grand_total_minor',
        message: `Grand total ${fromMinor(invoice.grand_total_minor).toFixed(2)} does not match items (${fromMinor(computed.grand_total_minor).toFixed(2)}).`,
        severity: 'warning',
      })
    }
    const subtotalMatches =
      Math.abs(invoice.subtotal_minor - computed.subtotal_minor) <= tolerance ||
      Math.abs(invoice.subtotal_minor - computedNetSubtotal) <= tolerance
    if (!subtotalMatches) {
      issues.push({
        code: 'SUBTOTAL_MISMATCH',
        field: 'subtotal_minor',
        message: `Subtotal ${fromMinor(invoice.subtotal_minor).toFixed(2)} does not match the item lines (${fromMinor(computed.subtotal_minor).toFixed(2)}).`,
        severity: 'warning',
      })
    }
    if (Math.abs(invoice.tax_total_minor - computed.tax_total_minor) > tolerance) {
      issues.push({
        code: 'TAX_TOTAL_MISMATCH',
        field: 'tax_total_minor',
        message: `Tax total ${fromMinor(invoice.tax_total_minor).toFixed(2)} does not match tax on the item lines (${fromMinor(computed.tax_total_minor).toFixed(2)}).`,
        severity: 'warning',
      })
    }
    if (Math.abs(invoice.discount_total_minor - computed.discount_total_minor) > tolerance) {
      issues.push({
        code: 'DISCOUNT_MISMATCH',
        field: 'discount_total_minor',
        message: `Discount total ${fromMinor(invoice.discount_total_minor).toFixed(2)} does not match discounts on the item lines (${fromMinor(computed.discount_total_minor).toFixed(2)}).`,
        severity: 'warning',
      })
    }
  }

  const statedGrand = invoice.subtotal_minor - invoice.discount_total_minor + invoice.tax_total_minor
  if (
    invoice.grand_total_minor > 0 &&
    Math.abs(statedGrand - invoice.grand_total_minor) > 1 &&
    items.length === 0
  ) {
    issues.push({
      code: 'TOTALS_INCONSISTENT',
      field: 'grand_total_minor',
      message: `Subtotal - discount + tax (${fromMinor(statedGrand).toFixed(2)}) does not equal the grand total (${fromMinor(invoice.grand_total_minor).toFixed(2)}).`,
      severity: 'warning',
    })
  }

  return issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'blocking' ? -1 : 1))
}

export function blockingIssues(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((issue) => issue.severity === 'blocking')
}

export function statusFromIssues(issues: ValidationIssue[]): 'EXTRACTED' | 'NEEDS_REVIEW' {
  return issues.length > 0 ? 'NEEDS_REVIEW' : 'EXTRACTED'
}
