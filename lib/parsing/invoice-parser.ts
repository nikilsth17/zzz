import { minorOrNull, parseNumberToken, toMinor } from '../money'
import type { ParsedInvoiceDraft, ParsedItemDraft } from '../types'

export interface ParseOptions {
  defaultCurrency?: string
  /** Day-first is the default for the Nepal/South Asia document set. */
  dateOrder?: 'DMY' | 'MDY'
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

const UNIT_WORDS = new Set([
  'kg', 'kgs', 'g', 'gm', 'gms', 'gram', 'grams', 'mg', 'lb', 'lbs', 'oz',
  'pcs', 'pc', 'nos', 'no', 'unit', 'units', 'ea', 'each', 'piece', 'pieces', 'item',
  'box', 'boxes', 'ctn', 'carton', 'pack', 'packs', 'packet', 'packets', 'pkt', 'bag', 'bags',
  'bottle', 'bottles', 'can', 'cans', 'jar', 'tin', 'tube',
  'ltr', 'ltrs', 'lts', 'itr', 'liter', 'litre', 'liters', 'litres', 'ml', 'gal',
  'm', 'mtr', 'meter', 'metre', 'cm', 'mm', 'ft', 'sqft', 'sqm',
  'dozen', 'dz', 'pair', 'pairs', 'set', 'sets', 'roll', 'rolls', 'sheet', 'sheets', 'ream', 'reams',
  'ton', 'tons', 'quintal', 'qty', 'bale', 'bundle', 'tray', 'crate', 'drum', 'sack', 'sacks',
])

const SUPPLIER_EXCLUDE =
  /\b(invoice|bill|tax\s*invoice|purchase|receipt|cash\s*memo|credit\s*note|debit\s*note|original|duplicate|copy|date|phone|mobile|tel|fax|email|website|www\.|pan|vat|gst|tax\s*no|page|proforma|quotation|delivery\s*(?:note|challan)|abbreviated|amount|total|subtotal|qty|description|unit\s*price|particulars|authorized|signature|bank|account)\b/i

/* ------------------------------------------------------------------ */
/* Normalization                                                       */
/* ------------------------------------------------------------------ */

function normalizeLines(rawText: string): string[] {
  return rawText
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\u2013|\u2014/g, '-')
    .split('\n')
    .map((line) =>
      line
        .replace(/\t/g, ' ')
        .replace(/[|¦]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter((line) => line.length > 0)
}

function cleanValue(value: string | undefined | null): string | null {
  if (!value) return null
  const cleaned = value.replace(/^[:\-\s]+/, '').replace(/[.,;:\-\s]+$/, '').trim()
  return cleaned.length > 0 ? cleaned : null
}

/* ------------------------------------------------------------------ */
/* Header field extraction                                             */
/* ------------------------------------------------------------------ */

function findInvoiceNumber(lines: string[]): string | null {
  const patterns = [
    /\binvoice\s*(?:no\.?|number|num\.?|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{1,})/i,
    /\b(?:bill|voucher|receipt|ref(?:erence)?)\s*(?:no\.?|number|num\.?|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{1,})/i,
    /\binv\b\.?\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{1,})/i,
    /\b(?:invoice|bill)\s*#\s*([A-Z0-9][A-Z0-9\-/]{1,})/i,
    /(?:^|\b)no\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,})/i,
  ]
  for (const pattern of patterns) {
    for (const line of lines) {
      const match = line.match(pattern)
      if (match) {
        const value = cleanValue(match[1])
        if (value && /\d/.test(value)) return value
      }
    }
  }
  return null
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function extractDates(line: string, dateOrder: 'DMY' | 'MDY'): string[] {
  const results: string[] = []
  const push = (value: string | null) => {
    if (value && !results.includes(value)) results.push(value)
  }

  for (const m of line.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    push(toIsoDate(Number(m[1]), Number(m[2]), Number(m[3])))
  }
  // Short dates are common on handwritten Nepali bills (DD/MM/YY).
  for (const m of line.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})\b/g)) {
    const a = Number(m[1])
    const b = Number(m[2])
    const shortYear = Number(m[3])
    const year = shortYear >= 50 ? 1900 + shortYear : 2000 + shortYear
    if (dateOrder === 'MDY') {
      push(toIsoDate(year, a, b) ?? toIsoDate(year, b, a))
    } else {
      push(toIsoDate(year, b, a) ?? toIsoDate(year, a, b))
    }
  }
  for (const m of line.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/g)) {
    const a = Number(m[1])
    const b = Number(m[2])
    const year = Number(m[3])
    if (dateOrder === 'MDY') {
      push(toIsoDate(year, a, b) ?? toIsoDate(year, b, a))
    } else {
      push(toIsoDate(year, b, a) ?? toIsoDate(year, a, b))
    }
  }
  const dayMonthYear = /\b(\d{1,2})(?:st|nd|rd|th)?[\s.-]+([A-Za-z]{3,9})\.?,?[\s.-]+(\d{4})\b/g
  for (const m of line.matchAll(dayMonthYear)) {
    const month = MONTHS[m[2].toLowerCase().slice(0, 4)] ?? MONTHS[m[2].toLowerCase().slice(0, 3)]
    if (month) push(toIsoDate(Number(m[3]), month, Number(m[1])))
  }
  const monthDayYear = /\b([A-Za-z]{3,9})\.?[\s.-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s.-]+(\d{4})\b/g
  for (const m of line.matchAll(monthDayYear)) {
    const key = m[1].toLowerCase()
    const month = MONTHS[key.slice(0, 4)] ?? MONTHS[key.slice(0, 3)]
    if (month) push(toIsoDate(Number(m[3]), month, Number(m[2])))
  }
  return results
}

