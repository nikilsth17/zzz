import fs from 'node:fs'
import path from 'node:path'
import type { SupportedMime } from './storage'

export interface SampleBill {
  id: string
  label: string
  supplier: string
  note: string
  mime: SupportedMime
}

const SAMPLES_DIR = path.join(process.cwd(), 'assets', 'samples')

export const SAMPLE_BILLS: SampleBill[] = [
  {
    id: 'abc-inv-001.png',
    label: 'ABC Suppliers · INV-001',
    supplier: 'ABC Suppliers Pvt. Ltd.',
    note: 'PNG image, VAT 13%, mixed letterhead layout',
    mime: 'image/png',
  },
  {
    id: 'sos-2081-045.png',
    label: 'Sagarmatha Office Supplies · SOS-2081-045',
    supplier: 'Sagarmatha Office Supplies',
    note: 'PNG image, PAN, ruled item table',
    mime: 'image/png',
  },
  {
    id: 'kht-7712.png',
    label: 'Kathmandu Hardware & Tools · KHT-7712',
    supplier: 'Kathmandu Hardware & Tools',
    note: 'PNG image, line discounts, day-first date',
    mime: 'image/png',
  },
  {
    id: 'sos-2081-046.pdf',
    label: 'Sagarmatha Office Supplies · SOS-2081-046',
    supplier: 'Sagarmatha Office Supplies',
    note: 'Digital PDF with an embedded text layer',
    mime: 'application/pdf',
  },
  {
    id: 'kht-7713-scan.pdf',
    label: 'Kathmandu Hardware & Tools · KHT-7713',
    supplier: 'Kathmandu Hardware & Tools',
    note: 'Scanned PDF — rendered and OCR processed',
    mime: 'application/pdf',
  },
]

export function getSampleBill(id: string): SampleBill | null {
  return SAMPLE_BILLS.find((sample) => sample.id === id) ?? null
}

export function sampleBillBuffer(id: string): Buffer {
  const sample = getSampleBill(id)
  if (!sample) throw new Error('Unknown sample bill.')
  return fs.readFileSync(path.join(SAMPLES_DIR, sample.id))
}

export const DEMO_SAMPLE_IDS = [
  'abc-inv-001.png',
  'sos-2081-045.png',
  'kht-7712.png',
  'sos-2081-046.pdf',
  'kht-7713-scan.pdf',
]
