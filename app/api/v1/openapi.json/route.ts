import { json } from '@/lib/http'

export const runtime = 'nodejs'

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'PurchaseScan API',
    version: '1.0.0',
    description:
      'Purchase invoice OCR, validation and standardized export API. Session-authenticated endpoints power the web app; integration endpoints use workspace API keys.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', description: 'Workspace API key (ps_live_...) for integration routes.' },
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'ps_session' },
    },
    schemas: {
      StandardPurchaseDocument: {
        type: 'object',
        required: ['document_type', 'invoice', 'supplier', 'items', 'totals'],
        properties: {
          document_type: { const: 'purchase' },
          invoice: {
            type: 'object',
            properties: {
              invoice_number: { type: ['string', 'null'] },
              invoice_date: { type: ['string', 'null'], format: 'date' },
              currency: { type: 'string' },
              status: { type: 'string', enum: ['UPLOADED', 'PROCESSING', 'EXTRACTED', 'NEEDS_REVIEW', 'APPROVED', 'FAILED'] },
            },
          },
          supplier: {
            type: 'object',
            properties: { name: { type: ['string', 'null'] }, tax_number: { type: ['string', 'null'] } },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                product_name: { type: 'string' },
                quantity: { type: 'number' },
                unit: { type: ['string', 'null'] },
                unit_price: { type: 'number' },
                discount: { type: 'number' },
                tax_rate: { type: 'number' },
                line_total: { type: 'number' },
              },
            },
          },
          totals: {
            type: 'object',
            properties: {
              subtotal: { type: 'number' },
              discount_total: { type: 'number' },
              tax_total: { type: 'number' },
              grand_total: { type: 'number' },
            },
          },
        },
      },
      Error: { type: 'object', properties: { error: { type: 'string' } } },
    },
  },
  paths: {
    '/auth/register': { post: { summary: 'Create an account and workspace', tags: ['Auth'] } },
    '/auth/login': { post: { summary: 'Sign in with email and password', tags: ['Auth'] } },
    '/auth/logout': { post: { summary: 'End the current session', tags: ['Auth'] } },
    '/auth/me': { get: { summary: 'Current user, company and role', tags: ['Auth'] } },
    '/invoices': {
      get: {
        summary: 'List purchase bills',
        tags: ['Invoices'],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'supplier_id', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string' } },
          { name: 'to', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
        ],
      },
    },
    '/invoices/upload': { post: { summary: 'Upload one or more PDF/PNG/JPG bills (multipart field "files")', tags: ['Invoices'] } },
    '/invoices/{id}': {
      get: { summary: 'Invoice detail with extracted items, totals and validation issues', tags: ['Invoices'] },
      patch: { summary: 'Correct extracted fields and line items', tags: ['Invoices'] },
      delete: { summary: 'Delete an invoice and its stored file', tags: ['Invoices'] },
    },
    '/invoices/{id}/approve': { post: { summary: 'Approve an invoice (blocked while critical issues remain)', tags: ['Invoices'] } },
    '/invoices/{id}/reprocess': { post: { summary: 'Re-run OCR and parsing on the stored file', tags: ['Invoices'] } },
    '/invoices/{id}/file': { get: { summary: 'Stream the original bill to authenticated members of the workspace', tags: ['Invoices'] } },
    '/exports': {
      post: { summary: 'Export invoices as xlsx, pdf, csv or json', tags: ['Exports'] },
      get: { summary: 'List previous exports', tags: ['Exports'] },
    },
    '/suppliers': { get: { summary: 'List suppliers', tags: ['Directory'] }, post: { summary: 'Create a supplier', tags: ['Directory'] } },
    '/products': { get: { summary: 'List products', tags: ['Directory'] }, post: { summary: 'Create a product', tags: ['Directory'] } },
    '/integrations/purchases': {
      get: {
        summary: 'List approved purchases as standardized documents (API key)',
        tags: ['Integrations'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', default: 'APPROVED' } },
          { name: 'from', in: 'query', schema: { type: 'string' } },
          { name: 'to', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Standardized purchase documents' }, '401': { description: 'Invalid API key' } },
      },
    },
    '/integrations/purchases/{id}': {
      get: { summary: 'Fetch one approved purchase as a standardized document (API key)', tags: ['Integrations'], security: [{ bearerAuth: [] }] },
    },
  },
} as const

export async function GET() {
  return json(spec)
}
