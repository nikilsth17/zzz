/**
 * Generates the demo purchase bills that ship in assets/samples.
 * Layouts keep generous column spacing so OCR reads them cleanly.
 * Run with: node scripts/make-samples.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import PDFDocument from 'pdfkit'

const OUT = path.resolve('assets/samples')
fs.mkdirSync(OUT, { recursive: true })

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function billSvg(bill) {
  const W = 1400
  const tableTop = 312
  const rowH = 48
  const rows = bill.items
  const afterItems = tableTop + 52 + rows.length * rowH + 20
  const totalsCount = bill.totals.length
  const totalsTop = afterItems + 48
  const totalsBottom = totalsTop + totalsCount * 46
  const H = totalsBottom + 160

  const itemRows = rows
    .map((item, i) => {
      const y = tableTop + 52 + 36 + i * rowH
      const cells = [item.name, item.qty, item.unit, item.rate, item.discount, item.amount]
      const xs = [80, 810, 910, 1080, 1225, 1330]
      const align = ['start', 'end', 'middle', 'end', 'end', 'end']
      return `
        <line x1="70" y1="${y + 16}" x2="1330" y2="${y + 16}" stroke="#D9D6CE" stroke-width="1"/>
        ${cells
          .map(
            (cell, idx) =>
              `<text x="${xs[idx]}" y="${y}" font-size="24" text-anchor="${align[idx]}" fill="#17191A">${esc(cell)}</text>`,
          )
          .join('')}`
    })
    .join('')

  const totals = bill.totals
    .map(
      (row, i) => `
      <text x="820" y="${totalsTop + i * 46}" font-size="${row.emphasis ? 31 : 25}" font-weight="${row.emphasis ? 700 : 400}" fill="#17191A">${esc(row.label)}</text>
      <text x="1330" y="${totalsTop + i * 46}" font-size="${row.emphasis ? 31 : 25}" font-weight="${row.emphasis ? 700 : 400}" text-anchor="end" fill="#17191A">${esc(row.value)}</text>`,
    )
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * 1.714)}" height="${Math.round(H * 1.714)}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <rect x="24" y="24" width="${W - 48}" height="${H - 48}" fill="none" stroke="#17191A" stroke-width="2"/>
  <g font-family="Helvetica, Arial, sans-serif" fill="#17191A">
    <text x="70" y="84" font-size="30" font-weight="700" letter-spacing="3">PURCHASE INVOICE</text>
    <line x1="70" y1="104" x2="1330" y2="104" stroke="#17191A" stroke-width="2"/>
    <text x="70" y="162" font-size="42" font-weight="700">${esc(bill.supplier)}</text>
    <text x="70" y="202" font-size="23" fill="#3C4142">${esc(bill.address)}</text>
    <text x="70" y="236" font-size="23" fill="#3C4142">${esc(bill.taxLabel)}: ${esc(bill.taxNumber)}   |   Tel: ${esc(bill.phone)}</text>
    <text x="70" y="276" font-size="24" font-weight="700">${esc(bill.numberLabel)}: ${esc(bill.number)}</text>
    <text x="820" y="276" font-size="24" font-weight="700">Invoice Date: ${esc(bill.dateText)}</text>

    <rect x="70" y="${tableTop}" width="1260" height="52" fill="#EFEDE6" stroke="#17191A" stroke-width="1.5"/>
    <text x="80" y="${tableTop + 34}" font-size="23" font-weight="700">Description</text>
    <text x="810" y="${tableTop + 34}" font-size="23" font-weight="700" text-anchor="end">Qty</text>
    <text x="910" y="${tableTop + 34}" font-size="23" font-weight="700" text-anchor="middle">Unit</text>
    <text x="1080" y="${tableTop + 34}" font-size="23" font-weight="700" text-anchor="end">Unit Price</text>
    <text x="1225" y="${tableTop + 34}" font-size="23" font-weight="700" text-anchor="end">Discount</text>
    <text x="1330" y="${tableTop + 34}" font-size="23" font-weight="700" text-anchor="end">Amount</text>
    ${itemRows}
    <line x1="70" y1="${afterItems}" x2="1330" y2="${afterItems}" stroke="#17191A" stroke-width="1.5"/>
    ${totals}
    <line x1="70" y1="${totalsBottom + 8}" x2="1330" y2="${totalsBottom + 8}" stroke="#17191A" stroke-width="1"/>
    <text x="70" y="${totalsBottom + 52}" font-size="21" fill="#3C4142">Amount in words: ${esc(bill.words)}</text>
    <text x="70" y="${totalsBottom + 96}" font-size="19" fill="#5A5F5E">Sample purchase bill generated for OCR demonstration. No commercial value.</text>
    <text x="1330" y="${totalsBottom + 136}" font-size="22" text-anchor="end">For ${esc(bill.supplier)}</text>
  </g>
</svg>`
}

const bills = [
  {
    file: 'abc-inv-001.png',
    supplier: 'ABC SUPPLIERS PVT. LTD.',
    address: 'New Road, Kathmandu, Nepal',
    taxLabel: 'Tax No',
    taxNumber: '301234567',
    phone: '01-4256789',
    numberLabel: 'Invoice No',
    number: 'INV-001',
    dateText: '2026-12-14',
    items: [
      { name: 'Basmati Rice', qty: '10', unit: 'kg', rate: '100.00', discount: '0.00', amount: '1,000.00' },
      { name: 'Sugar', qty: '5', unit: 'kg', rate: '80.00', discount: '0.00', amount: '400.00' },
      { name: 'Mustard Oil', qty: '4', unit: 'ltr', rate: '250.00', discount: '0.00', amount: '1,000.00' },
    ],
    totals: [
      { label: 'Subtotal:', value: 'Rs. 2,400.00' },
      { label: 'VAT 13%:', value: 'Rs. 312.00' },
      { label: 'Grand Total:', value: 'Rs. 2,712.00', emphasis: true },
    ],
    words: 'Two thousand seven hundred twelve rupees only',
  },
  {
    file: 'sos-2081-045.png',
    supplier: 'Sagarmatha Office Supplies',
    address: 'Putalisadak, Kathmandu, Nepal',
    taxLabel: 'PAN',
    taxNumber: '601234567',
    phone: '01-4441122',
    numberLabel: 'Invoice No',
    number: 'SOS-2081-045',
    dateText: '2026-11-08',
    items: [
      { name: 'A4 Paper Ream', qty: '20', unit: 'ream', rate: '450.00', discount: '0.00', amount: '9,000.00' },
      { name: 'Toner Cartridge', qty: '2', unit: 'pcs', rate: '3,200.00', discount: '0.00', amount: '6,400.00' },
    ],
    totals: [
      { label: 'Subtotal:', value: 'Rs. 15,400.00' },
      { label: 'VAT 13%:', value: 'Rs. 2,002.00' },
      { label: 'Grand Total:', value: 'Rs. 17,402.00', emphasis: true },
    ],
    words: 'Seventeen thousand four hundred two rupees only',
  },
  {
    file: 'kht-7712.png',
    supplier: 'Kathmandu Hardware & Tools',
    address: 'Teku, Kathmandu, Nepal',
    taxLabel: 'VAT No',
    taxNumber: '401198765',
    phone: '01-5312004',
    numberLabel: 'Bill No',
    number: 'KHT-7712',
    dateText: '12/11/2026',
    items: [
      { name: 'GI Binding Wire', qty: '50', unit: 'kg', rate: '95.00', discount: '250.00', amount: '4,500.00' },
      { name: 'PVC Pipe 25mm', qty: '12', unit: 'pcs', rate: '240.00', discount: '100.00', amount: '2,780.00' },
    ],
    totals: [
      { label: 'Subtotal:', value: 'Rs. 7,630.00' },
      { label: 'Discount Total:', value: 'Rs. 350.00' },
      { label: 'VAT 13%:', value: 'Rs. 946.40' },
      { label: 'Grand Total:', value: 'Rs. 8,226.40', emphasis: true },
    ],
    words: 'Eight thousand two hundred twenty six rupees forty paisa only',
  },
  {
    file: 'kht-7713.png',
    supplier: 'Kathmandu Hardware & Tools',
    address: 'Teku, Kathmandu, Nepal',
    taxLabel: 'VAT No',
    taxNumber: '401198765',
    phone: '01-5312004',
    numberLabel: 'Bill No',
    number: 'KHT-7713',
    dateText: '2026-12-19',
    items: [
      { name: 'Cement OPC 43 Grade', qty: '40', unit: 'bag', rate: '720.00', discount: '0.00', amount: '28,800.00' },
      { name: 'Binding Wire', qty: '10', unit: 'kg', rate: '98.00', discount: '0.00', amount: '980.00' },
    ],
    totals: [
      { label: 'Subtotal:', value: 'Rs. 29,780.00' },
      { label: 'VAT 13%:', value: 'Rs. 3,871.40' },
      { label: 'Grand Total:', value: 'Rs. 33,651.40', emphasis: true },
    ],
    words: 'Thirty three thousand six hundred fifty one rupees forty paisa only',
  },
]

for (const bill of bills) {
  const svg = billSvg(bill)
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(OUT, bill.file))
  console.log('wrote', bill.file)
}

function makeTextPdf() {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 })
    const chunks = []
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))

    const line = (text, x, y, opts = {}) => {
      doc
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(opts.size ?? 10)
        .fillColor(opts.color ?? '#17191A')
        .text(text, x, y, { lineBreak: false })
    }
    const right = (text, xRight, y, opts = {}) => {
      doc
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(opts.size ?? 10)
        .fillColor(opts.color ?? '#17191A')
      doc.text(text, xRight - 220, y, { width: 220, align: 'right', lineBreak: false })
    }

    line('Sagarmatha Office Supplies', 48, 44, { bold: true, size: 18 })
    line('Putalisadak, Kathmandu, Nepal', 48, 70)
    line('PAN: 601234567   |   Tel: 01-4441122', 48, 86)
    line('PURCHASE INVOICE', 48, 112, { bold: true, size: 13 })
    line('Invoice No: SOS-2081-046', 48, 134)
    line('Invoice Date: 2026-12-02', 48, 150)

    doc.moveTo(48, 172).lineTo(547, 172).lineWidth(1.5).strokeColor('#17191A').stroke()

    line('Description', 48, 186, { bold: true })
    right('Qty', 370, 186, { bold: true })
    right('Unit Price', 455, 186, { bold: true })
    right('Amount', 547, 186, { bold: true })
    doc.moveTo(48, 204).lineTo(547, 204).lineWidth(0.8).strokeColor('#555').stroke()

    const rows = [
      ['Office Chair Mesh', '4', '8,500.00', '34,000.00'],
      ['Printer Paper A4', '10', '520.00', '5,200.00'],
    ]
    rows.forEach((row, i) => {
      const y = 214 + i * 22
      line(row[0], 48, y)
      right(row[1], 370, y)
      right(row[2], 455, y)
      right(row[3], 547, y)
    })
    doc.moveTo(48, 266).lineTo(547, 266).lineWidth(0.8).strokeColor('#555').stroke()

    right('Subtotal:  Rs. 39,200.00', 547, 280)
    right('VAT 13%:  Rs. 5,096.00', 547, 298)
    right('Grand Total:  Rs. 44,296.00', 547, 318, { bold: true, size: 12 })
    line('Amount in words: Forty four thousand two hundred ninety six rupees only', 48, 356, { size: 9, color: '#555' })
    line('This is a digitally generated sample bill for OCR pipeline testing.', 48, 372, { size: 9, color: '#555' })
    doc.end()
  })
}

const textPdf = await makeTextPdf()
fs.writeFileSync(path.join(OUT, 'sos-2081-046.pdf'), textPdf)
console.log('wrote sos-2081-046.pdf')

function wrapImageAsPdf(pngPath, outPath) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0 })
    const chunks = []
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => {
      fs.writeFileSync(outPath, Buffer.concat(chunks))
      resolve()
    })
    doc.image(pngPath, 24, 70, { width: 547 })
    doc.end()
  })
}

await wrapImageAsPdf(path.join(OUT, 'kht-7713.png'), path.join(OUT, 'kht-7713-scan.pdf'))
fs.rmSync(path.join(OUT, 'kht-7713.png'))
console.log('wrote kht-7713-scan.pdf')
