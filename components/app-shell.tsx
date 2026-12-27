'use client'

import {
  Building2,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plug,
  ReceiptText,
  Truck,
  UploadCloud,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { BrandWordmark } from '@/components/brand-mark'
import { cn } from '@/lib/utils'

interface NavItem {
  href: string
  label: string
  icon: typeof LayoutDashboard
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/invoices', label: 'Invoices', icon: ReceiptText },
      { href: '/upload', label: 'Upload bills', icon: UploadCloud },
    ],
  },
  {
    label: 'Directory',
    items: [
      { href: '/suppliers', label: 'Suppliers', icon: Truck },
      { href: '/products', label: 'Products', icon: Package },
    ],
  },
  {
    label: 'Output',
    items: [
      { href: '/export', label: 'Export center', icon: FileSpreadsheet },
      { href: '/integrations', label: 'Integrations & API', icon: Plug },
    ],
  },
]

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MEMBER: 'Member',
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

function SidebarContent({
  company,
  user,
  role,
  onNavigate,
  onLogout,
  loggingOut,
}: {
  company: { name: string; currency: string }
  user: { name: string; email: string }
  role: string
  onNavigate?: () => void
  onLogout: () => void
  loggingOut: boolean
}) {
  const pathname = usePathname()
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-6 pb-4">
        <Link href="/dashboard" onClick={onNavigate} className="inline-flex">
          <BrandWordmark className="text-sidebar-foreground" markClassName="[--cut:var(--sidebar)]" />
        </Link>
        <div className="mt-5 flex items-center gap-2.5 rounded-lg border border-sidebar-border bg-sidebar-accent/40 px-3 py-2.5">
          <Building2 className="size-4 shrink-0 text-sidebar-foreground/70" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate text-[13px] leading-tight font-medium">{company.name}</p>
            <p className="mt-0.5 text-[11px] text-sidebar-foreground/60">Books in {company.currency}</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2" aria-label="Primary">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[10.5px] font-semibold tracking-[0.18em] text-sidebar-foreground/45 uppercase">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href)
                const Icon = item.icon
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors',
                        active
                          ? 'bg-sidebar-primary font-medium text-sidebar-primary-foreground shadow-sm'
                          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {item.label}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-sidebar-border px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium">{user.name}</p>
            <p className="truncate text-[11.5px] text-sidebar-foreground/60">{user.email}</p>
          </div>
          <span className="shrink-0 rounded-full border border-sidebar-border px-2 py-0.5 text-[10px] tracking-wide text-sidebar-foreground/70 uppercase">
            {ROLE_LABELS[role] ?? role}
          </span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          disabled={loggingOut}
          className="mt-3 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground disabled:opacity-60"
        >
          <LogOut className="size-4" aria-hidden="true" />
          {loggingOut ? 'Signing out…' : 'Sign out'}
        </button>
        <p className="mt-3 px-1 text-[10.5px] leading-relaxed text-sidebar-foreground/45">
          Files are stored privately for this workspace and never listed publicly.
        </p>
      </div>
    </div>
  )
}

export function AppShell({
  user,
  company,
  role,
  children,
}: {
  user: { name: string; email: string }
  company: { name: string; currency: string }
  role: string
  children: ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' })
    } finally {
      setLoggingOut(false)
      router.replace('/')
      router.refresh()
    }
  }

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[268px] bg-sidebar text-sidebar-foreground lg:block">
        <SidebarContent
          company={company}
          user={user}
          role={role}
          onLogout={handleLogout}
          loggingOut={loggingOut}
        />
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur lg:hidden">
        <Link href="/dashboard" className="inline-flex">
          <BrandWordmark />
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation"
          aria-expanded={drawerOpen}
          className="flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground"
        >
          <Menu className="size-5" aria-hidden="true" />
        </button>
      </header>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-[286px] max-w-[86vw] flex-col bg-sidebar text-sidebar-foreground shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-3 flex size-8 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <SidebarContent
              company={company}
              user={user}
              role={role}
              onNavigate={() => setDrawerOpen(false)}
              onLogout={handleLogout}
              loggingOut={loggingOut}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[268px]">
        <main id="main" className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
          {children}
        </main>
      </div>
    </div>
  )
}
