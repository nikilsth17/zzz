import PDFDocument from 'pdfkit'
import { computeItem, fromMinor } from '../money'
import type { InvoiceWithItems } from '../types'

function money(value: number, currency: string): string {
  return `${currency} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function pdfDate(value: string | null): string {
  if (!value) return '-'
  return value
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}...` : text
}

/**
 * Purchase register PDF. Standard PDF fonts only cover WinAnsi, so currency
 * codes (NPR, USD) are used instead of symbols.
 */
export function buildRegisterPdf(invoices: InvoiceWithItems[], company: { name: string; currency: string }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const pageWidth = doc.page.width - 72
    const columns = [
      { key: 'number', label: 'Invoice No', width: 100 },
      { key: 'date', label: 'Date', width: 66 },
      { key: 'supplier', label: 'Supplier', width: 0 },
      { key: 'subtotal', label: 'Subtotal', width: 82, align: 'right' as const },
      { key: 'tax', label: 'Tax', width: 74, align: 'right' as const },
      { key: 'total', label: 'Grand Total', width: 92, align: 'right' as const },
    ]
    const fixed = columns.reduce((sum, col) => sum + col.width, 0)
    const supplierCol = columns.find((col) => col.key === 'supplier')!
    supplierCol.width = Math.max(150, pageWidth - fixed)
    const totalWidth = columns.reduce((sum, col) => sum + col.width, 0)

    const drawHeader = () => {
      doc.font('Helvetica-Bold').fontSize(18).fillColor('#0F4736').text('Purchase Register', 36, 36)
      doc.font('Helvetica').fontSize(9).fillColor('#555A57')
      doc.text(
        `${company.name}  |  Exported ${new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}  |  ${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`,
        36,
        60,
      )
      const headerY = 84
      doc.rect(36, headerY, totalWidth, 22).fill('#0F4736')
      let x = 36
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#F6F4EF')
      for (const col of columns) {
        doc.text(col.label, x + 6, headerY + 7, { width: col.width - 12, align: col.align ?? 'left' })
        x += col.width
      }
      return headerY + 22
    }

    let y = drawHeader()
    const bottomLimit = doc.page.height - 52

    const addRow = (values: Record<string, string>, options: { bold?: boolean; fill?: string } = {}) => {
      const rowHeight = 20
      if (y + rowHeight > bottomLimit) {
        doc.addPage()
        y = drawHeader()
      }
      if (options.fill) {
        doc.rect(36, y, totalWidth, rowHeight).fill(options.fill)
      }
      let x = 36
      doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor('#161A19')
      for (const col of columns) {
        doc.text(truncate(values[col.key] ?? '', Math.floor(col.width / 4.6)), x + 6, y + 6, {
          width: col.width - 12,
          align: col.align ?? 'left',
          lineBreak: false,
        })
        x += col.width
      }
      doc.moveTo(36, y + rowHeight).lineTo(36 + totalWidth, y + rowHeight).lineWidth(0.4).strokeColor('#DDD9CF').stroke()
      y += rowHeight
    }

    const totals = new Map<string, number>()
    for (const invoice of invoices) {
      addRow({
        number: invoice.invoice_number ?? '-',
        date: pdfDate(invoice.invoice_date),
        supplier: invoice.supplier_name ?? '-',
        subtotal: money(fromMinor(invoice.subtotal_minor), invoice.currency),
        tax: money(fromMinor(invoice.tax_total_minor), invoice.currency),
        total: money(fromMinor(invoice.grand_total_minor), invoice.currency),
      })
      totals.set(invoice.currency, (totals.get(invoice.currency) ?? 0) + invoice.grand_total_minor)
    }

    if (invoices.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#555A57').text('No invoices matched this export.', 42, y + 14)
    }

    if (totals.size > 0) {
      y += 8
      for (const [currency, totalMinor] of totals) {
        addRow(
          {
            number: '',
            date: '',
            supplier: `Total (${currency})`,
            subtotal: '',
            tax: '',
            total: money(fromMinor(totalMinor), currency),
          },
          { bold: true, fill: '#EDF1EC' },
        )
      }
    }

    const range = doc.bufferedPageRange()
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i)
      doc.font('Helvetica').fontSize(8).fillColor('#6A6F69')
      doc.text(
        `PurchaseScan  |  Page ${i + 1} of ${range.count}`,
        36,
        doc.page.height - 30,
        { width: pageWidth, align: 'center' },
      )
    }

    doc.end()
  })
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

export function buildCsv(invoices: InvoiceWithItems[], includeLineItems: boolean): string {
  const lines: string[] = []
  if (includeLineItems) {
    lines.push(
      [
        'invoice_number',
        'invoice_date',
        'supplier_name',
        'supplier_tax_number',
        'currency',
        'product_name',
        'quantity',
        'unit',
        'unit_price',
        'discount',
        'tax_rate',
        'line_total',
        'invoice_grand_total',
        'status',
      ].join(','),
    )
    for (const invoice of invoices) {
      if (invoice.items.length === 0) {
        lines.push(
          [
            csvCell(invoice.invoice_number),
            csvCell(invoice.invoice_date),
            csvCell(invoice.supplier_name),
            csvCell(invoice.supplier_tax_number),
            csvCell(invoice.currency),
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            csvCell(fromMinor(invoice.grand_total_minor)),
            csvCell(invoice.status),
          ].join(','),
        )
        continue
      }
      for (const item of invoice.items) {
        const computed = computeItem(item)
        lines.push(
          [
            csvCell(invoice.invoice_number),
            csvCell(invoice.invoice_date),
            csvCell(invoice.supplier_name),
            csvCell(invoice.supplier_tax_number),
            csvCell(invoice.currency),
            csvCell(item.product_name),
            csvCell(item.quantity),
            csvCell(item.unit),
            csvCell(fromMinor(item.unit_price_minor)),
            csvCell(fromMinor(item.discount_minor)),
            csvCell(item.tax_rate),
            csvCell(fromMinor(computed.line_total_minor)),
            csvCell(fromMinor(invoice.grand_total_minor)),
            csvCell(invoice.status),
          ].join(','),
        )
      }
    }
    return lines.join('\r\n')
  }

  lines.push(
    [
      'invoice_number',
      'invoice_date',
      'supplier_name',
      'supplier_tax_number',
      'currency',
      'subtotal',
      'discount_total',
      'tax_total',
      'grand_total',
      'item_count',
      'status',
      'source_file',
      'approved_at',
    ].join(','),
  )
  for (const invoice of invoices) {
    lines.push(
      [
        csvCell(invoice.invoice_number),
        csvCell(invoice.invoice_date),
        csvCell(invoice.supplier_name),
        csvCell(invoice.supplier_tax_number),
        csvCell(invoice.currency),
        csvCell(fromMinor(invoice.subtotal_minor)),
        csvCell(fromMinor(invoice.discount_total_minor)),
        csvCell(fromMinor(invoice.tax_total_minor)),
        csvCell(fromMinor(invoice.grand_total_minor)),
        csvCell(invoice.items.length),
        csvCell(invoice.status),
        csvCell(invoice.original_file_name),
        csvCell(invoice.approved_at),
      ].join(','),
    )
  }
  return lines.join('\r\n')
}
