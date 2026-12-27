import { get } from '../db'
import { uploadPath } from '../storage'
import { extractDocument } from '../ocr'
import { classifyDocument, extractWithGemini, type GeminiExtraction } from '../vision'
import { minorOrNull, toMinor } from '../money'
import { parseInvoiceText } from '../parsing/invoice-parser'
import { isDraftComplete, reconcileDrafts } from '../parsing/reconcile'
import { fieldValue, reconcileVisionDraft } from '../parsing/vision-draft'
import { statusFromIssues, validateInvoice } from '../validation'
import { computeItem, computeTotals } from '../money'
import {
  findDuplicateInvoice,
  logExtraction,
  replaceInvoiceItems,
  setInvoiceStatus,
  updateInvoice,
  type EditableItem,
} from '../repo'
import type { Company, InvoiceRecord, ParsedInvoiceDraft, Supplier } from '../types'

function toEditableItems(draft: ParsedInvoiceDraft): EditableItem[] {
  return draft.items.map((item) => ({
    product_name: item.product_name,
    quantity: item.quantity,
    unit: item.unit,
    unit_price_minor: item.unit_price_minor,
    discount_minor: item.discount_minor,
    tax_rate: item.tax_rate,
    product_id: null,
  }))
}

/**
 * Worker body: pull the stored file, extract text (PDF text layer or OCR),
 * parse fields, validate, then persist the result and status.
 */
