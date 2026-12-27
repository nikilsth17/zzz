import type { z } from 'zod'
import { get, run } from './db'
import {
  findDuplicateInvoice,
  getInvoice,
  listExtractionLogs,
  logExtraction,
  replaceInvoiceItems,
  updateInvoice,
  upsertProduct,
  upsertSupplier,
  type EditableItem,
  type InvoiceFieldPatch,
} from './repo'
import { computeItem, computeTotals, fromMinor, toMinor } from './money'
import { ApiError } from './http'
import { blockingIssues, statusFromIssues, validateInvoice } from './validation'
import type { invoiceUpdateSchema } from './schemas'
import type { AuthContext, InvoiceStatus, InvoiceSummary, InvoiceWithItems, ValidationIssue } from './types'

export interface InvoiceItemView {
  id: string
  product_id: string | null
  product_name: string
  quantity: number
  unit: string | null
  unit_price: number
  discount: number
  tax_rate: number
  line_total: number
  net_amount: number
}

export interface ExtractionLogView {
  id: string
  action: string
  created_at: string
  raw_text: string | null
  raw_output: Record<string, unknown> | null
  details: Record<string, unknown> | null
}

export interface InvoiceView {
  id: string
  status: InvoiceStatus
  created_at: string
  updated_at: string
  approved_at: string | null
  processing_note: string | null
  invoice_number: string | null
  invoice_date: string | null
  currency: string
  supplier: {
    id: string | null
    name: string | null
    tax_number: string | null
  }
  subtotal: number
  discount_total: number
  tax_total: number
  grand_total: number
  items: InvoiceItemView[]
  computed: {
    subtotal: number
    discount_total: number
    tax_total: number
    grand_total: number
  }
  issues: ValidationIssue[]
  blocking_count: number
  warning_count: number
  file: {
    name: string
    mime: string
    size: number
    pages: number | null
  }
  can_approve: boolean
  logs?: ExtractionLogView[]
}

function toItemViews(invoice: InvoiceWithItems) {
  return invoice.items.map((item) => {
    const computed = computeItem(item)
    return {
      id: item.id,
      product_id: item.product_id,
      product_name: item.product_name,
      quantity: item.quantity,
      unit: item.unit,
      unit_price: fromMinor(item.unit_price_minor),
      discount: fromMinor(item.discount_minor),
      tax_rate: item.tax_rate,
      line_total: fromMinor(item.line_total_minor),
      net_amount: fromMinor(computed.net_minor),
    }
  })
}

export function evaluateInvoiceIssues(invoice: InvoiceWithItems): ValidationIssue[] {
  const duplicate = findDuplicateInvoice(
    invoice.company_id,
    invoice.invoice_number,
    invoice.supplier_name,
    invoice.id,
  )
  return validateInvoice({
    invoice: {
      invoice_number: invoice.invoice_number,
      invoice_date: invoice.invoice_date,
      supplier_name: invoice.supplier_name,
      supplier_tax_number: invoice.supplier_tax_number,
      subtotal_minor: invoice.subtotal_minor,
      discount_total_minor: invoice.discount_total_minor,
      tax_total_minor: invoice.tax_total_minor,
      grand_total_minor: invoice.grand_total_minor,
    },
    items: invoice.items.map((item) => ({
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price_minor: item.unit_price_minor,
      discount_minor: item.discount_minor,
      tax_rate: item.tax_rate,
      line_total_minor: item.line_total_minor,
    })),
    duplicate: duplicate ? { id: duplicate.id, invoice_number: duplicate.invoice_number } : null,
  })
}