function findInvoiceDate(lines: string[], dateOrder: 'DMY' | 'MDY'): string | null {
  const labelled = lines.filter((line) => /\b(?:invoice\s*date|bill\s*date|date\s*of\s*invoice|date)\b/i.test(line) && !/\b(?:due|expiry|exp\.?|delivery|valid)\b/i.test(line))
  for (const line of labelled) {
    const dates = extractDates(line, dateOrder)
    if (dates.length > 0) return dates[0]
  }
  for (const line of lines) {
    if (/\b(?:due\s*date|expiry|valid\s*(?:till|upto|until)|delivery\s*date)\b/i.test(line)) continue
    const dates = extractDates(line, dateOrder)
    if (dates.length > 0) return dates[0]
  }
  return null
}

const TRADE_SUFFIX =
  /\b(?:pvt|private|ltd|limited|llc|inc|co|corp|company|suppliers?|traders?|trading|enterprises?|stores?|distributors?|industries|works|mills?|agency|agencies|brothers|sons|group|mart|bazar|bazaar|hardware|tools|supplies|stationery|electronics|motors|builders|foods?|beverages|pharmacy|medical|auto)\b/i

function scoreSupplierCandidate(line: string): number {
  const letters = line.replace(/[^A-Za-z]/g, '').length
  if (letters < 3) return -1
  if (SUPPLIER_EXCLUDE.test(line)) return -1
  // "Label: value" lines and the buyer's line are never the letterhead.
  if (/^[A-Za-z][A-Za-z /.]{1,30}:|^(?:sold\s*to|m\/s|buyer|customer)\b/i.test(line)) return -1
  if (/^\s*[\d\s.,:/-]+$/.test(line)) return -1
  if (/@|https?:\/\/|www\./i.test(line)) return -1
  if (extractDates(line, 'DMY').length > 0) return -1
  // Table rows and amount lines are never the letterhead.
  const numberGroups = line.match(/\d[\d,]*(?:\.\d+)?/g) ?? []
  if (numberGroups.length >= 2 || /\d+\.\d{2}\b/.test(line)) return -1
  const hasTradeSuffix = TRADE_SUFFIX.test(line)
  if (
    !hasTradeSuffix &&
    (/\b(?:road|street|marg|ward|district|province|municipality|chowk|sadak|nagar|city|country|nepal|india)\b/i.test(line) ||
      (line.match(/,/g)?.length ?? 0) >= 2)
  ) {
    return -1
  }
  let score = 1 + Math.min(letters, 30) * 0.3
  if (/[A-Z]{3,}/.test(line)) score += 5
  if (TRADE_SUFFIX.test(line)) score += 12
  if (line.length > 60) score -= 15
  if (line.split(/\s+/).length > 9) score -= 10
  return score
}

