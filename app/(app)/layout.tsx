import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { AppShell } from '@/components/app-shell'
import { getAuth } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const auth = await getAuth()
  if (!auth) redirect('/')

  return (
    <AppShell
      user={{ name: auth.user.name, email: auth.user.email }}
      company={{ name: auth.company.name, currency: auth.company.currency }}
      role={auth.role}
    >
      {children}
    </AppShell>
  )
}
