import { computeItem, fromMinor } from '../money'
import type { InvoiceWithItems, StandardPurchaseDocument } from '../types'

/**
 * Builds the standardized purchase document that every JSON export and
 * integration endpoint returns. Line totals follow the documented contract:
 * (quantity x unit_price - discount) + tax.
 */
export function buildStandardDocument(invoice: InvoiceWithItems): StandardPurchaseDocument {
  return {
    document_type: 'purchase',
    invoice: {
      invoice_number: invoice.invoice_number,
      invoice_date: invoice.invoice_date,
      currency: invoice.currency,
      status: invoice.status,
    },
    supplier: {
      name: invoice.supplier_name,
      tax_number: invoice.supplier_tax_number,
    },
    items: invoice.items.map((item) => {
      const computed = computeItem(item)
      return {
        product_name: item.product_name,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: fromMinor(item.unit_price_minor),
        discount: fromMinor(item.discount_minor),
        tax_rate: item.tax_rate,
        line_total: fromMinor(computed.line_total_minor),
      }
    }),
    totals: {
      subtotal: fromMinor(invoice.subtotal_minor),
      discount_total: fromMinor(invoice.discount_total_minor),
      tax_total: fromMinor(invoice.tax_total_minor),
      grand_total: fromMinor(invoice.grand_total_minor),
    },
  }
}

export function buildStandardDocumentList(invoices: InvoiceWithItems[]): StandardPurchaseDocument[] {
  return invoices.map(buildStandardDocument)
}