const PURE_LABEL_LINE =
  /^\s*(?:billed?\s+(?:by|to)|supplier|seller|vendor|buyer|consignee|ship\s+to|bill\s+to|invoice\s+to)\s*:?\s*$/i

function findSupplier(lines: string[]): string | null {
  const explicitPatterns = [
    /\b(?:supplier|seller|vendor)\s*(?:name)?\s*[:\-]\s*(.{2,80})$/i,
    /\b(?:billed?\s+from|from)\s*[:\-]\s*(.{2,80})$/i,
  ]
  for (const pattern of explicitPatterns) {
    for (const line of lines.slice(0, 25)) {
      const match = line.match(pattern)
      if (match) {
        const value = cleanValue(match[1])
        if (value && value.replace(/[^A-Za-z]/g, '').length >= 3) return value
      }
    }
  }

  let best: { line: string; score: number } | null = null
  const scoped = lines.slice(0, 12)
  for (let i = 0; i < scoped.length; i += 1) {
    let line = scoped[i]
    if (PURE_LABEL_LINE.test(line)) continue
    // Letterheads often share a baseline with a document title or a second
    // address column in OCR text; keep only the letterhead portion.
    line = line.replace(/\s+(?:tax\s+invoice|purchase\s+invoice|sales\s+invoice|invoice|bill)\b.*$/i, '')
    line = line.replace(/\s+(?:billed\s+to|bill\s+to|ship\s+to|buyer|consignee)\b.*$/i, '')
    const score = scoreSupplierCandidate(line) - i * 0.4
    if (score <= 0) continue
    if (!best || score > best.score) best = { line, score }
    if (score >= 15) return cleanValue(line)
  }
  return best ? cleanValue(best.line) : null
}

/** Lines above the buyer block, so buyer details are not saved as the supplier's. */
function sellerLines(lines: string[]): string[] {
  const buyer = lines.findIndex((line) => /^(?:buyer|bill(?:ed)?\s*to|customer)\b/i.test(line))
  return buyer > 0 ? lines.slice(0, buyer) : lines
}