export function toInvoiceView(invoice: InvoiceWithItems, includeLogs = false): InvoiceView {
  const issues = evaluateInvoiceIssues(invoice)
  const computed = computeTotals(
    invoice.items.map((item) => ({
      quantity: item.quantity,
      unit_price_minor: item.unit_price_minor,
      discount_minor: item.discount_minor,
      tax_rate: item.tax_rate,
    })),
  )
  const blocking = blockingIssues(issues)
  return {
    id: invoice.id,
    status: invoice.status,
    created_at: invoice.created_at,
    updated_at: invoice.updated_at,
    approved_at: invoice.approved_at,
    processing_note: invoice.processing_note,
    invoice_number: invoice.invoice_number,
    invoice_date: invoice.invoice_date,
    currency: invoice.currency,
    supplier: {
      id: invoice.supplier_id,
      name: invoice.supplier_name,
      tax_number: invoice.supplier_tax_number,
    },
    subtotal: fromMinor(invoice.subtotal_minor),
    discount_total: fromMinor(invoice.discount_total_minor),
    tax_total: fromMinor(invoice.tax_total_minor),
    grand_total: fromMinor(invoice.grand_total_minor),
    items: toItemViews(invoice),
    computed: {
      subtotal: fromMinor(computed.subtotal_minor),
      discount_total: fromMinor(computed.discount_total_minor),
      tax_total: fromMinor(computed.tax_total_minor),
      grand_total: fromMinor(computed.grand_total_minor),
    },
    issues,
    blocking_count: blocking.length,
    warning_count: issues.length - blocking.length,
    file: {
      name: invoice.original_file_name,
      mime: invoice.file_mime,
      size: invoice.file_size,
      pages: invoice.file_pages,
    },
    can_approve: invoice.status !== 'APPROVED' && blocking.length === 0,
    logs: includeLogs
      ? listExtractionLogs(invoice.id, invoice.company_id).map((log) => ({
          id: log.id,
          action: log.action,
          created_at: log.created_at,
          raw_text: log.raw_text,
          raw_output: log.raw_output,
          details: log.details,
        }))
      : undefined,
  }
}

export function getInvoiceView(companyId: string, invoiceId: string, includeLogs = false): InvoiceView | null {
  const invoice = getInvoice(invoiceId, companyId)
  if (!invoice) return null
  return toInvoiceView(invoice, includeLogs)
}

interface SummarySource {
  id: string
  status: InvoiceStatus
  invoice_number: string | null
  invoice_date: string | null
  supplier_id: string | null
  supplier_name: string | null
  currency: string
  subtotal_minor: number
  discount_total_minor: number
  tax_total_minor: number
  grand_total_minor: number
  original_file_name: string
  created_at: string
  updated_at: string
  approved_at: string | null
}

export function toInvoiceSummary(invoice: SummarySource): InvoiceSummary {
  return {
    id: invoice.id,
    status: invoice.status,
    invoice_number: invoice.invoice_number,
    invoice_date: invoice.invoice_date,
    supplier_id: invoice.supplier_id,
    supplier_name: invoice.supplier_name,
    currency: invoice.currency,
    subtotal: fromMinor(invoice.subtotal_minor),
    discount_total: fromMinor(invoice.discount_total_minor),
    tax_total: fromMinor(invoice.tax_total_minor),
    grand_total: fromMinor(invoice.grand_total_minor),
    original_file_name: invoice.original_file_name,
    created_at: invoice.created_at,
    updated_at: invoice.updated_at,
    approved_at: invoice.approved_at,
  }
}

function mergeItemsExisting(invoice: InvoiceWithItems): EditableItem[] {
  return invoice.items.map((item) => ({
    product_name: item.product_name,
    quantity: item.quantity,
    unit: item.unit,
    unit_price_minor: item.unit_price_minor,
    discount_minor: item.discount_minor,
    tax_rate: item.tax_rate,
    product_id: item.product_id,
  }))
}

