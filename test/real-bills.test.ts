import assert from 'node:assert/strict'
import test from 'node:test'
import { parseInvoiceText } from '../lib/parsing/invoice-parser'
import { normalizeBillDate, reconcileVisionDraft } from '../lib/parsing/vision-draft'
import { extractionSchema } from '../lib/vision'

test('digital PDF with a free-quantity column and PAN/VAT lines', () => {
  const draft = parseInvoiceText(`RajanBistCompany
Chuha kaillali
PAN/VAT: 121212125
Invoice Number: P2083/84-0083
Payment Type: CREDIT
Invoice Date: 2026-12-13
Buyer Name: Suman Sales
PAN/VAT No: 455555555
SN HS Code Product Name Qty Free Unit Rate Disc Amount
1 D-HONEY 100gM 1.00 0 Piece 113.14 0.00 113.14
Total Qty: 1.00 Sub Total: 113.14
Taxable Amount: 113.14
VAT: 14.71
Total Amount 127.85`)
  assert.equal(draft.supplier_name, 'RajanBistCompany')
  assert.equal(draft.supplier_tax_number, '121212125')
  assert.equal(draft.tax_total_minor, 1471)
  assert.equal(draft.grand_total_minor, 12785)
  assert.equal(draft.items.length, 1)
  assert.equal(draft.items[0].product_name, 'D-HONEY 100gM')
  assert.equal(draft.items[0].unit_price_minor, 11314)
  assert.equal(draft.items[0].tax_rate, 13)
})

test('Gemini rows with a blank rate column are kept', () => {
  const field = <T>(value: T) => ({ value, confidence: 1, source: 'VISION' as const })
  const draft = reconcileVisionDraft(parseInvoiceText(''), {
    documentType: 'HANDWRITTEN',
    supplier: {},
    invoice: { date: field('083/3/30') },
    items: [
      { description: field('Campa 250ml'), quantity: field(1), amount: field(600) },
      { description: field('Rio'), quantity: field(1), amount: field(480) },
    ],
    totals: { grandTotal: field(1080) },
    warnings: [],
  })
  assert.equal(draft.items.length, 2)
  assert.equal(draft.items[0].unit_price_minor, 60000)
  assert.equal(draft.grand_total_minor, 108000)
  assert.equal(draft.invoice_date, '2083-03-30')
})

test('Bikram Sambat date forms', () => {
  assert.equal(normalizeBillDate('29-03-083'), '2083-03-29')
  assert.equal(normalizeBillDate('3/30'), null)
})

test('loosely formatted Gemini fields do not reject the whole bill', () => {
  const data = extractionSchema.parse({
    documentType: 'HANDWRITTEN',
    supplier: { name: 'Nirus Ice Cream Suppliers', panNumber: { value: 623080216 } },
    invoice: {},
    items: [{ description: { value: 'Imly' }, quantity: '200', unitPrice: 4, amount: { value: '800/-' } }],
    totals: { grandTotal: { value: 'Rs. 7,512', source: 'handwritten' } },
  })
  assert.equal(data.supplier.panNumber?.value, '623080216')
  assert.equal(data.items[0].amount?.value, 800)
  assert.equal(data.totals.grandTotal?.value, 7512)
})
