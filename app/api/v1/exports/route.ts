import { get } from '@/lib/db'
import { buildExport, type ExportTemplateConfig } from '@/lib/documents/export'
import {
  crossOriginRejected,
  fail,
  forbiddenOrigin,
  handleError,
  json,
  parseJson,
  rateLimit,
  requireAuth,
  tooManyRequests,
} from '@/lib/http'
import { listExportLogs, listInvoicesForExport, logExport } from '@/lib/repo'
import { exportRequestSchema } from '@/lib/schemas'
import type { ExportFormat } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requireAuth()
    const logs = listExportLogs(auth.company.id).map((log) => ({
      id: log.id,
      format: log.format,
      scope: log.scope,
      file_name: log.file_name,
      invoice_count: safeCount(log.invoice_ids),
      created_at: log.created_at,
      user_name: log.user_name,
    }))
    return json({ data: logs })
  } catch (error) {
    return handleError(error)
  }
}

function safeCount(value: string): number {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.length : 0
  } catch {
    return 0
  }
}

export async function POST(req: Request) {
  if (crossOriginRejected(req)) return forbiddenOrigin()
  try {
    const auth = await requireAuth()
    const limit = rateLimit(`export:${auth.user.id}`, 60, 10 * 60 * 1000)
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec)

    const input = await parseJson(req, exportRequestSchema)
    let format: ExportFormat = input.format
    let config: ExportTemplateConfig = {}
    let scope: 'selection' | 'filter' = input.invoice_ids && input.invoice_ids.length > 0 ? 'selection' : 'filter'

    if (input.template_id) {
      const template = get<{ id: string; format: string; config: string }>(
        `SELECT id, format, config FROM export_templates WHERE id = ? AND company_id = ?`,
        input.template_id,
        auth.company.id,
      )
      if (!template) return fail('Export template not found.', 404)
      if (['xlsx', 'pdf', 'csv', 'json'].includes(template.format)) {
        format = template.format as ExportFormat
      }
      try {
        const parsed = JSON.parse(template.config)
        if (parsed && typeof parsed === 'object') config = parsed as ExportTemplateConfig
      } catch {
        config = {}
      }
    }

    if (input.include_line_items !== undefined) {
      config = { ...config, include_line_items: input.include_line_items }
    }

    const invoices = listInvoicesForExport(
      auth.company.id,
      scope === 'selection' ? input.invoice_ids : undefined,
      scope === 'filter'
        ? input.status ?? (typeof config.status_filter === 'string' ? config.status_filter : 'APPROVED')
        : undefined,
    )

    if (invoices.length === 0) {
      return fail(
        scope === 'selection'
          ? 'None of the selected invoices could be found.'
          : 'No invoices matched this export yet. Approve or select invoices to include.',
        422,
      )
    }

    const result = await buildExport(format, invoices, auth.company, config)
    logExport({
      companyId: auth.company.id,
      userId: auth.user.id,
      format,
      scope,
      invoiceIds: invoices.map((invoice) => invoice.id),
      fileName: result.fileName,
    })

    return new Response(result.buffer as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${result.fileName}"`,
        'Content-Length': String(result.buffer.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return handleError(error)
  }
}