export function updateInvoiceFromInput(
  auth: AuthContext,
  invoiceId: string,
  input: z.infer<typeof invoiceUpdateSchema>,
): InvoiceView {
  const existing = getInvoice(invoiceId, auth.company.id)
  if (!existing) throw new ApiError('Invoice not found.', 404)
  if (existing.status === 'UPLOADED' || existing.status === 'PROCESSING') {
    throw new ApiError('Invoice is still being processed. Try again in a moment.', 409)
  }
  if (existing.status === 'FAILED') {
    throw new ApiError('This invoice failed processing. Reprocess it before editing.', 409)
  }

  const items: EditableItem[] = input.items
    ? input.items.map((item) => ({
        product_name: item.product_name,
        quantity: item.quantity,
        unit: item.unit ?? null,
        unit_price_minor: toMinor(item.unit_price),
        discount_minor: toMinor(item.discount),
        tax_rate: item.tax_rate,
        product_id: item.product_id ?? null,
      }))
    : mergeItemsExisting(existing)

  const computed = computeTotals(items)
  const hasStatedTotals =
    input.subtotal !== undefined ||
    input.discount_total !== undefined ||
    input.tax_total !== undefined ||
    input.grand_total !== undefined
  const autoTotals = input.auto_totals === true || (Boolean(input.items) && !hasStatedTotals)

  const subtotalMinor = autoTotals
    ? computed.subtotal_minor
    : input.subtotal !== undefined
      ? toMinor(input.subtotal)
      : existing.subtotal_minor
  const discountMinor = autoTotals
    ? computed.discount_total_minor
    : input.discount_total !== undefined
      ? toMinor(input.discount_total)
      : existing.discount_total_minor
  const taxMinor = autoTotals
    ? computed.tax_total_minor
    : input.tax_total !== undefined
      ? toMinor(input.tax_total)
      : existing.tax_total_minor
  const grandMinor = autoTotals
    ? computed.grand_total_minor
    : input.grand_total !== undefined
      ? toMinor(input.grand_total)
      : existing.grand_total_minor

  const nextNumber = input.invoice_number !== undefined ? input.invoice_number : existing.invoice_number
  const nextSupplierName = input.supplier_name !== undefined ? input.supplier_name : existing.supplier_name
  const nextSupplierTax =
    input.supplier_tax_number !== undefined ? input.supplier_tax_number : existing.supplier_tax_number
  const nextDate = input.invoice_date !== undefined ? input.invoice_date : existing.invoice_date
  const nextCurrency = input.currency ?? existing.currency

  let supplierId = existing.supplier_id
  if (nextSupplierName !== existing.supplier_name || nextSupplierTax !== existing.supplier_tax_number) {
    supplierId = null
    if (nextSupplierName) {
      const match = upsertSupplierLookup(auth.company.id, nextSupplierName)
      supplierId = match
    }
  }

  let nextStatus: InvoiceStatus
  const wasApproved = existing.status === 'APPROVED'
  const candidate = { ...existing, invoice_number: nextNumber, supplier_name: nextSupplierName }
  const duplicate = findDuplicateInvoice(auth.company.id, candidate.invoice_number, candidate.supplier_name, existing.id)
  const issues = validateInvoice({
    invoice: {
      invoice_number: nextNumber,
      invoice_date: nextDate,
      supplier_name: nextSupplierName,
      supplier_tax_number: nextSupplierTax,
      subtotal_minor: subtotalMinor,
      discount_total_minor: discountMinor,
      tax_total_minor: taxMinor,
      grand_total_minor: grandMinor,
    },
    items: items.map((item) => ({ ...item, line_total_minor: computeItem(item).line_total_minor })),
    duplicate: duplicate ? { id: duplicate.id, invoice_number: duplicate.invoice_number } : null,
  })
  nextStatus = statusFromIssues(issues)
  if (wasApproved) {
    // Any correction to an approved invoice sends it back through review.
    nextStatus = issues.length > 0 ? 'NEEDS_REVIEW' : 'EXTRACTED'
  }

  const patch: InvoiceFieldPatch = {
    invoice_number: nextNumber || null,
    invoice_date: nextDate || null,
    supplier_name: nextSupplierName || null,
    supplier_tax_number: nextSupplierTax || null,
    supplier_id: supplierId,
    currency: nextCurrency,
    subtotal_minor: subtotalMinor,
    discount_total_minor: discountMinor,
    tax_total_minor: taxMinor,
    grand_total_minor: grandMinor,
    status: nextStatus,
  }
  if (wasApproved) {
    patch.approved_at = null
    patch.approved_by = null
  }

  replaceInvoiceItems(existing.id, items)
  updateInvoice(existing.id, auth.company.id, patch)

  logExtraction({
    invoiceId: existing.id,
    companyId: auth.company.id,
    action: 'edit',
    details: {
      before: {
        invoice_number: existing.invoice_number,
        invoice_date: existing.invoice_date,
        supplier_name: existing.supplier_name,
        subtotal: fromMinor(existing.subtotal_minor),
        discount_total: fromMinor(existing.discount_total_minor),
        tax_total: fromMinor(existing.tax_total_minor),
        grand_total: fromMinor(existing.grand_total_minor),
        items: existing.items.length,
      },
      after: {
        invoice_number: patch.invoice_number,
        invoice_date: patch.invoice_date,
        supplier_name: patch.supplier_name,
        subtotal: fromMinor(subtotalMinor),
        discount_total: fromMinor(discountMinor),
        tax_total: fromMinor(taxMinor),
        grand_total: fromMinor(grandMinor),
        items: items.length,
      },
      reopened: wasApproved,
    },
    createdBy: auth.user.id,
  })

  return toInvoiceView(getInvoice(existing.id, auth.company.id)!)
}

