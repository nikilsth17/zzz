import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyDocument } from '../lib/vision'
import { reconcileDrafts, isDraftComplete } from '../lib/parsing/reconcile'
import { toMinor, computeTotals } from '../lib/money'

test('printed and digital documents stay on deterministic engines', () => {
  assert.equal(classifyDocument('image/png', 'A'.repeat(220), 82), 'PRINTED')
  assert.equal(classifyDocument('application/pdf', 'Digital text', 90, ['pdf-text']), 'DIGITAL_PDF')
})

test('weak OCR text is classified for Vision', () => {
  assert.equal(classifyDocument('image/jpeg', 'Bill 123', 45), 'HANDWRITTEN')
  assert.equal(classifyDocument('application/pdf', '', null, ['ocr']), 'SCANNED_PDF')
})

test('fallback reconciliation prefers a line list that reconciles with totals', () => {
  const base = {
    invoice_number: 'B-1', invoice_date: '2083-03-29', supplier_name: 'Supplier',
    supplier_tax_number: null, supplier_address: null, currency: 'NPR',
    subtotal_minor: 10000, discount_total_minor: 0, tax_total_minor: 0,
    grand_total_minor: 10000, detected_tax_rate: null,
    items: [{ product_name: 'Wrong', quantity: 1, unit: null, unit_price_minor: 9000, discount_minor: 0, tax_rate: 0, net_minor: 9000 }],
    notes: [],
  }
  const fallback = {
    ...base,
    items: [{ product_name: 'Correct', quantity: 2, unit: null, unit_price_minor: 5000, discount_minor: 0, tax_rate: 0, net_minor: 10000 }],
  }
  const merged = reconcileDrafts(base, fallback)
  assert.equal(merged.items[0].product_name, 'Correct')
  assert.equal(isDraftComplete(merged), true)
})

test('money minor-unit helpers remain integer-based', () => {
  assert.equal(toMinor('1,234.56'), 123456)
  const totals = computeTotals([{
    quantity: 2,
    unit_price_minor: 2500,
    discount_minor: 100,
    tax_rate: 13,
  }])
  assert.equal(totals.subtotal_minor, 5000)
  assert.equal(totals.discount_total_minor, 100)
})
