import ExcelJS from 'exceljs'
import { computeItem, fromMinor } from '../money'
import type { InvoiceWithItems } from '../types'

const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4736' } }
const HEADER_FONT: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FFF6F4EF' }, size: 10 }
const BODY_FONT: Partial<ExcelJS.Font> = { size: 10 }
const MONEY_FORMAT = '#,##0.00'

function styleHeader(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1)
  row.height = 22
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = { vertical: 'middle', horizontal: 'left' }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF0B3227' } } }
  })
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}

function styleBody(sheet: ExcelJS.Worksheet, moneyColumns: number[]) {
  sheet.eachRow((row, index) => {
    if (index === 1) return
    row.eachCell((cell, col) => {
      cell.font = BODY_FONT
      if (moneyColumns.includes(col) && typeof cell.value === 'number') {
        cell.numFmt = MONEY_FORMAT
      }
    })
  })
}

export async function buildExcelWorkbook(invoices: InvoiceWithItems[], company: { name: string; currency: string }): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = `${company.name} · PurchaseScan`
  workbook.created = new Date()

  const register = workbook.addWorksheet('Invoices')
  register.columns = [
    { header: 'Invoice No', key: 'invoice_number', width: 20 },
    { header: 'Invoice Date', key: 'invoice_date', width: 14 },
    { header: 'Supplier', key: 'supplier', width: 34 },
    { header: 'Supplier Tax No', key: 'supplier_tax', width: 18 },
    { header: 'Currency', key: 'currency', width: 10 },
    { header: 'Subtotal', key: 'subtotal', width: 14 },
    { header: 'Discount', key: 'discount', width: 12 },
    { header: 'Tax', key: 'tax', width: 12 },
    { header: 'Grand Total', key: 'grand_total', width: 15 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Line Items', key: 'items', width: 11 },
    { header: 'Source File', key: 'file', width: 28 },
    { header: 'Approved At', key: 'approved_at', width: 22 },
  ]
  for (const invoice of invoices) {
    register.addRow({
      invoice_number: invoice.invoice_number ?? '',
      invoice_date: invoice.invoice_date ?? '',
      supplier: invoice.supplier_name ?? '',
      supplier_tax: invoice.supplier_tax_number ?? '',
      currency: invoice.currency,
      subtotal: fromMinor(invoice.subtotal_minor),
      discount: fromMinor(invoice.discount_total_minor),
      tax: fromMinor(invoice.tax_total_minor),
      grand_total: fromMinor(invoice.grand_total_minor),
      status: invoice.status,
      items: invoice.items.length,
      file: invoice.original_file_name,
      approved_at: invoice.approved_at ?? '',
    })
  }
  styleHeader(register)
  styleBody(register, [6, 7, 8, 9])

  const detail = workbook.addWorksheet('Line Items')
  detail.columns = [
    { header: 'Invoice No', key: 'invoice_number', width: 20 },
    { header: 'Invoice Date', key: 'invoice_date', width: 14 },
    { header: 'Supplier', key: 'supplier', width: 30 },
    { header: 'Product', key: 'product', width: 36 },
    { header: 'Qty', key: 'quantity', width: 10 },
    { header: 'Unit', key: 'unit', width: 9 },
    { header: 'Unit Price', key: 'unit_price', width: 13 },
    { header: 'Discount', key: 'discount', width: 12 },
    { header: 'Tax %', key: 'tax_rate', width: 9 },
    { header: 'Net', key: 'net', width: 13 },
    { header: 'Tax', key: 'tax', width: 12 },
    { header: 'Line Total', key: 'line_total', width: 14 },
  ]
  for (const invoice of invoices) {
    for (const item of invoice.items) {
      const computed = computeItem(item)
      detail.addRow({
        invoice_number: invoice.invoice_number ?? '',
        invoice_date: invoice.invoice_date ?? '',
        supplier: invoice.supplier_name ?? '',
        product: item.product_name,
        quantity: item.quantity,
        unit: item.unit ?? '',
        unit_price: fromMinor(item.unit_price_minor),
        discount: fromMinor(item.discount_minor),
        tax_rate: item.tax_rate,
        net: fromMinor(computed.net_minor),
        tax: fromMinor(computed.tax_minor),
        line_total: fromMinor(computed.line_total_minor),
      })
    }
  }
  styleHeader(detail)
  styleBody(detail, [7, 8, 10, 11, 12])

  const summary = workbook.addWorksheet('Summary')
  summary.columns = [
    { header: 'Field', key: 'field', width: 30 },
    { header: 'Value', key: 'value', width: 40 },
  ]
  summary.addRow({ field: 'Company', value: company.name })
  summary.addRow({ field: 'Exported at', value: new Date().toISOString() })
  summary.addRow({ field: 'Invoices', value: invoices.length })
  summary.addRow({ field: 'Line items', value: invoices.reduce((sum, inv) => sum + inv.items.length, 0) })
  const byCurrency = new Map<string, number>()
  for (const invoice of invoices) {
    byCurrency.set(invoice.currency, (byCurrency.get(invoice.currency) ?? 0) + invoice.grand_total_minor)
  }
  for (const [currency, total] of byCurrency) {
    const row = summary.addRow({ field: `Total (${currency})`, value: fromMinor(total) })
    row.getCell('value').numFmt = MONEY_FORMAT
  }
  styleHeader(summary)
  styleBody(summary, [])

  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer as ArrayBuffer)
}
