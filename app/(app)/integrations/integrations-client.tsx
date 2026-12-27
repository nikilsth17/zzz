'use client'

import { Check, Copy, ExternalLink, KeyRound, Loader2, Plus, ShieldCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ClientError, swrFetcher } from '@/lib/client'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

interface ApiKeyRecord {
  id: string
  name: string
  key_prefix: string
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

interface CreatedKey {
  id: string
  name: string
  key: string
  prefix: string
}

const SAMPLE_DOCUMENT = `{
  "document_type": "purchase",
  "invoice": {
    "invoice_number": "INV-001",
    "invoice_date": "2026-12-14",
    "currency": "NPR",
    "status": "APPROVED"
  },
  "supplier": { "name": "ABC Suppliers Pvt. Ltd.", "tax_number": "301234567" },
  "items": [
    {
      "product_name": "Basmati Rice",
      "quantity": 10,
      "unit": "kg",
      "unit_price": 100,
      "discount": 0,
      "tax_rate": 13,
      "line_total": 1130
    }
  ],
  "totals": { "subtotal": 1000, "discount_total": 0, "tax_total": 130, "grand_total": 1130 }
}`

const ENDPOINTS: Array<{ method: string; path: string; description: string }> = [
  { method: 'GET', path: '/api/v1/integrations/purchases', description: 'Approved purchases as standardized documents. Filter with status, from, to, supplier_id, page, limit.' },
  { method: 'GET', path: '/api/v1/integrations/purchases/{id}', description: 'One approved purchase document by its PurchaseScan id.' },
  { method: 'GET', path: '/api/v1/invoices', description: 'Session API: list bills with status, search, supplier and date filters.' },
  { method: 'POST', path: '/api/v1/invoices/upload', description: 'Session API: upload PDF, PNG or JPG bills as multipart field "files".' },
  { method: 'PATCH', path: '/api/v1/invoices/{id}', description: 'Session API: correct header fields, line items and stated totals.' },
  { method: 'POST', path: '/api/v1/invoices/{id}/approve', description: 'Session API: approve a bill once blocking issues are resolved.' },
  { method: 'POST', path: '/api/v1/exports', description: 'Session API: export xlsx, pdf, csv or json for chosen or approved bills.' },
]

const METHOD_STYLES: Record<string, string> = {
  GET: 'border-primary/25 bg-primary/10 text-primary',
  POST: 'border-accent-foreground/20 bg-accent text-accent-foreground',
  PATCH: 'border-border bg-muted text-muted-foreground',
  DELETE: 'border-destructive/25 bg-destructive/10 text-destructive',
}

function CodeBlock({ children, className }: { children: string; className?: string }) {
  return (
    <pre
      className={cn(
        'max-h-96 overflow-auto rounded-lg border border-border bg-background/70 p-4 text-[11.5px] leading-relaxed break-words whitespace-pre-wrap text-foreground/90',
        className,
      )}
    >
      <code>{children}</code>
    </pre>
  )
}

export function IntegrationsClient() {
  const { data, isLoading, mutate } = useSWR<{ data: ApiKeyRecord[]; can_manage: boolean }>('/api/v1/api-keys', swrFetcher)
  const keys = data?.data ?? []
  const canManage = data?.can_manage ?? false

  const [origin, setOrigin] = useState('https://your-app.example')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [keyName, setKeyName] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedKey | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    setCreating(true)
    try {
      const result = await api<{ api_key: CreatedKey }>('/api/v1/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName.trim() }),
      })
      setCreated(result.api_key)
      setKeyName('')
      setDialogOpen(false)
      setCopied(false)
      await mutate()
    } catch (err) {
      setFormError(err instanceof ClientError ? err.message : 'Could not create the API key.')
    } finally {
      setCreating(false)
    }
  }

  async function revoke(id: string) {
    setRevokingId(id)
    try {
      await api(`/api/v1/api-keys/${id}`, { method: 'DELETE' })
      toast.success('API key revoked. Requests using it will now fail.')
      setConfirmId(null)
      await mutate()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not revoke the key.')
    } finally {
      setRevokingId(null)
    }
  }

  async function copyKey() {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.key)
      setCopied(true)
      toast.success('API key copied to the clipboard.')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Copying is blocked in this browser. Select the key and copy it manually.')
    }
  }

  const curlExample = `curl -s "${origin}/api/v1/integrations/purchases?limit=20" \\
  -H "Authorization: Bearer ${created?.key ?? 'ps_live_your_key_here'}" \\
  -H "Accept: application/json"`

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Output"
        title="Integrations & API"
        description="Give your accounting system or ERP a key to pull approved purchases as standardized JSON. Keys belong to this workspace only and can be revoked at any time."
        actions={
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[13px] font-medium hover:bg-muted"
          >
            OpenAPI spec
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        }
      />

      {created ? (
        <section className="rounded-xl border border-primary/30 bg-accent/70 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-medium text-accent-foreground">
                Copy your new key “{created.name}” now — it will not be shown again.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <code className="min-w-0 flex-1 rounded-lg border border-primary/25 bg-card px-3 py-2.5 font-mono text-[12px] break-all text-foreground select-all">
                  {created.key}
                </code>
                <Button type="button" onClick={copyKey} className="h-10 shrink-0 px-3.5 text-[13px]">
                  {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy key'}
                </Button>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-accent-foreground/80">
                Only a hash of this key is stored. If you lose it, revoke it and create a new one.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreated(null)}
              className="shrink-0 text-[12px] text-accent-foreground/80 underline-offset-2 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[0.95fr_1.05fr] xl:items-start">
        <section className="min-w-0 rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4">
            <div>
              <h2 className="display flex items-center gap-2 text-base leading-tight">
                <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                API keys
              </h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                Send a key as <code className="font-mono text-[11.5px]">Authorization: Bearer ps_live_…</code>
              </p>
            </div>
            <Button
              type="button"
              onClick={() => {
                setFormError(null)
                setDialogOpen(true)
              }}
              disabled={!canManage}
              title={canManage ? undefined : 'Only workspace owners and admins can create keys.'}
              className="h-9 px-3.5 text-[13px]"
            >
              <Plus className="size-4" aria-hidden="true" />
              Create key
            </Button>
          </div>

          {isLoading && !data ? (
            <div className="space-y-2 px-5 pb-5">
              <Skeleton className="h-14 rounded-lg" />
              <Skeleton className="h-14 rounded-lg" />
            </div>
          ) : keys.length === 0 ? (
            <div className="border-t border-border px-5 py-9 text-center">
              <KeyRound className="mx-auto mb-2 size-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-[13px] font-medium">No API keys yet</p>
              <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
                Create a key for your accounting tool. Requests can only read approved purchases from this
                workspace, and only until the key is revoked.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {keys.map((key) => {
                const revoked = Boolean(key.revoked_at)
                return (
                  <li key={key.id} className="px-5 py-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-[13px] font-medium">
                          {key.name}
                          <span
                            className={cn(
                              'rounded-full border px-1.5 py-0.5 text-[10px] tracking-wide uppercase',
                              revoked
                                ? 'border-border bg-muted text-muted-foreground'
                                : 'border-primary/25 bg-primary/10 text-primary',
                            )}
                          >
                            {revoked ? 'Revoked' : 'Active'}
                          </span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">{key.key_prefix}</p>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          Created {formatDateTime(key.created_at)}
                          {key.last_used_at ? ` · last used ${formatDateTime(key.last_used_at)}` : ' · never used'}
                          {key.revoked_at ? ` · revoked ${formatDateTime(key.revoked_at)}` : ''}
                        </p>
                      </div>
                      {!revoked && canManage ? (
                        confirmId === key.id ? (
                          <span className="flex shrink-0 items-center gap-1.5">
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              disabled={revokingId === key.id}
                              onClick={() => revoke(key.id)}
                            >
                              {revokingId === key.id ? <Loader2 className="size-3 animate-spin" /> : 'Revoke'}
                            </Button>
                            <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmId(null)}>
                              Cancel
                            </Button>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => setConfirmId(key.id)}
                            className="shrink-0 text-muted-foreground"
                          >
                            Revoke
                          </Button>
                        )
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="border-t border-border px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
            Integration requests are rate limited to 120 calls per minute per key. Revoked keys fail immediately.
          </div>
        </section>

        <section className="min-w-0 rounded-xl border border-border bg-card p-5">
          <h2 className="display text-base leading-tight">Pull approved purchases</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
            Only bills with status <span className="font-medium text-foreground">APPROVED</span> are returned by
            default. Pass <code className="font-mono text-[11.5px]">?status=EXTRACTED</code> if your tool needs
            earlier stages too.
          </p>
          <div className="mt-4 space-y-3">
            <div>
              <p className="mb-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Example request
              </p>
              <CodeBlock>{curlExample}</CodeBlock>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Response shape
              </p>
              <CodeBlock>{`{
  "data": [
    { "id": "…", ...purchase document… }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 12, "pages": 1 }
}`}</CodeBlock>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.05fr_0.95fr] xl:items-start">
        <section className="min-w-0 rounded-xl border border-border bg-card p-5">
          <h2 className="display text-base leading-tight">REST endpoints</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Integration routes use an API key. App routes use the workspace session cookie. See the OpenAPI spec for
            full parameter lists.
          </p>
          <ul className="mt-4 divide-y divide-border">
            {ENDPOINTS.map((endpoint) => (
              <li key={`${endpoint.method}-${endpoint.path}`} className="flex items-start gap-3 py-2.5">
                <span
                  className={cn(
                    'mt-0.5 w-14 shrink-0 rounded-md border px-1.5 py-0.5 text-center text-[10.5px] font-bold tracking-wider',
                    METHOD_STYLES[endpoint.method] ?? METHOD_STYLES.PATCH,
                  )}
                >
                  {endpoint.method}
                </span>
                <div className="min-w-0">
                  <code className="block font-mono text-[12px] break-all text-foreground">{endpoint.path}</code>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{endpoint.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="min-w-0 rounded-xl border border-border bg-card p-5">
          <h2 className="display text-base leading-tight">Standardized purchase document</h2>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
            The same structure is used for JSON exports and integration responses. Line totals include tax:{' '}
            <span className="text-foreground">(quantity × unit_price − discount) + tax</span>.
          </p>
          <CodeBlock className="mt-4 max-h-[420px]">{SAMPLE_DOCUMENT}</CodeBlock>
        </section>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create an API key</DialogTitle>
          </DialogHeader>
          <form onSubmit={createKey} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="key-name">What will use this key?</Label>
              <Input
                id="key-name"
                required
                value={keyName}
                onChange={(event) => setKeyName(event.target.value)}
                placeholder="Accounting sync"
                className="h-9 bg-background"
              />
            </div>
            {formError ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {formError}
              </p>
            ) : null}
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              The key can only read this workspace&apos;s purchases. It is shown once, right after creation.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating || keyName.trim().length < 2}>
                {creating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                Create key
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
