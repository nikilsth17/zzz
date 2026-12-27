import fs from 'node:fs'
import path from 'node:path'
import { randomToken } from './ids'
import { ApiError } from './http'

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'uploads')

export const SUPPORTED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
} as const

export type SupportedMime = keyof typeof SUPPORTED_TYPES

/** Detect the real file type from magic bytes; never trust the client header. */
export function detectMime(buffer: Buffer): SupportedMime | null {
  if (buffer.length < 8) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  return null
}

function safeJoin(storedName: string): string {
  const resolved = path.resolve(STORAGE_ROOT, storedName)
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new ApiError('Invalid file path.', 400)
  }
  return resolved
}

export function saveUpload(companyId: string, buffer: Buffer, mime: SupportedMime): { storedName: string; size: number } {
  const dir = path.join(STORAGE_ROOT, companyId)
  fs.mkdirSync(dir, { recursive: true })
  const storedName = path.join(companyId, `${randomToken(18)}.${SUPPORTED_TYPES[mime]}`)
  const target = safeJoin(storedName)
  fs.writeFileSync(target, buffer, { mode: 0o640 })
  return { storedName, size: buffer.length }
}

export function readUpload(storedName: string): Buffer {
  return fs.readFileSync(safeJoin(storedName))
}

export function uploadPath(storedName: string): string {
  return safeJoin(storedName)
}

export function deleteUpload(storedName: string): void {
  try {
    fs.unlinkSync(safeJoin(storedName))
  } catch {
    // File may already be gone; deletion is best-effort.
  }
}
