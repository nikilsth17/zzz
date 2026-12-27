import type { Metadata } from 'next'
import { InvoiceReviewClient } from './invoice-review-client'

export const metadata: Metadata = { title: 'Review bill' }

export default async function InvoiceReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <InvoiceReviewClient invoiceId={id} />
}
