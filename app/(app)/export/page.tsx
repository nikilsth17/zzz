import type { Metadata } from 'next'
import { ExportClient } from './export-client'

export const metadata: Metadata = { title: 'Export center' }

export default function ExportPage() {
  return <ExportClient />
}