function findSupplierTax(lines: string[]): string | null {
  // Digits printed in separate boxes come through as "5 4 4 5 4 5 4 6 6".
  for (const line of sellerLines(lines).slice(0, 25)) {
    const boxed = line.match(/\b(?:vat|pan)\s*no\.?\s*[:\-]?[\s[(]*((?:\d[\s\][()]*){9})/i)
    if (boxed) return boxed[1].replace(/\D/g, '')
  }
  const patterns = [
    /\b(?:tax|vat|pan|gst|tin|abn)\s*(?:registration\s*)?(?:no\.?|number|num\.?|id|reg(?:istration)?\.?|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-]{4,})/i,
    /\bPAN\b\s*[:\-]?\s*([A-Z0-9]{5,})/,
  ]
  for (const pattern of patterns) {
    for (const line of sellerLines(lines).slice(0, 25)) {
      const match = line.match(pattern)
      if (match) {
        const value = cleanValue(match[1])
        if (value && (value.match(/\d/g)?.length ?? 0) >= 3 && !/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(value)) {
          return value
        }
      }
    }
  }
  return null
}

function findSupplierAddress(lines: string[]): string | null {
  for (const line of sellerLines(lines).slice(0, 20)) {
    const match = line.match(/\baddress\s*[:\-]\s*(.{4,120})$/i)
    if (match) return cleanValue(match[1])
  }
  return null
}

function detectCurrency(lines: string[], fallback: string): string {
  const joined = lines.slice(0, 30).join('\n')
  const code = joined.match(/\b(NPR|INR|USD|EUR|GBP|AUD|CAD|AED|JPY|CNY)\b/)
  if (code) return code[1].toUpperCase()
  if (/₹/.test(joined)) return 'INR'
  if (/\beuros?\b/i.test(joined)) return 'EUR'
  if (/\bpounds?(?: sterling)?\b/i.test(joined)) return 'GBP'
  if (/\b(?:USD|dollars?)\b/i.test(joined)) return 'USD'
  return fallback.toUpperCase()
}

/* ------------------------------------------------------------------ */
/* Totals                                                              */
/* ------------------------------------------------------------------ */

const MONEY_TOKEN = /(?:rs\.?|npr|inr|usd|aud|cad|eur|gbp|\$|₹|€|£)?\s*\d[\d,]*(?:\.\d+)?%?/gi

function moneyTokens(line: string): string[] {
  return (line.match(MONEY_TOKEN) ?? []).filter((token) => !/%\s*$/.test(token))
}

function lastMoney(line: string): number | null {
  const tokens = moneyTokens(line)
  if (tokens.length === 0) return null
  return parseNumberToken(tokens[tokens.length - 1])
}

function firstPercent(line: string): number | null {
  const match = line.match(/(\d{1,2}(?:\.\d+)?)\s*%/)
  if (!match) return null
  const rate = Number(match[1])
  return Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : null
}

function findAmountByLabels(
  lines: string[],
  labels: RegExp[],
  exclusion?: RegExp,
): number | null {
  for (const label of labels) {
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i]
      if (!label.test(line)) continue
      if (exclusion && exclusion.test(line)) continue
      const amount = lastMoney(line)
      if (amount !== null) return toMinor(amount)
    }
  }
  return null
}

function findTotals(lines: string[]) {
  const totalExclusion =
    /sub\s*total|total\s*(?:qty|quantity|items?|units?|discount|tax|vat|gst|amount\s*in\s*words)|tax\s*total|vat\s*total|gst\s*total|discount\s*total|\bin\s*words\b/i

  const grandTotal = findAmountByLabels(
    lines,
    [
      /grand\s*total/i,
      /total\s*payable/i,
      /net\s*payable/i,
      /amount\s*payable/i,
      /net\s*amount/i,
      /invoice\s*total/i,
      /total\s*amount/i,
      /total\s*invoice\s*(?:value|amount)/i,
      /\btotal\b/i,
    ],
    totalExclusion,
  )

  let subtotal = findAmountByLabels(
    lines,
    [/sub\s*total/i, /taxable\s*(?:amount|value)/i, /net\s*subtotal/i, /amount\s*before\s*tax/i],
  )
  if (subtotal === null) {
    subtotal = findAmountByLabels(lines, [/\bnet\s*amount\b/i, /\bbase\s*amount\b/i])
  }

  const discount = findAmountByLabels(lines, [/discount\s*total/i, /total\s*discount/i, /^\s*discount\b/i])

  const taxLines = lines.filter((line) => {
    if (!/\b(vat|tax|gst)\b/i.test(line)) return false
    if (/tax\s*(?:invoice|no\.?|number|id|reg|pan|inclusive|exclusive|able)|withholding|\btds\b|vat[\s\/|il!1]*pan|pan[\s\/|il!1]*vat|vat\s*(?:no\.?|number|reg|id)|gst\s*(?:no\.?|number|reg|id)/i.test(line)) {
      return false
    }
    return lastMoney(line) !== null
  })
  const taxTotalLines = taxLines.filter((line) => /\btotal\b|\bamount\b/i.test(line))
  const chosenTaxLines = taxTotalLines.length > 0 ? taxTotalLines : taxLines
  let taxTotal: number | null = null
  for (const line of chosenTaxLines) {
    const amount = lastMoney(line)
    if (amount !== null) taxTotal = (taxTotal ?? 0) + toMinor(amount)
  }

  let detectedRate: number | null = null
  for (const line of taxLines) {
    const rate = firstPercent(line)
    if (rate !== null) {
      detectedRate = rate
      break
    }
  }

  return { grandTotal, subtotal, discount, taxTotal, detectedRate }
}

