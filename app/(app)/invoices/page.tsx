import type { Metadata } from 'next'
import { Suspense } from 'react'
import { InvoicesClient } from './invoices-client'

export const metadata: Metadata = { title: 'Invoices' }

export default function InvoicesPage() {
  return (
    <Suspense fallback={null}>
      <InvoicesClient />
    </Suspense>
  )
}
