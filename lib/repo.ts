import crypto from 'node:crypto'
import { all, get, run, transaction } from './db'
import { newId, randomToken, sha256Hex } from './ids'
import { computeItem, computeTotals } from './money'
import type {
  ExportFormat,
  InvoiceItemRecord,
  InvoiceRecord,
  InvoiceStatus,
  InvoiceWithItems,
  Product,
  Supplier,
} from './types'

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

export interface InvoiceListFilters {
  search?: string
  status?: string
  supplierId?: string
  from?: string
  to?: string
  page?: number
  limit?: number
}

export interface InvoiceListRow extends InvoiceRecord {
  item_count: number
}

function buildInvoiceWhere(companyId: string, filters: InvoiceListFilters) {
  const where: string[] = ['i.company_id = ?']
  const params: unknown[] = [companyId]
  if (filters.search) {
    where.push(
      `(i.invoice_number LIKE ? OR COALESCE(i.supplier_name, '') LIKE ? OR i.original_file_name LIKE ?)`,
    )
    const like = `%${filters.search}%`
    params.push(like, like, like)
  }
  if (filters.status && filters.status !== 'ALL') {
    where.push('i.status = ?')
    params.push(filters.status)
  }
  if (filters.supplierId) {
    where.push('i.supplier_id = ?')
    params.push(filters.supplierId)
  }
  if (filters.from) {
    where.push('i.invoice_date >= ?')
    params.push(filters.from)
  }
  if (filters.to) {
    where.push('i.invoice_date <= ?')
    params.push(filters.to)
  }
  return { clause: where.join(' AND '), params }
}

export function listInvoices(
  companyId: string,
  filters: InvoiceListFilters,
): { rows: InvoiceListRow[]; total: number; page: number; limit: number } {
  const page = Math.max(1, filters.page ?? 1)
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20))
  const { clause, params } = buildInvoiceWhere(companyId, filters)
  const total = get<{ c: number }>(`SELECT COUNT(*) AS c FROM invoices i WHERE ${clause}`, ...params)?.c ?? 0
  const rows = all<InvoiceListRow>(
    `SELECT i.*, (SELECT COUNT(*) FROM invoice_items it WHERE it.invoice_id = i.id) AS item_count
     FROM invoices i WHERE ${clause}
     ORDER BY i.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    (page - 1) * limit,
  )
  return { rows, total, page, limit }
}

export function listInvoicesForExport(companyId: string, ids?: string[], status?: string): InvoiceWithItems[] {
  if (ids && ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',')
    const invoices = all<InvoiceRecord>(
      `SELECT * FROM invoices WHERE company_id = ? AND id IN (${placeholders}) ORDER BY invoice_date ASC, created_at ASC`,
      companyId,
      ...ids,
    )
    return invoices.map((inv) => ({ ...inv, items: getInvoiceItems(inv.id) }))
  }
  const invoices = status
    ? all<InvoiceRecord>(
        `SELECT * FROM invoices WHERE company_id = ? AND status = ? ORDER BY invoice_date ASC, created_at ASC`,
        companyId,
        status,
      )
    : all<InvoiceRecord>(`SELECT * FROM invoices WHERE company_id = ? ORDER BY invoice_date ASC, created_at ASC`, companyId)
  return invoices.map((inv) => ({ ...inv, items: getInvoiceItems(inv.id) }))
}

export function getInvoiceItems(invoiceId: string): InvoiceItemRecord[] {
  return all<InvoiceItemRecord>(
    `SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position ASC`,
    invoiceId,
  )
}

export function getInvoice(id: string, companyId: string): InvoiceWithItems | null {
  const invoice = get<InvoiceRecord>(`SELECT * FROM invoices WHERE id = ? AND company_id = ?`, id, companyId)
  if (!invoice) return null
  return { ...invoice, items: getInvoiceItems(id) }
}

export interface CreateInvoiceInput {
  companyId: string
  userId: string | null
  originalFileName: string
  storedName: string
  mime: string
  size: number
  currency: string
}

export function createInvoice(input: CreateInvoiceInput): InvoiceRecord {
  const now = new Date().toISOString()
  const id = newId()
  run(
    `INSERT INTO invoices (id, company_id, invoice_number, invoice_date, currency, status,
       original_file_name, stored_name, file_mime, file_size, created_by, created_at, updated_at)
     VALUES (?, ?, NULL, NULL, ?, 'UPLOADED', ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.companyId,
    input.currency,
    input.originalFileName,
    input.storedName,
    input.mime,
    input.size,
    input.userId,
    now,
    now,
  )
  return get<InvoiceRecord>(`SELECT * FROM invoices WHERE id = ?`, id)!
}