function upsertSupplierLookup(companyId: string, name: string): string | null {
  const row = get<{ id: string }>(
    `SELECT id FROM suppliers WHERE company_id = ? AND lower(name) = lower(?)`,
    companyId,
    name.trim(),
  )
  return row?.id ?? null
}

export function approveInvoice(auth: AuthContext, invoiceId: string): InvoiceView {
  const existing = getInvoice(invoiceId, auth.company.id)
  if (!existing) throw new ApiError('Invoice not found.', 404)
  if (existing.status === 'APPROVED') return toInvoiceView(existing)
  if (existing.status === 'PROCESSING' || existing.status === 'UPLOADED') {
    throw new ApiError('Invoice is still being processed. Try again in a moment.', 409)
  }
  if (existing.status === 'FAILED') {
    throw new ApiError('This invoice failed processing. Reprocess it before approving.', 409)
  }
  if (!existing.items.length && existing.grand_total_minor <= 0) {
    throw new ApiError('Add line items or totals before approving this invoice.', 422)
  }

  const issues = evaluateInvoiceIssues(existing)
  const blocking = blockingIssues(issues)
  if (blocking.length > 0) {
    throw new ApiError('Resolve the blocking issues before approving this invoice.', 422, {
      issues: blocking,
    })
  }
  if (!existing.supplier_name) {
    throw new ApiError('Supplier name is required before approval.', 422)
  }

  const supplier = upsertSupplier(auth.company.id, {
    name: existing.supplier_name,
    tax_number: existing.supplier_tax_number,
  })

  for (const item of existing.items) {
    const product = upsertProduct(auth.company.id, { name: item.product_name, unit: item.unit })
    run(
      `UPDATE invoice_items SET product_id = ? WHERE id = ?`,
      product.id,
      item.id,
    )
  }

  const now = new Date().toISOString()
  updateInvoice(existing.id, auth.company.id, {
    supplier_id: supplier.id,
    status: 'APPROVED',
    approved_at: now,
    approved_by: auth.user.id,
  })
  logExtraction({
    invoiceId: existing.id,
    companyId: auth.company.id,
    action: 'approve',
    details: {
      approved_by: auth.user.email,
      invoice_number: existing.invoice_number,
      grand_total: fromMinor(existing.grand_total_minor),
      warnings: issues.length,
      supplier_id: supplier.id,
    },
    createdBy: auth.user.id,
  })

  return toInvoiceView(getInvoice(existing.id, auth.company.id)!)
}