/* ------------------------------------------------------------------ */
/* Line item extraction                                                */
/* ------------------------------------------------------------------ */

const HEADER_PATTERNS = {
  description: /\b(description|particulars?|products?|items?|goods|narrat(?:ion|ive))\b/i,
  qty: /\b(qty|quantity)\b/i,
  rate: /\b(rate|unit\s*price|price|per\s*unit|unit\s*rate)\b/i,
  amount: /\b(amount|line\s*total|total)\b/i,
}

function isTableHeader(line: string): boolean {
  if (/\b(invoice|date|supplier|bill\s*to|tax\s*no|vat\s*no|phone)\b/i.test(line)) return false
  const hits = Object.values(HEADER_PATTERNS).filter((pattern) => pattern.test(line)).length
  return hits >= 2
}

const TOTALS_START =
  /^(?:\d+\s*[.)]?\s*)?(?:sub\s*total|grand\s*total|total\b|vat\b|tax\b|gst\b|discount\b|amount\s+in\s+words|in\s+words|terms|notes?\b|signature|authori[sz]ed|for\s+[A-Z]|received\s+by|prepared\s+by)/i

const STRONG_TOTALS_ANYWHERE = /\b(grand\s*total|sub\s*total|amount\s+in\s+words|total\s+payable)\b/i

function isTotalsLine(line: string): boolean {
  return TOTALS_START.test(line) || STRONG_TOTALS_ANYWHERE.test(line)
}

interface RowCandidate {
  quantity: number
  unitPrice: number
  discount: number
  taxRate: number | null
  score: number
}

function interpretNumbers(numbers: number[], defaultRate: number | null): RowCandidate | null {
  if (numbers.length === 0) return null
  const amount = numbers[numbers.length - 1]
  const candidates: RowCandidate[] = []

  const evaluate = (quantity: number, unitPrice: number, discount: number, rate: number | null) => {
    if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice) || !Number.isFinite(discount)) return
    if (quantity <= 0 || unitPrice < 0 || discount < 0) return
    const gross = quantity * unitPrice
    if (discount > gross + Math.abs(gross) * 0.01 + 0.01) return
    const net = Math.max(0, gross - discount)
    const effectiveRate = rate ?? defaultRate ?? 0
    const grossWithTax = net * (1 + effectiveRate / 100)
    const error = Math.min(Math.abs(net - amount), Math.abs(grossWithTax - amount)) / Math.max(1, Math.abs(amount))
    candidates.push({ quantity, unitPrice, discount, taxRate: rate, score: error })
  }

  if (numbers.length >= 4) {
    const [qty, price, fourth] = numbers.slice(-4)
    evaluate(qty, price, fourth, null)
    evaluate(qty, price, (qty * price * fourth) / 100, null)
    if (fourth <= 30) evaluate(qty, price, 0, fourth)
  }
  if (numbers.length === 3) {
    const [a, b, c] = numbers
    evaluate(a, b, 0, null)
    evaluate(a, b, (a * b * c) / 100, null)
    if (c <= 30) evaluate(a, b, 0, c)
    evaluate(1, a, b, null)
    evaluate(1, a, 0, b <= 30 ? b : null)
  }
  if (numbers.length === 2) {
    const [a, b] = numbers
    evaluate(1, a, 0, null)
    if (b <= 30 && a > 0) evaluate(1, a, 0, b)
  }
  if (numbers.length === 1) {
    evaluate(1, amount, 0, null)
  }

  if (candidates.length === 0) return null
  candidates.sort((x, y) => x.score - y.score)
  return candidates[0]
}