export function setInvoiceStatus(id: string, status: InvoiceStatus, note?: string | null) {
  run(
    `UPDATE invoices SET status = ?, processing_note = COALESCE(?, processing_note), updated_at = ? WHERE id = ?`,
    status,
    note ?? null,
    new Date().toISOString(),
    id,
  )
}

export interface InvoiceFieldPatch {
  supplier_name?: string | null
  supplier_tax_number?: string | null
  invoice_number?: string | null
  invoice_date?: string | null
  currency?: string
  subtotal_minor?: number
  discount_total_minor?: number
  tax_total_minor?: number
  grand_total_minor?: number
  tax_inclusive?: number
  status?: InvoiceStatus
  file_pages?: number | null
  processing_note?: string | null
  supplier_id?: string | null
  approved_at?: string | null
  approved_by?: string | null
}

const PATCHABLE_FIELDS: Array<keyof InvoiceFieldPatch> = [
  'supplier_name',
  'supplier_tax_number',
  'invoice_number',
  'invoice_date',
  'currency',
  'subtotal_minor',
  'discount_total_minor',
  'tax_total_minor',
  'grand_total_minor',
  'tax_inclusive',
  'status',
  'file_pages',
  'processing_note',
  'supplier_id',
  'approved_at',
  'approved_by',
]

export function updateInvoice(id: string, companyId: string, patch: InvoiceFieldPatch): void {
  const sets: string[] = []
  const params: unknown[] = []
  for (const field of PATCHABLE_FIELDS) {
    if (patch[field] !== undefined) {
      sets.push(`${field} = ?`)
      params.push(patch[field])
    }
  }
  sets.push('updated_at = ?')
  params.push(new Date().toISOString())
  params.push(id, companyId)
  run(`UPDATE invoices SET ${sets.join(', ')} WHERE id = ? AND company_id = ?`, ...params)
}

export interface EditableItem {
  product_name: string
  quantity: number
  unit?: string | null
  unit_price_minor: number
  discount_minor: number
  tax_rate: number
  product_id?: string | null
}

