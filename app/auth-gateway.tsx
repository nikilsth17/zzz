'use client'

import { ArrowRight, Loader2, Stamp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { BrandWordmark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ClientError } from '@/lib/client'
import { CURRENCIES } from '@/lib/format'
import { cn } from '@/lib/utils'

type Mode = 'signin' | 'signup'

const PIPELINE = [
  ['01', 'Upload', 'PDF, PNG or JPG bills'],
  ['02', 'Extract', 'OCR + rule-based parsing'],
  ['03', 'Validate', 'Totals, tax and duplicates'],
  ['04', 'Review', 'Fix anything flagged'],
  ['05', 'Approve', 'Human sign-off, logged'],
  ['06', 'Export', 'JSON, Excel, CSV, PDF'],
]

export function AuthGateway() {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [currency, setCurrency] = useState('NPR')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (mode === 'signin') {
        await api('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        })
      } else {
        await api('/api/v1/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, companyName, currency }),
        })
      }
      router.replace('/dashboard')
      router.refresh()
    } catch (err) {
      setError(err instanceof ClientError ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function openDemo() {
    setError(null)
    setDemoLoading(true)
    try {
      await api('/api/v1/auth/demo', { method: 'POST' })
      router.replace('/dashboard')
      router.refresh()
    } catch (err) {
      setError(err instanceof ClientError ? err.message : 'Could not open the sample workspace.')
      setDemoLoading(false)
    }
  }

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
  }

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1.08fr_1fr]">
      {/* Brand panel */}
      <section className="relative flex flex-col justify-between overflow-hidden bg-primary px-6 py-7 text-primary-foreground sm:px-10 lg:px-14 lg:py-11">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-10 left-6 hidden w-px bg-primary-foreground/10 sm:block lg:left-14"
        />
        <div className="relative">
          <BrandWordmark className="text-primary-foreground" markClassName="[--cut:var(--primary)]" />
        </div>

        <div className="relative mt-10 max-w-xl lg:mt-0">
          <p className="text-[11px] font-semibold tracking-[0.2em] text-primary-foreground/60 uppercase">
            Purchase bill intake &middot; OCR &middot; validation
          </p>
          <h1 className="display mt-4 text-[2.15rem] leading-[1.06] text-balance sm:text-5xl lg:text-[3.15rem]">
            Every purchase bill, checked before it reaches your books.
          </h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-primary-foreground/80">
            Drop in a PDF or photograph of a bill. PurchaseScan reads the supplier, items, tax and totals,
            tests the arithmetic, and holds anything doubtful for review before it can be approved or exported.
          </p>

          <ol className="mt-9 grid max-w-lg grid-cols-2 gap-x-8 gap-y-3 border-t border-primary-foreground/15 pt-6 sm:grid-cols-3">
            {PIPELINE.map(([step, label, detail]) => (
              <li key={step} className="flex gap-2.5">
                <span className="pt-0.5 text-[11px] font-semibold text-primary-foreground/45 tabular-nums">{step}</span>
                <span>
                  <span className="block text-[13.5px] leading-tight font-medium">{label}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-primary-foreground/60">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="relative mt-10 hidden max-w-md lg:mt-8 lg:block">
          <div className="relative rounded-lg border border-primary-foreground/15 bg-primary-foreground/[0.06] p-5 backdrop-blur-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] tracking-[0.16em] text-primary-foreground/55 uppercase">Sample extraction</p>
                <p className="display mt-1.5 text-lg leading-none">ABC Suppliers Pvt. Ltd.</p>
                <p className="mt-1 text-xs text-primary-foreground/60">Invoice INV-001 &middot; 14 Dec 2026</p>
              </div>
              <span className="order-2 inline-flex rotate-3 items-center gap-1 rounded-sm border-2 border-primary-foreground/70 px-2 py-1 text-[10px] font-bold tracking-[0.14em] text-primary-foreground uppercase">
                <Stamp className="size-3" aria-hidden="true" />
                Approved
              </span>
            </div>
            <dl className="mt-4 space-y-1.5 border-t border-primary-foreground/15 pt-3 text-[13px]">
              {[
                ['Basmati Rice', '10 kg × 100.00', '1,000.00'],
                ['Sugar', '5 kg × 80.00', '400.00'],
                ['Mustard Oil', '4 ltr × 250.00', '1,000.00'],
              ].map(([item, calc, amount]) => (
                <div key={item} className="flex items-baseline justify-between gap-3">
                  <dt className="truncate text-primary-foreground/85">{item}</dt>
                  <dd className="flex shrink-0 gap-3 tabular-nums">
                    <span className="text-primary-foreground/50">{calc}</span>
                    <span className="w-20 text-right">{amount}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex justify-between border-t border-primary-foreground/15 pt-3 text-[13px]">
              <span className="text-primary-foreground/65">VAT 13% &middot; Grand total</span>
              <span className="font-semibold tabular-nums">Rs. 2,712.00</span>
            </div>
          </div>
          <p className="mt-4 text-[11px] tracking-wide text-primary-foreground/45">
            PDF &middot; PNG &middot; JPG up to 8 MB &nbsp;&nbsp;/&nbsp;&nbsp; Exports: XLSX &middot; CSV &middot; JSON &middot; PDF
          </p>
        </div>
      </section>

      {/* Auth panel */}
      <section className="flex items-center justify-center px-5 py-10 sm:px-8 lg:px-10">
        <div className="w-full max-w-[420px]">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-[0_1px_0_rgba(21,25,23,0.03),0_24px_48px_-30px_rgba(15,71,54,0.45)] sm:p-8">
            <div role="tablist" aria-label="Account access" className="mb-6 grid grid-cols-2 rounded-lg bg-muted p-1">
              {(['signin', 'signup'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  onClick={() => switchMode(tab)}
                  className={cn(
                    'h-8 rounded-md text-[13px] font-medium transition-colors',
                    mode === tab
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab === 'signin' ? 'Sign in' : 'Create account'}
                </button>
              ))}
            </div>

            <h2 className="display text-[1.35rem] leading-tight">
              {mode === 'signin' ? 'Welcome back' : 'Set up your workspace'}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {mode === 'signin'
                ? 'Sign in to pick up where the pile of bills left off.'
                : 'One account per workspace. You can add suppliers and products once you are in.'}
            </p>

            <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
              {mode === 'signup' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="name">Your name</Label>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Sita Sharma"
                    className="h-10 bg-background"
                  />
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="email">Work email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@company.com"
                  className="h-10 bg-background"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  className="h-10 bg-background"
                />
              </div>

              {mode === 'signup' ? (
                <div className="grid grid-cols-[1fr_104px] gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="companyName">Company name</Label>
                    <Input
                      id="companyName"
                      name="companyName"
                      autoComplete="organization"
                      required
                      value={companyName}
                      onChange={(event) => setCompanyName(event.target.value)}
                      placeholder="Himal Traders Pvt. Ltd."
                      className="h-10 bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="currency">Currency</Label>
                    <select
                      id="currency"
                      name="currency"
                      value={currency}
                      onChange={(event) => setCurrency(event.target.value)}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                    >
                      {CURRENCIES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
                  {error}
                </p>
              ) : null}

              <Button type="submit" disabled={submitting || demoLoading} className="h-10 w-full text-sm">
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    {mode === 'signin' ? 'Signing in…' : 'Creating workspace…'}
                  </>
                ) : (
                  <>
                    {mode === 'signin' ? 'Sign in' : 'Create workspace'}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={openDemo}
              disabled={demoLoading || submitting}
              className="h-10 w-full border-primary/25 bg-accent/50 text-sm text-accent-foreground hover:bg-accent"
            >
              {demoLoading ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Preparing sample bills…
                </>
              ) : (
                'Open a sample workspace'
              )}
            </Button>
            <p className="mt-2.5 text-center text-[12px] leading-relaxed text-muted-foreground">
              Creates a private workspace with five sample bills, read live by the OCR pipeline.
            </p>
          </div>

          <p className="mt-5 text-center text-[12px] leading-relaxed text-muted-foreground">
            Bills and extracted data stay inside your workspace and are never listed publicly.
          </p>
        </div>
      </section>
    </div>
  )
}
