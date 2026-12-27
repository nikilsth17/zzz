import { z } from 'zod'
import { EXPORT_FORMATS, INVOICE_STATUSES } from './types'

const trimmed = (max: number, min = 0, message?: string) =>
  z
    .string()
    .trim()
    .min(min, message ?? 'This field is required.')
    .max(max, 'Value is too long.')
    .transform((value) => value.replace(/\s+/g, ' '))

const optionalText = (max: number) =>
  z
    .union([trimmed(max), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === '' || value === null ? null : value))

const ISODate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use the YYYY-MM-DD format.')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Date is not valid.')

export const registerSchema = z.object({
  name: trimmed(80, 2, 'Please enter your full name.'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(200, 'Password is too long.'),
  companyName: trimmed(120, 2, 'Please enter your company name.'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code.')
    .optional(),
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(200),
})

export const itemInputSchema = z.object({
  product_name: trimmed(200, 1, 'Product name is required.'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero.').max(1_000_000),
  unit: optionalText(24),
  unit_price: z.coerce.number().min(0, 'Unit price cannot be negative.').max(1e12),
  discount: z.coerce.number().min(0, 'Discount cannot be negative.').max(1e12).default(0),
  tax_rate: z.coerce.number().min(0, 'Tax rate cannot be negative.').max(100, 'Tax rate cannot exceed 100%.').default(0),
  product_id: optionalText(64),
})

export const invoiceUpdateSchema = z.object({
  invoice_number: optionalText(80),
  invoice_date: z.union([ISODate, z.literal(''), z.null()]).optional().transform((value) => (value === '' ? null : value)),
  supplier_name: optionalText(160),
  supplier_tax_number: optionalText(60),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code.')
    .optional(),
  subtotal: z.coerce.number().min(0).max(1e12).optional(),
  discount_total: z.coerce.number().min(0).max(1e12).optional(),
  tax_total: z.coerce.number().min(0).max(1e12).optional(),
  grand_total: z.coerce.number().min(0).max(1e12).optional(),
  auto_totals: z.boolean().optional(),
  items: z.array(itemInputSchema).max(200, 'Too many line items.').optional(),
})

export const invoiceListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.union([z.enum(INVOICE_STATUSES), z.literal('ALL')]).optional(),
  supplier_id: z.string().max(64).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export const exportRequestSchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  invoice_ids: z.array(z.string().max(64)).max(500).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  template_id: z.string().max(64).optional(),
  include_line_items: z.boolean().optional(),
})

export const supplierSchema = z.object({
  name: trimmed(160, 2, 'Supplier name is required.'),
  tax_number: optionalText(60),
  phone: optionalText(40),
  address: optionalText(240),
})

export const productSchema = z.object({
  name: trimmed(160, 2, 'Product name is required.'),
  sku: optionalText(60),
  unit: optionalText(24),
})

export const apiKeySchema = z.object({
  name: trimmed(80, 2, 'Give the key a recognizable name.'),
})

export const templateSchema = z.object({
  name: trimmed(80, 2, 'Template name is required.'),
  format: z.enum(EXPORT_FORMATS),
  config: z.record(z.string(), z.unknown()).optional().default({}),
})

export const integrationPurchaseQuerySchema = z.object({
  status: z.enum(INVOICE_STATUSES).optional(),
  supplier_id: z.string().max(64).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})
