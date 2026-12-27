import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthGateway } from './auth-gateway'
import { getAuth } from '@/lib/auth'

export const metadata: Metadata = {
  title: 'PurchaseScan — Purchase bills in, clean books out',
  description:
    'Upload purchase bills as PDF or photos. PurchaseScan extracts supplier, items, tax and totals with OCR, validates the arithmetic, and exports approved purchases as JSON, Excel, CSV or PDF.',
}

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const auth = await getAuth()
  if (auth) redirect('/dashboard')
  return <AuthGateway />
}