export async function runInvoiceProcessing(invoiceId: string): Promise<void> {
  const invoice = get<InvoiceRecord>(`SELECT * FROM invoices WHERE id = ?`, invoiceId)
  if (!invoice) throw new Error('Invoice no longer exists.')
  const company = get<Company>(`SELECT * FROM companies WHERE id = ?`, invoice.company_id)
  const filePath = uploadPath(invoice.stored_name)

  setInvoiceStatus(invoiceId, 'PROCESSING')

  let extraction
  try {
    extraction = await extractDocument(filePath, invoice.file_mime)
  } catch (error) {
    extraction = {
      pages: [],
      rawText: '',
      engine: 'ocr unavailable',
      pageCount: invoice.file_mime === 'application/pdf' ? 1 : 1,
      confidence: null,
      notes: [error instanceof Error ? `OCR failed: ${error.message}` : 'OCR failed.'],
    }
  }

  const parseOptions = { defaultCurrency: company?.currency ?? invoice.currency ?? 'NPR' }
  let rawTextForLog = extraction.rawText
  let draft = parseInvoiceText(extraction.rawText, parseOptions)
  let fallbackUsed = false
  const classification = classifyDocument(
    invoice.file_mime,
    extraction.rawText,
    extraction.confidence,
    extraction.pages.map((page) => page.method),
  )

  if (!isDraftComplete(draft)) {
    // The primary pass favours clean table rows; mixed layouts sometimes need
    // a sparse-text pass to recover headings and totals from photographed bills.
    try {
      const fallback = await extractDocument(
        filePath,
        invoice.file_mime,
        { psm: invoice.file_mime === 'application/pdf' ? '4' : '11' },
      )
      const fallbackDraft = parseInvoiceText(fallback.rawText, parseOptions)
      draft = reconcileDrafts(draft, fallbackDraft)
      fallbackUsed = true
      rawTextForLog += `\n\n--- fallback OCR pass (${fallback.engine}) ---\n${fallback.rawText}`
    } catch (error) {
      console.error('[v0] Fallback OCR pass failed:', invoiceId, error)
      draft.notes.push('A second OCR pass was attempted but failed; verify the extracted fields.')
    }
  }

  let visionResult: Awaited<ReturnType<typeof extractWithGemini>> | null = null
  let visionConflicts: Array<{ field: string; vision: unknown; ocr: unknown }> = []
  const shouldUseGemini =
    classification === 'HANDWRITTEN' ||
    classification === 'MIXED' ||
    classification === 'SCANNED_PDF' ||
    classification === 'UNKNOWN' ||
    // A clean-looking scan of handwriting can pass as printed; ask Vision when fields are missing.
    (invoice.file_mime !== 'application/pdf' && !isDraftComplete(draft))

  if (shouldUseGemini) {
    const ocrDraft = draft
    visionResult = await extractWithGemini(filePath, invoice.file_mime, extraction.rawText)
    if (visionResult.ok) {
      draft = reconcileVisionDraft(draft, visionResult.data)
      visionConflicts = findVisionConflicts(ocrDraft, visionResult.data)
    } else {
      draft.notes.unshift(`Gemini unavailable: ${visionResult.error.message}`)
      // Low-confidence OCR of handwriting yields invented figures; leave them blank instead.
      if (invoice.file_mime !== 'application/pdf' && (extraction.confidence ?? 0) < 50) {
        draft = {
          ...draft,
          items: [],
          subtotal_minor: null,
          discount_total_minor: null,
          tax_total_minor: null,
          grand_total_minor: null,
        }
      }
    }
  }

  if (!extraction.rawText.trim() && !visionResult?.ok) {
    throw new Error('No readable text could be extracted and Gemini was unavailable. Open the invoice manually for review.')
  }

  logExtraction({
    invoiceId,
    companyId: invoice.company_id,
    action: 'extract',
    rawText: rawTextForLog,
    rawOutput: {
      engine: shouldUseGemini && visionResult?.ok ? 'hybrid: gemini vision + tesseract/pdf' : extraction.engine,
      fallbackUsed,
      classification,
      selectedEngine: shouldUseGemini && visionResult?.ok ? 'GEMINI_VISION' : 'OCR_DETERMINISTIC',
      gemini: visionResult
        ? visionResult.ok
          ? { success: true, model: visionResult.model, durationMs: visionResult.durationMs, documentType: visionResult.data.documentType, warnings: visionResult.data.warnings }
          : { success: false, model: visionResult.model, durationMs: visionResult.durationMs, error: visionResult.error }
        : { success: false, skipped: true, reason: 'Printed or digital document used the deterministic pipeline.' },
      preprocessing: { originalPreserved: true, method: extraction.engine },
      pageCount: extraction.pageCount,
      confidence: extraction.confidence,
      conflicts: visionConflicts,
      pages: extraction.pages.map((p) => ({ pageNumber: p.pageNumber, method: p.method, chars: p.text.length })),
    },
  })

  const items = toEditableItems(draft)
  const computed = computeTotals(items)
  const hasItems = items.length > 0

  const subtotalMinor = draft.subtotal_minor ?? (hasItems ? computed.subtotal_minor : 0)
  const discountMinor = draft.discount_total_minor ?? (hasItems ? computed.discount_total_minor : 0)
  const taxMinor = draft.tax_total_minor ?? (hasItems ? computed.tax_total_minor : 0)
  const grandMinor = draft.grand_total_minor ?? Math.max(0, subtotalMinor - discountMinor + taxMinor)

  let supplierId: string | null = null
  if (draft.supplier_name) {
    const supplier = get<Supplier>(
      `SELECT * FROM suppliers WHERE company_id = ? AND lower(name) = lower(?)`,
      invoice.company_id,
      draft.supplier_name,
    )
    supplierId = supplier?.id ?? null
  }

  replaceInvoiceItems(invoice.id, items)
  updateInvoice(invoice.id, invoice.company_id, {
    supplier_name: draft.supplier_name,
    supplier_tax_number: draft.supplier_tax_number,
    supplier_id: supplierId,
    invoice_number: draft.invoice_number,
    invoice_date: draft.invoice_date,
    currency: draft.currency ?? company?.currency ?? invoice.currency,
    subtotal_minor: subtotalMinor,
    discount_total_minor: discountMinor,
    tax_total_minor: taxMinor,
    grand_total_minor: grandMinor,
    file_pages: extraction.pageCount,
  })

  const duplicate = findDuplicateInvoice(
    invoice.company_id,
    draft.invoice_number,
    draft.supplier_name,
    invoice.id,
  )

  const issues = validateInvoice({
    invoice: {
      invoice_number: draft.invoice_number,
      invoice_date: draft.invoice_date,
      supplier_name: draft.supplier_name,
      supplier_tax_number: draft.supplier_tax_number,
      subtotal_minor: subtotalMinor,
      discount_total_minor: discountMinor,
      tax_total_minor: taxMinor,
      grand_total_minor: grandMinor,
    },
    items: items.map((item) => ({
      ...item,
      line_total_minor: computeItem(item).line_total_minor,
    })),
    duplicate: duplicate ? { id: duplicate.id, invoice_number: duplicate.invoice_number } : null,
  })

  // Drop parser notes that no longer apply after OCR reconciliation.
  const noteParts = [...extraction.notes, ...draft.notes].filter((note) => {
    if (note.startsWith('No invoice number') && draft.invoice_number) return false
    if (note.startsWith('No invoice date') && draft.invoice_date) return false
    if (note.startsWith('Supplier name could not') && draft.supplier_name) return false
    if (note.startsWith('No grand total') && draft.grand_total_minor !== null) return false
    return true
  })
  const status = statusFromIssues(issues)
  updateInvoice(invoice.id, invoice.company_id, {
    status,
    processing_note: noteParts.length > 0 ? noteParts.join(' ').slice(0, 500) : null,
  })

  logExtraction({
    invoiceId,
    companyId: invoice.company_id,
    action: 'parse',
    rawOutput: {
      draft,
      issues,
      fallbackUsed,
      classification,
      vision: visionResult?.ok
        ? { data: visionResult.data, model: visionResult.model, durationMs: visionResult.durationMs, conflicts: visionConflicts }
        : visionResult
          ? { error: visionResult.error, model: visionResult.model, durationMs: visionResult.durationMs }
          : null,
    },
  })
}

function findVisionConflicts(draft: ParsedInvoiceDraft, vision: GeminiExtraction): Array<{ field: string; vision: unknown; ocr: unknown }> {
  const checks: Array<[string, unknown, unknown]> = [
    ['supplier.name', fieldValue(vision.supplier.name), draft.supplier_name],
    ['supplier.panNumber', fieldValue(vision.supplier.panNumber), draft.supplier_tax_number],
    ['invoice.invoiceNumber', fieldValue(vision.invoice.invoiceNumber), draft.invoice_number],
    ['invoice.date', fieldValue(vision.invoice.date), draft.invoice_date],
    ['totals.grandTotal', fieldValue(vision.totals.grandTotal), draft.grand_total_minor === null ? null : draft.grand_total_minor / 100],
  ]
  return checks
    .filter(([, visionValue, ocrValue]) => visionValue !== null && ocrValue !== null && String(visionValue).trim() !== String(ocrValue).trim())
    .map(([field, visionValue, ocrValue]) => ({ field, vision: visionValue, ocr: ocrValue }))
}