export function replaceInvoiceItems(invoiceId: string, items: EditableItem[]): void {
  transaction(() => {
    run(`DELETE FROM invoice_items WHERE invoice_id = ?`, invoiceId)
    items.forEach((item, index) => {
      const computed = computeItem(item)
      run(
        `INSERT INTO invoice_items (id, invoice_id, position, product_id, product_name, quantity, unit,
           unit_price_minor, discount_minor, tax_rate, line_total_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        invoiceId,
        index,
        item.product_id ?? null,
        item.product_name,
        item.quantity,
        item.unit ?? null,
        item.unit_price_minor,
        item.discount_minor,
        item.tax_rate,
        computed.line_total_minor,
      )
    })
  })
}

export function recalculateItemTotals(invoiceId: string): void {
  const items = getInvoiceItems(invoiceId)
  for (const item of items) {
    const computed = computeItem(item)
    if (computed.line_total_minor !== item.line_total_minor) {
      run(`UPDATE invoice_items SET line_total_minor = ? WHERE id = ?`, computed.line_total_minor, item.id)
    }
  }
}

export function deleteInvoice(id: string, companyId: string): InvoiceRecord | null {
  const invoice = get<InvoiceRecord>(`SELECT * FROM invoices WHERE id = ? AND company_id = ?`, id, companyId)
  if (!invoice) return null
  run(`DELETE FROM invoices WHERE id = ? AND company_id = ?`, id, companyId)
  return invoice
}

export function findDuplicateInvoice(
  companyId: string,
  invoiceNumber: string | null,
  supplierName: string | null,
  excludeId?: string,
): InvoiceRecord | null {
  const number = invoiceNumber?.trim().toLowerCase()
  if (!number) return null
  const row = get<InvoiceRecord>(
    `SELECT * FROM invoices
     WHERE company_id = ? AND lower(trim(COALESCE(invoice_number, ''))) = ?
       AND lower(trim(COALESCE(supplier_name, ''))) = ?
       AND id != ?
       AND status != 'FAILED'
     ORDER BY created_at ASC LIMIT 1`,
    companyId,
    number,
    (supplierName ?? '').trim().toLowerCase(),
    excludeId ?? '',
  )
  return row ?? null
}

export function findExistingInvoiceByNumber(companyId: string, invoiceNumber: string): InvoiceRecord | null {
  return (
    get<InvoiceRecord>(
      `SELECT * FROM invoices
       WHERE company_id = ? AND lower(trim(COALESCE(invoice_number, ''))) = ?
       ORDER BY created_at ASC LIMIT 1`,
      companyId,
      invoiceNumber.trim().toLowerCase(),
    ) ?? null
  )
}

/* ------------------------------------------------------------------ */
/* Dashboard aggregates                                                */
/* ------------------------------------------------------------------ */

export interface DashboardData {
  counts: Record<InvoiceStatus, number>
  totalInvoices: number
  monthly: Array<{ month: string; totalMinor: number; count: number }>
  recent: InvoiceRecord[]
  approvedValueMinor: number
  pendingValueMinor: number
  failedJobs: number
}

export function getDashboardData(companyId: string): DashboardData {
  const statusRows = all<{ status: InvoiceStatus; c: number }>(
    `SELECT status, COUNT(*) AS c FROM invoices WHERE company_id = ? GROUP BY status`,
    companyId,
  )
  const counts = {
    UPLOADED: 0,
    PROCESSING: 0,
    EXTRACTED: 0,
    NEEDS_REVIEW: 0,
    APPROVED: 0,
    FAILED: 0,
  } as Record<InvoiceStatus, number>
  let totalInvoices = 0
  for (const row of statusRows) {
    counts[row.status] = row.c
    totalInvoices += row.c
  }

  const months: Array<{ month: string; totalMinor: number; count: number }> = []
  const now = new Date()
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    months.push({ month, totalMinor: 0, count: 0 })
  }
  const monthlyRows = all<{ month: string; total: number; c: number }>(
    `SELECT substr(COALESCE(invoice_date, substr(created_at, 1, 10)), 1, 7) AS month,
            SUM(grand_total_minor) AS total, COUNT(*) AS c
     FROM invoices WHERE company_id = ? AND status != 'FAILED'
     GROUP BY month`,
    companyId,
  )
  for (const row of monthlyRows) {
    const target = months.find((m) => m.month === row.month)
    if (target) {
      target.totalMinor = Number(row.total ?? 0)
      target.count = Number(row.c ?? 0)
    }
  }

  const recent = all<InvoiceRecord>(
    `SELECT * FROM invoices WHERE company_id = ? ORDER BY created_at DESC LIMIT 6`,
    companyId,
  )
  const approvedValueMinor =
    get<{ v: number }>(`SELECT COALESCE(SUM(grand_total_minor), 0) AS v FROM invoices WHERE company_id = ? AND status = 'APPROVED'`, companyId)?.v ?? 0
  const pendingValueMinor =
    get<{ v: number }>(
      `SELECT COALESCE(SUM(grand_total_minor), 0) AS v FROM invoices WHERE company_id = ? AND status IN ('EXTRACTED', 'NEEDS_REVIEW')`,
      companyId,
    )?.v ?? 0
  const failedJobs =
    get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM invoice_processing_jobs WHERE status = 'FAILED'
         AND invoice_id IN (SELECT id FROM invoices WHERE company_id = ?)`,
      companyId,
    )?.c ?? 0

  return { counts, totalInvoices, monthly: months, recent, approvedValueMinor, pendingValueMinor, failedJobs }
}

/* ------------------------------------------------------------------ */
/* Suppliers & products                                                */
/* ------------------------------------------------------------------ */

export function listSuppliers(companyId: string, search?: string): Supplier[] {
  const params: unknown[] = [companyId]
  let filter = ''
  if (search) {
    filter = ` AND (s.name LIKE ? OR COALESCE(s.tax_number, '') LIKE ?)`
    params.push(`%${search}%`, `%${search}%`)
  }
  return all<Supplier & { invoice_count: number }>(
    `SELECT s.*, (SELECT COUNT(*) FROM invoices i WHERE i.supplier_id = s.id) AS invoice_count
     FROM suppliers s WHERE s.company_id = ?${filter}
     ORDER BY s.name COLLATE NOCASE ASC`,
    ...params,
  )
}

export function upsertSupplier(
  companyId: string,
  data: { name: string; tax_number?: string | null; phone?: string | null; address?: string | null },
): Supplier {
  const existing = get<Supplier>(
    `SELECT * FROM suppliers WHERE company_id = ? AND lower(name) = lower(?)`,
    companyId,
    data.name.trim(),
  )
  if (existing) {
    run(
      `UPDATE suppliers SET tax_number = COALESCE(?, tax_number), phone = COALESCE(?, phone), address = COALESCE(?, address) WHERE id = ?`,
      data.tax_number || null,
      data.phone || null,
      data.address || null,
      existing.id,
    )
    return get<Supplier>(`SELECT * FROM suppliers WHERE id = ?`, existing.id)!
  }
  const id = newId()
  run(
    `INSERT INTO suppliers (id, company_id, name, tax_number, phone, address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    companyId,
    data.name.trim(),
    data.tax_number || null,
    data.phone || null,
    data.address || null,
    new Date().toISOString(),
  )
  return get<Supplier>(`SELECT * FROM suppliers WHERE id = ?`, id)!
}

export function updateSupplier(companyId: string, id: string, patch: Partial<Supplier>): Supplier | null {
  const existing = get<Supplier>(`SELECT * FROM suppliers WHERE id = ? AND company_id = ?`, id, companyId)
  if (!existing) return null
  run(
    `UPDATE suppliers SET name = ?, tax_number = ?, phone = ?, address = ? WHERE id = ? AND company_id = ?`,
    patch.name?.trim() || existing.name,
    patch.tax_number ?? existing.tax_number,
    patch.phone ?? existing.phone,
    patch.address ?? existing.address,
    id,
    companyId,
  )
  return get<Supplier>(`SELECT * FROM suppliers WHERE id = ?`, id)!
}

export function deleteSupplier(companyId: string, id: string): boolean {
  const used = get<{ c: number }>(`SELECT COUNT(*) AS c FROM invoices WHERE supplier_id = ? AND company_id = ?`, id, companyId)?.c ?? 0
  if (used > 0) return false
  const result = run(`DELETE FROM suppliers WHERE id = ? AND company_id = ?`, id, companyId)
  return result.changes > 0
}

export function listProducts(companyId: string, search?: string): Product[] {
  const params: unknown[] = [companyId]
  let filter = ''
  if (search) {
    filter = ` AND (name LIKE ? OR COALESCE(sku, '') LIKE ?)`
    params.push(`%${search}%`, `%${search}%`)
  }
  return all<Product>(
    `SELECT * FROM products WHERE company_id = ?${filter} ORDER BY name COLLATE NOCASE ASC`,
    ...params,
  )
}

export function upsertProduct(companyId: string, data: { name: string; sku?: string | null; unit?: string | null }): Product {
  const existing = get<Product>(`SELECT * FROM products WHERE company_id = ? AND lower(name) = lower(?)`, companyId, data.name.trim())
  if (existing) {
    if ((data.unit && !existing.unit) || (data.sku && !existing.sku)) {
      run(
        `UPDATE products SET sku = COALESCE(?, sku), unit = COALESCE(?, unit) WHERE id = ?`,
        data.sku || null,
        data.unit || null,
        existing.id,
      )
      return get<Product>(`SELECT * FROM products WHERE id = ?`, existing.id)!
    }
    return existing
  }
  const id = newId()
  run(
    `INSERT INTO products (id, company_id, name, sku, unit, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    companyId,
    data.name.trim(),
    data.sku || null,
    data.unit || null,
    new Date().toISOString(),
  )
  return get<Product>(`SELECT * FROM products WHERE id = ?`, id)!
}

export function updateProduct(companyId: string, id: string, patch: Partial<Product>): Product | null {
  const existing = get<Product>(`SELECT * FROM products WHERE id = ? AND company_id = ?`, id, companyId)
  if (!existing) return null
  run(
    `UPDATE products SET name = ?, sku = ?, unit = ? WHERE id = ? AND company_id = ?`,
    patch.name?.trim() || existing.name,
    patch.sku ?? existing.sku,
    patch.unit ?? existing.unit,
    id,
    companyId,
  )
  return get<Product>(`SELECT * FROM products WHERE id = ?`, id)!
}

export function deleteProduct(companyId: string, id: string): boolean {
  const result = run(`DELETE FROM products WHERE id = ? AND company_id = ?`, id, companyId)
  return result.changes > 0
}

/* ------------------------------------------------------------------ */
/* Audit logs                                                          */
/* ------------------------------------------------------------------ */

export function logExtraction(input: {
  invoiceId: string
  companyId: string
  action: 'extract' | 'parse' | 'reprocess' | 'edit' | 'approve' | 'status'
  rawText?: string | null
  rawOutput?: unknown
  details?: unknown
  createdBy?: string | null
}) {
  run(
    `INSERT INTO extraction_logs (id, invoice_id, company_id, action, raw_text, raw_output, details, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    input.invoiceId,
    input.companyId,
    input.action,
    input.rawText ?? null,
    input.rawOutput === undefined ? null : JSON.stringify(input.rawOutput),
    input.details === undefined ? null : JSON.stringify(input.details),
    input.createdBy ?? null,
    new Date().toISOString(),
  )
}

export function listExtractionLogs(invoiceId: string, companyId: string) {
  return all<{
    id: string
    action: string
    raw_text: string | null
    raw_output: string | null
    details: string | null
    created_at: string
  }>(
    `SELECT id, action, raw_text, raw_output, details, created_at FROM extraction_logs
     WHERE invoice_id = ? AND company_id = ? ORDER BY created_at DESC LIMIT 20`,
    invoiceId,
    companyId,
  ).map((row) => ({
    id: row.id,
    action: row.action,
    raw_text: row.raw_text,
    raw_output: row.raw_output ? (JSON.parse(row.raw_output) as Record<string, unknown>) : null,
    details: row.details ? (JSON.parse(row.details) as Record<string, unknown>) : null,
    created_at: row.created_at,
  }))
}

export function getLatestRawText(invoiceId: string, companyId: string): string | null {
  const row = get<{ raw_text: string | null }>(
    `SELECT raw_text FROM extraction_logs WHERE invoice_id = ? AND company_id = ? AND raw_text IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    invoiceId,
    companyId,
  )
  return row?.raw_text ?? null
}

export interface ExportLogRecord {
  id: string
  company_id: string
  user_id: string | null
  format: ExportFormat
  scope: string
  invoice_ids: string
  file_name: string
  created_at: string
  user_name?: string | null
}

export function logExport(input: {
  companyId: string
  userId: string | null
  format: ExportFormat
  scope: string
  invoiceIds: string[]
  fileName: string
}) {
  run(
    `INSERT INTO export_logs (id, company_id, user_id, format, scope, invoice_ids, file_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    input.companyId,
    input.userId,
    input.format,
    input.scope,
    JSON.stringify(input.invoiceIds),
    input.fileName,
    new Date().toISOString(),
  )
}

export function listExportLogs(companyId: string, limit = 25) {
  return all<ExportLogRecord & { user_name: string | null }>(
    `SELECT e.*, u.name AS user_name FROM export_logs e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.company_id = ? ORDER BY e.created_at DESC LIMIT ?`,
    companyId,
    limit,
  )
}

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

export interface ApiKeyRecord {
  id: string
  company_id: string
  name: string
  key_prefix: string
  key_hash: string
  created_by: string | null
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

export function listApiKeys(companyId: string) {
  return all<Omit<ApiKeyRecord, 'key_hash'>>(
    `SELECT id, company_id, name, key_prefix, created_by, last_used_at, revoked_at, created_at
     FROM api_keys WHERE company_id = ? ORDER BY created_at DESC`,
    companyId,
  )
}

export function createApiKey(companyId: string, name: string, userId: string) {
  const secret = `ps_live_${randomToken(28)}`
  const prefix = secret.slice(0, 15)
  const id = newId()
  run(
    `INSERT INTO api_keys (id, company_id, name, key_prefix, key_hash, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    companyId,
    name,
    `${prefix}…`,
    sha256Hex(secret),
    userId,
    new Date().toISOString(),
  )
  return { id, name, key: secret, prefix: `${prefix}…`, created_at: new Date().toISOString() }
}

export function revokeApiKey(companyId: string, id: string): boolean {
  const result = run(
    `UPDATE api_keys SET revoked_at = ? WHERE id = ? AND company_id = ? AND revoked_at IS NULL`,
    new Date().toISOString(),
    id,
    companyId,
  )
  return result.changes > 0
}

export function resolveApiKey(secret: string): { companyId: string; keyId: string } | null {
  if (!secret.startsWith('ps_live_')) return null
  const row = get<ApiKeyRecord>(`SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL`, sha256Hex(secret))
  if (!row) return null
  run(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`, new Date().toISOString(), row.id)
  return { companyId: row.company_id, keyId: row.id }
}

/* ------------------------------------------------------------------ */
/* Export templates                                                    */
/* ------------------------------------------------------------------ */

export interface ExportTemplate {
  id: string
  company_id: string
  name: string
  format: string
  config: string
  created_at: string
}

export function listExportTemplates(companyId: string): Array<Omit<ExportTemplate, 'config'> & { config: Record<string, unknown> }> {
  return all<ExportTemplate>(`SELECT * FROM export_templates WHERE company_id = ? ORDER BY created_at DESC`, companyId).map((t) => ({
    ...t,
    config: safeJson(t.config),
  }))
}

export function createExportTemplate(companyId: string, name: string, format: string, config: unknown) {
  const id = newId()
  run(
    `INSERT INTO export_templates (id, company_id, name, format, config, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    companyId,
    name,
    format,
    JSON.stringify(config ?? {}),
    new Date().toISOString(),
  )
  return get<ExportTemplate>(`SELECT * FROM export_templates WHERE id = ?`, id)!
}

export function deleteExportTemplate(companyId: string, id: string): boolean {
  return run(`DELETE FROM export_templates WHERE id = ? AND company_id = ?`, id, companyId).changes > 0
}

function safeJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/* ------------------------------------------------------------------ */
/* Processing jobs                                                     */
/* ------------------------------------------------------------------ */

export interface JobRecord {
  id: string
  invoice_id: string
  job_id: string
  status: 'QUEUED' | 'ACTIVE' | 'COMPLETED' | 'FAILED'
  attempts: number
  error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
}

export function createProcessingJob(invoiceId: string, jobId: string): JobRecord {
  const id = newId()
  run(
    `INSERT INTO invoice_processing_jobs (id, invoice_id, job_id, status, attempts, created_at)
     VALUES (?, ?, ?, 'QUEUED', 0, ?)`,
    id,
    invoiceId,
    jobId,
    new Date().toISOString(),
  )
  return get<JobRecord>(`SELECT * FROM invoice_processing_jobs WHERE id = ?`, id)!
}

export function updateProcessingJob(
  id: string,
  patch: Partial<Pick<JobRecord, 'status' | 'attempts' | 'error_message' | 'started_at' | 'completed_at'>>,
) {
  const sets: string[] = []
  const params: unknown[] = []
  for (const [key, value] of Object.entries(patch)) {
    sets.push(`${key} = ?`)
    params.push(value)
  }
  if (sets.length === 0) return
  params.push(id)
  run(`UPDATE invoice_processing_jobs SET ${sets.join(', ')} WHERE id = ?`, ...params)
}

export function latestJobForInvoice(invoiceId: string): JobRecord | undefined {
  return get<JobRecord>(
    `SELECT * FROM invoice_processing_jobs WHERE invoice_id = ? ORDER BY created_at DESC LIMIT 1`,
    invoiceId,
  )
}

export function invoiceTotalsFromItems(items: EditableItem[]) {
  return computeTotals(items)
}

export function hashValue(value: string): string {
  return crypto.createHash('sha1').update(value).digest('hex')
}
