import { buildExcelWorkbook } from './excel'
import { buildRegisterPdf, buildCsv } from './pdf-csv'
import { buildStandardDocumentList } from './standard'
import type { ExportFormat, InvoiceWithItems } from '../types'

export interface ExportTemplateConfig {
  include_line_items?: boolean
  status_filter?: string
}

export interface ExportResult {
  buffer: Buffer
  fileName: string
  contentType: string
}

function stamp(): string {
  const now = new Date()
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
  return `${date}-${time}`
}

export async function buildExport(
  format: ExportFormat,
  invoices: InvoiceWithItems[],
  company: { name: string; currency: string },
  config: ExportTemplateConfig = {},
): Promise<ExportResult> {
  const s = stamp()
  switch (format) {
    case 'xlsx': {
      const buffer = await buildExcelWorkbook(invoices, company)
      return {
        buffer,
        fileName: `purchase-register-${s}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }
    }
    case 'pdf': {
      const buffer = await buildRegisterPdf(invoices, company)
      return { buffer, fileName: `purchase-register-${s}.pdf`, contentType: 'application/pdf' }
    }
    case 'csv': {
      const includeLineItems = config.include_line_items !== false
      const csv = `\uFEFF${buildCsv(invoices, includeLineItems)}`
      return {
        buffer: Buffer.from(csv, 'utf8'),
        fileName: `purchase-register-${s}.csv`,
        contentType: 'text/csv; charset=utf-8',
      }
    }
    case 'json':
    default: {
      const documents = buildStandardDocumentList(invoices)
      const payload = { exports: documents }
      return {
        buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
        fileName: `purchase-register-${s}.json`,
        contentType: 'application/json; charset=utf-8',
      }
    }
  }
}
