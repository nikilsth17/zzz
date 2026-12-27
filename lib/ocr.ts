import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { createWorker } from 'tesseract.js'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'

export interface ExtractedPage {
  pageNumber: number
  method: 'pdf-text' | 'ocr'
  text: string
}

export interface ExtractionResult {
  pages: ExtractedPage[]
  rawText: string
  engine: string
  pageCount: number
  confidence: number | null
  notes: string[]
}

const TESSDATA_LOCAL = path.join(process.cwd(), 'assets', 'tessdata')
const MAX_OCR_PAGES = 8
const MIN_DIGITAL_TEXT_CHARS = 40
const PDF_RENDER_SCALE = 2

/* ------------------------------------------------------------------ */
/* Shared Tesseract worker                                             */
/* ------------------------------------------------------------------ */

interface WorkerState {
  worker: Awaited<ReturnType<typeof createWorker>> | null
  chain: Promise<unknown>
}

declare global {
  // eslint-disable-next-line no-var
  var __psOcrWorker: WorkerState | undefined
}

function workerState(): WorkerState {
  if (!globalThis.__psOcrWorker) {
    globalThis.__psOcrWorker = { worker: null, chain: Promise.resolve() }
  }
  return globalThis.__psOcrWorker
}

async function getWorker() {
  const state = workerState()
  if (!state.worker) {
    const langPath = fs.existsSync(path.join(TESSDATA_LOCAL, 'eng.traineddata.gz'))
      ? TESSDATA_LOCAL
      : 'https://tessdata.projectnaptha.com/4.0.0'
    state.worker = await createWorker('eng', 1, {
      langPath,
      cachePath: path.join(process.cwd(), '.data', 'tess-cache'),
    })
  }
  return state.worker
}

/** Page segmentation modes: 6 reads table rows in order, 4 handles banners. */
export type OcrPsm = '4' | '6' | '11'

async function ocrImage(buffer: Buffer, psm: OcrPsm): Promise<{ text: string; confidence: number }> {
  const state = workerState()
  const task = state.chain.then(async () => {
    try {
      const worker = await getWorker()
      await worker.setParameters({ tessedit_pageseg_mode: psm as never })
      const { data } = await worker.recognize(buffer)
      return { text: data.text ?? '', confidence: data.confidence ?? 0 }
    } catch (error) {
      // A crashed worker cannot be reused; drop it so the next call starts clean.
      const broken = state.worker
      state.worker = null
      try {
        await broken?.terminate()
      } catch {
        // ignore termination errors
      }
      throw error
    }
  })
  state.chain = task.catch(() => undefined)
  return task
}

/* ------------------------------------------------------------------ */
/* Image preprocessing                                                 */
/* ------------------------------------------------------------------ */

async function preprocessImage(input: Buffer): Promise<Buffer> {
  const image = sharp(input, { failOn: 'none' }).rotate()
  const meta = await image.metadata()
  const width = meta.width ?? 0
  let pipeline = image.flatten({ background: '#ffffff' }).grayscale().normalize()
  if (width > 0 && width < 1600) {
    pipeline = pipeline.resize({ width: 1600 })
  } else if (width > 3200) {
    pipeline = pipeline.resize({ width: 2600 })
  }
  const { data, info } = await pipeline.toColourspace('b-w').raw().toBuffer({ resolveWithObject: true })

  // Lines are removed before sharpening, which would leave halos behind them.
  return sharp(removeRuledLines(data, info.width, info.height), {
    raw: { width: info.width, height: info.height, channels: 1 },
  })
    .linear(1.12, -8)
    .median(3)
    .sharpen({ sigma: 1.2 })
    .png()
    .toBuffer()
}

/**
 * Whitens long, thin horizontal and vertical strokes (table borders and the
 * boxes around VAT/PAN digits), which otherwise make Tesseract drop table rows
 * or read box edges as characters. Thick letterhead strokes are kept.
 */
function removeRuledLines(pixels: Buffer, width: number, height: number): Buffer {
  const out = Buffer.from(pixels)
  const minLength = Math.round(width / 40)
  const size = Math.round(width / 320) + 1
  const dark = (index: number) => pixels[index] < 200

  // Marks every dark square of `size` pixels: only thick strokes contain one.
  const thick = new Uint8Array(pixels.length)
  const run = new Uint16Array(width)
  for (let y = 0; y < height; y += 1) {
    let columns = 0
    for (let x = 0; x < width; x += 1) {
      run[x] = dark(y * width + x) ? run[x] + 1 : 0
      columns = run[x] >= size ? columns + 1 : 0
      if (columns < size) continue
      for (let dy = 0; dy < size; dy += 1) {
        const row = (y - dy) * width
        thick.fill(1, row + x - size + 1, row + x + 1)
      }
    }
  }

  // Also clears one pixel around the stroke to remove its soft edges.
  const erase = (x: number, y: number) => {
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
        if (!thick[ny * width + nx]) out[ny * width + nx] = 255
      }
    }
  }

  const scan = (lanes: number, length: number, toXY: (lane: number, i: number) => [number, number]) => {
    for (let lane = 0; lane < lanes; lane += 1) {
      let start = 0
      for (let i = 0; i <= length; i += 1) {
        if (i < length) {
          const [x, y] = toXY(lane, i)
          if (dark(y * width + x)) continue
        }
        if (i - start >= minLength) {
          for (let k = start; k < i; k += 1) {
            const [x, y] = toXY(lane, k)
            if (!thick[y * width + x]) erase(x, y)
          }
        }
        start = i + 1
      }
    }
  }

  scan(height, width, (y, x) => [x, y]) // horizontal lines
  scan(width, height, (x, y) => [x, y]) // vertical lines
  return out
}

