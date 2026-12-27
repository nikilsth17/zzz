import assert from 'node:assert/strict'
import test from 'node:test'
import { parseInvoiceText } from '../lib/parsing/invoice-parser'

const text = `Demo Company Pvt Ltd Invoice No: 0001-82/83
Tinkune Date: 2026-05-02
VATNo: 5 4 4 5 4 5 4 6 6 Pay Mode: cash
Buyer Information
Name: Infotronex Technologies Pvt Ltd VAT/IPANNo: 2 2 2 3 2
Address: Balaju
S.N. HS Code Particulars Qty Rate Amount
1 hamrolnvoic 0 1.00 0.00
Sub Total: 0.00
Taxable Amount: 0.00
Grand Total: 0.00`

test('boxed VAT digits, zero quantity rows and buyer details', () => {
  const draft = parseInvoiceText(text)
  assert.equal(draft.supplier_tax_number, '544545466')
  assert.equal(draft.supplier_address, null)
  assert.equal(draft.tax_total_minor, null)
  assert.equal(draft.grand_total_minor, 0)
  assert.equal(draft.items.length, 1)
  assert.equal(draft.items[0].product_name, 'hamrolnvoic')
  assert.equal(draft.items[0].quantity, 0)
  assert.equal(draft.items[0].unit_price_minor, 100)
})