function parseItemRow(
  rawLine: string,
  defaultRate: number | null,
  numbered = false,
  hasFreeColumn = false,
): ParsedItemDraft | null {
  const line = rawLine.replace(/^[|•*\-–—\s]+/, '').replace(/[|•*]+$/, '').trim()
  if (!line) return null
  // OCR sometimes glues a narrow column to its neighbour ("0.0028,800.00" or
  // "pcs240.00"); split those tokens before scanning numbers from the right.
  const tokens: string[] = []
  for (const raw of line.split(/\s+/)) {
    const gluedNumbers = raw.match(/^([\d,]+\.\d{2})(\d[\d,]*(?:\.\d{2})?)$/)
    if (gluedNumbers) {
      tokens.push(gluedNumbers[1], gluedNumbers[2])
      continue
    }
    const gluedUnit = raw.match(/^([A-Za-z#]{2,5})(\d[\d,]*(?:\.\d{2})?)$/)
    if (gluedUnit) {
      tokens.push(gluedUnit[1], gluedUnit[2])
      continue
    }
    tokens.push(raw)
  }
  const numbers: number[] = []
  let taxRate: number | null = null
  let unit: string | null = null
  let unitSeen = false
  let i = tokens.length - 1

  while (i >= 0) {
    const token = tokens[i]
    const bare = token.replace(/[,.]+$/, '')
    const isPercent = /^[\d.,]+\s*%$/.test(bare)
    const numeric = bare.replace(/^(?:rs\.?|npr|inr|usd|aud|cad|eur|gbp|\$|₹|€|£)/i, '').replace(/[,]/g, '')
    if (/^\d+(?:\.\d+)?$/.test(numeric)) {
      const value = parseNumberToken(bare)
      if (value !== null) {
        if (isPercent) {
          if (taxRate === null && value >= 0 && value <= 100) taxRate = value
        } else {
          numbers.unshift(value)
        }
        i -= 1
        continue
      }
    }
    if (!unitSeen && UNIT_WORDS.has(bare.toLowerCase())) {
      unit = bare.toLowerCase().replace(/\.$/, '')
      unitSeen = true
      i -= 1
      continue
    }
    // Allow a trailing parenthesised figure such as "(10% off)" to be skipped once.
    if (/^\(.*\)$/.test(bare)) {
      i -= 1
      continue
    }
    break
  }

  if (numbers.length === 0) return null
  const nameTokens = tokens.slice(0, i + 1)
  if (nameTokens.length === 0) return null
  let name = nameTokens.join(' ').trim()
  name = name.replace(/^(?:#?\d{1,3}[.)\-:]\s*)/, '').replace(/^[-–—:]\s*/, '').trim()
  // Under an "S.N." header the leading figure is the serial number.
  if (numbered) name = name.replace(/^\d{1,3}\s+(?=[A-Za-z])/, '')
  if (name.length < 2 || !/[A-Za-z]/.test(name)) return null
  if (HEADER_PATTERNS.description.test(name) && HEADER_PATTERNS.qty.test(name)) return null
  if (/\b(?:invoice|date|bill\s*to|phone|mobile|email|website|pan\s*no|vat\s*no|tax\s*no|supplier\s*name)\b/i.test(name) && numbers.length < 3) {
    return null
  }

  // "Qty Free Rate Disc Amount": the free quantity is not billed.
  if (hasFreeColumn && numbers.length >= 5) numbers.splice(-4, 1)

  // A printed zero quantity with a zero amount is kept as printed.
  const zeroRow = numbers.length === 3 && numbers[0] === 0 && numbers[2] === 0
  const candidate = zeroRow
    ? { quantity: 0, unitPrice: numbers[1], discount: 0, taxRate }
    : interpretNumbers(numbers, defaultRate)
  if (!candidate) return null
  if ((!zeroRow && candidate.quantity <= 0) || candidate.unitPrice < 0) return null

  const net = Math.max(0, candidate.quantity * candidate.unitPrice - candidate.discount)
  return {
    product_name: name.replace(/\s{2,}/g, ' ').slice(0, 160),
    quantity: Number(candidate.quantity.toFixed(4)),
    unit,
    unit_price_minor: toMinor(candidate.unitPrice),
    discount_minor: toMinor(candidate.discount),
    tax_rate: candidate.taxRate ?? defaultRate ?? 0,
    net_minor: toMinor(net),
  }
}

function extractItems(
  lines: string[],
  detectedRate: number | null,
  notes: string[],
): ParsedItemDraft[] {
  const headerIndex = lines.findIndex((line) => isTableHeader(line))
  const items: ParsedItemDraft[] = []

  if (headerIndex >= 0) {
    let lastItem: ParsedItemDraft | null = null
    const numbered = /^s\.?\s*n\b|^s[.\/]?no\b|^sr\b|^#/i.test(lines[headerIndex])
    for (let i = headerIndex + 1; i < lines.length; i += 1) {
      const line = lines[i]
      if (isTotalsLine(line)) break
      if (isTableHeader(line) || /^page\s+\d+/i.test(line) || /continued/i.test(line)) continue
      const parsed = parseItemRow(line, detectedRate, numbered, /\bfree\b/i.test(lines[headerIndex]))
      if (parsed) {
        if (
          lastItem &&
          lastItem.product_name.length < 45 &&
          parsed.product_name.length <= 3 &&
          parsed.quantity === 1
        ) {
          // Looks like a wrapped numeric fragment; skip it rather than invent a row.
          continue
        }
        items.push(parsed)
        lastItem = parsed
      }
    }
    if (items.length > 0) {
      notes.push(`Line items read from the table headed "${lines[headerIndex].slice(0, 70)}".`)
      return items
    }
  }

  // Fallback: no table header found — pick up rows that end in at least two figures.
  for (const line of lines) {
    if (isTotalsLine(line)) {
      if (items.length > 0) break
      continue
    }
    if (isTableHeader(line)) continue
    const parsed = parseItemRow(line, detectedRate)
    if (!parsed) continue
    const trailing = line.match(/(?:\d[\d,]*(?:\.\d+)?%?\s*){2,}$/)
    if (!trailing) continue
    if (/\b(?:invoice|date|phone|mobile|email|website|pan|vat|gst|tax\s*no|page|ref|bill\s*to|ship\s*to|supplier|address)\b/i.test(parsed.product_name)) continue
    items.push(parsed)
  }
  if (items.length > 0) {
    notes.push('No table header was found, so line items were inferred from rows ending in figures. Verify each row.')
  }
  return items
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export function parseInvoiceText(rawText: string, options: ParseOptions = {}): ParsedInvoiceDraft {
  const lines = normalizeLines(rawText)
  const notes: string[] = []
  const dateOrder = options.dateOrder ?? 'DMY'
  const currency = detectCurrency(lines, options.defaultCurrency ?? 'NPR')

  const totals = findTotals(lines)
  const items = extractItems(lines, totals.detectedRate, notes)

  // Bills often print the VAT amount without the rate; recognise Nepal's 13%.
  const taxable = (totals.subtotal ?? 0) - (totals.discount ?? 0)
  if (
    totals.detectedRate === null &&
    totals.taxTotal &&
    taxable > 0 &&
    Math.abs(taxable * 0.13 - totals.taxTotal) <= 1
  ) {
    totals.detectedRate = 13
    for (const item of items) item.tax_rate = 13
  }

  const draft: ParsedInvoiceDraft = {
    invoice_number: findInvoiceNumber(lines),
    invoice_date: findInvoiceDate(lines, dateOrder),
    supplier_name: findSupplier(lines),
    supplier_tax_number: findSupplierTax(lines),
    supplier_address: findSupplierAddress(lines),
    currency,
    subtotal_minor: totals.subtotal,
    discount_total_minor: totals.discount,
    tax_total_minor: totals.taxTotal,
    grand_total_minor: totals.grandTotal,
    detected_tax_rate: totals.detectedRate,
    items,
    notes,
  }

  if (!draft.invoice_number) notes.push('No invoice number pattern matched.')
  if (!draft.invoice_date) notes.push('No invoice date pattern matched.')
  if (!draft.supplier_name) notes.push('Supplier name could not be identified.')
  if (draft.grand_total_minor === null) notes.push('No grand total line was found.')

  return draft
}