/* ------------------------------------------------------------------ */
/* PDF helpers                                                         */
/* ------------------------------------------------------------------ */

interface PdfTextItem {
  str?: string
  transform?: number[]
}

/**
 * Rebuilds visual lines from PDF text items using their baseline transform so
 * that invoice tables keep row structure instead of running together.
 */
function pdfItemsToLines(items: PdfTextItem[]): string {
  const rows: Array<{ y: number; x: number; str: string }> = []
  for (const item of items) {
    if (typeof item.str !== 'string' || item.str.trim() === '') continue
    const transform = item.transform ?? [1, 0, 0, 1, 0, 0]
    rows.push({ y: Math.round(transform[5]), x: transform[4] ?? 0, str: item.str })
  }
  rows.sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x))
  const lines: string[] = []
  let currentY: number | null = null
  let current: string[] = []
  for (const row of rows) {
    if (currentY === null || Math.abs(row.y - currentY) <= 3) {
      if (currentY === null) currentY = row.y
      current.push(row.str)
    } else {
      lines.push(current.join(' ').replace(/\s+/g, ' ').trim())
      current = [row.str]
      currentY = row.y
    }
  }
  if (current.length > 0) lines.push(current.join(' ').replace(/\s+/g, ' ').trim())
  return lines.filter(Boolean).join('\n')
}

async function extractFromPdf(buffer: Buffer, psm: OcrPsm): Promise<ExtractionResult> {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  })
  const pdf = await loadingTask.promise
  const pages: ExtractedPage[] = []
  const notes: string[] = []
  let confidence: number | null = null
  const ocrCount = { value: 0 }

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const digitalText = pdfItemsToLines(content.items as PdfTextItem[])
      const compact = digitalText.replace(/\s+/g, '')

      if (compact.length >= MIN_DIGITAL_TEXT_CHARS) {
        pages.push({ pageNumber, method: 'pdf-text', text: digitalText })
      } else if (ocrCount.value >= MAX_OCR_PAGES) {
        pages.push({ pageNumber, method: 'ocr', text: '' })
      } else {
        ocrCount.value += 1
        const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        const context = canvas.getContext('2d')
        await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport }).promise
        const png = canvas.toBuffer('image/png')
        const result = await ocrImage(await preprocessImage(png), psm)
        pages.push({ pageNumber, method: 'ocr', text: result.text.trim() })
        confidence = confidence === null ? result.confidence : Math.min(confidence, result.confidence)
      }
      page.cleanup()
    }
  } finally {
    await loadingTask.destroy()
  }

  if (ocrCount.value >= MAX_OCR_PAGES && pdf.numPages > MAX_OCR_PAGES) {
    notes.push(`Only the first ${MAX_OCR_PAGES} scanned pages were OCR processed.`)
  }
  const rawText = pages
    .filter((p) => p.text)
    .map((p) => (pages.length > 1 ? `--- Page ${p.pageNumber} ---\n${p.text}` : p.text))
    .join('\n\n')
  return {
    pages,
    rawText,
    engine: ocrCount.value > 0 ? 'pdfjs + tesseract.js' : 'pdfjs (embedded text)',
    pageCount: pdf.numPages,
    confidence,
    notes,
  }
}

async function extractFromImage(buffer: Buffer, psm: OcrPsm): Promise<ExtractionResult> {
  const prepared = await preprocessImage(buffer)
  const result = await ocrImage(prepared, psm)
  const text = result.text.trim()
  return {
    pages: [{ pageNumber: 1, method: 'ocr', text }],
    rawText: text,
    engine: 'sharp + tesseract.js',
    pageCount: 1,
    confidence: result.confidence,
    notes: text.length === 0 ? ['No text could be recognised in this image.'] : [],
  }
}

export async function extractDocument(
  filePath: string,
  mime: string,
  options: { psm?: OcrPsm } = {},
): Promise<ExtractionResult> {
  const buffer = fs.readFileSync(filePath)
  const psm = options.psm ?? '6'
  if (mime === 'application/pdf') {
    try {
      return await extractFromPdf(buffer, psm)
    } catch (error) {
      throw new Error(
        `Could not read the PDF document: ${error instanceof Error ? error.message : 'unknown error'}`,
      )
    }
  }
  if (mime === 'image/jpeg' || mime === 'image/png') {
    return extractFromImage(buffer, psm)
  }
  throw new Error(`Unsupported file type: ${mime}`)
}
