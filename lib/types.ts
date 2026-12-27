export const INVOICE_STATUSES = [
  'UPLOADED',
  'PROCESSING',
  'EXTRACTED',
  'NEEDS_REVIEW',
  'APPROVED',
  'FAILED',
] as const

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

export const EXPORT_FORMATS = ['xlsx', 'pdf', 'csv', 'json'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export type IssueSeverity = 'blocking' | 'warning'

export interface ValidationIssue {
  code: string
  field: string
  message: string
  severity: IssueSeverity
}

export interface Company {
  id: string
  name: string
  tax_number: string | null
  address: string | null
  currency: string
  created_at: string
}

export interface User {
  id: string
  name: string
  email: string
  created_at: string
}

export type CompanyRole = 'OWNER' | 'ADMIN' | 'MEMBER'

export interface AuthContext {
  user: User
  company: Company
  role: CompanyRole
  sessionId: string
}

export interface Supplier {
  id: string
  company_id: string
  name: string
  tax_number: string | null
  phone: string | null
  address: string | null
  created_at: string
  invoice_count?: number
}

export interface Product {
  id: string
  company_id: string
  name: string
  sku: string | null
  unit: string | null
  created_at: string
}

export interface InvoiceRecord {
  id: string
  company_id: string
  supplier_id: string | null
  supplier_name: string | null
  supplier_tax_number: string | null
  invoice_number: string | null
  invoice_date: string | null
  currency: string
  subtotal_minor: number
  discount_total_minor: number
  tax_total_minor: number
  grand_total_minor: number
  tax_inclusive: number
  status: InvoiceStatus
  original_file_name: string
  stored_name: string
  file_mime: string
  file_size: number
  file_pages: number | null
  processing_note: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  approved_at: string | null
  approved_by: string | null
}

export interface InvoiceItemRecord {
  id: string
  invoice_id: string
  position: number
  product_id: string | null
  product_name: string
  quantity: number
  unit: string | null
  unit_price_minor: number
  discount_minor: number
  tax_rate: number
  /** Tax-inclusive line total, matching the standardized JSON contract. */
  line_total_minor: number
}

export interface InvoiceWithItems extends InvoiceRecord {
  items: InvoiceItemRecord[]
}

/** The standardized JSON contract shared by every export and integration. */
export interface StandardPurchaseDocument {
  document_type: 'purchase'
  invoice: {
    invoice_number: string | null
    invoice_date: string | null
    currency: string
    status: InvoiceStatus
  }
  supplier: {
    name: string | null
    tax_number: string | null
  }
  items: Array<{
    product_name: string
    quantity: number
    unit: string | null
    unit_price: number
    discount: number
    tax_rate: number
    line_total: number
  }>
  totals: {
    subtotal: number
    discount_total: number
    tax_total: number
    grand_total: number
  }
}

export interface ParsedItemDraft {
  product_name: string
  quantity: number
  unit: string | null
  unit_price_minor: number
  discount_minor: number
  tax_rate: number
  net_minor: number
}

export interface ParsedInvoiceDraft {
  invoice_number: string | null
  invoice_date: string | null
  supplier_name: string | null
  supplier_tax_number: string | null
  supplier_address: string | null
  currency: string | null
  subtotal_minor: number | null
  discount_total_minor: number | null
  tax_total_minor: number | null
  grand_total_minor: number | null
  detected_tax_rate: number | null
  items: ParsedItemDraft[]
  notes: string[]
}

export interface InvoiceSummary {
  id: string
  status: InvoiceStatus
  invoice_number: string | null
  invoice_date: string | null
  supplier_id: string | null
  supplier_name: string | null
  currency: string
  subtotal: number
  discount_total: number
  tax_total: number
  grand_total: number
  original_file_name: string
  created_at: string
  updated_at: string
  approved_at: string | null
  item_count?: number
}
