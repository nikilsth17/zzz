import type { Metadata } from 'next'
import { UploadClient } from './upload-client'

export const metadata: Metadata = { title: 'Upload bills' }

export default function UploadPage() {
  return <UploadClient />
}
