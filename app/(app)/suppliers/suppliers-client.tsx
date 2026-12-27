'use client'

import { Loader2, Pencil, Plus, Search, Trash2, Truck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import useSWR from 'swr'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ClientError, swrFetcher } from '@/lib/client'
import type { Supplier } from '@/lib/types'

interface SupplierForm {
  name: string
  tax_number: string
  phone: string
  address: string
}

const EMPTY_FORM: SupplierForm = { name: '', tax_number: '', phone: '', address: '' }

export function SuppliersClient() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [form, setForm] = useState<SupplierForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  const query = debounced ? `?search=${encodeURIComponent(debounced)}` : ''
  const { data, isLoading, mutate } = useSWR<{ data: Supplier[] }>(`/api/v1/suppliers${query}`, swrFetcher, {
    keepPreviousData: true,
  })
  const suppliers = data?.data ?? []

  function openCreate() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setError(null)
    setDialogOpen(true)
  }

  function openEdit(supplier: Supplier) {
    setEditing(supplier)
    setForm({
      name: supplier.name,
      tax_number: supplier.tax_number ?? '',
      phone: supplier.phone ?? '',
      address: supplier.address ?? '',
    })
    setError(null)
    setDialogOpen(true)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        tax_number: form.tax_number.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
      }
      if (editing) {
        await api(`/api/v1/suppliers/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        toast.success('Supplier updated.')
      } else {
        await api('/api/v1/suppliers', { method: 'POST', body: JSON.stringify(payload) })
        toast.success('Supplier added.')
      }
      setDialogOpen(false)
      await mutate()
    } catch (err) {
      setError(err instanceof ClientError ? err.message : 'Could not save the supplier.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(supplier: Supplier) {
    setDeletingId(supplier.id)
    try {
      await api(`/api/v1/suppliers/${supplier.id}`, { method: 'DELETE' })
      toast.success('Supplier removed.')
      setConfirmId(null)
      await mutate()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not remove the supplier.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Directory"
        title="Suppliers"
        description="Vendors you buy from. Suppliers are added automatically when you approve a bill, and can be maintained here."
        actions={
          <Button type="button" onClick={openCreate} className="h-9 px-3.5 text-[13px]">
            <Plus className="size-4" aria-hidden="true" />
            Add supplier
          </Button>
        }
      />

      <div className="relative max-w-sm">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search suppliers or tax numbers"
          aria-label="Search suppliers"
          className="h-9 bg-card pr-3 pl-9 text-[13px]"
        />
      </div>

      {isLoading && !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={debounced ? 'No suppliers match that search' : 'No suppliers yet'}
          description={
            debounced
              ? 'Try a shorter search term or clear the search to see the whole directory.'
              : 'Approve a bill and its supplier is filed here automatically — or add one by hand.'
          }
          action={
            !debounced ? (
              <Button type="button" onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                Add supplier
              </Button>
            ) : undefined
          }
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="hidden w-full text-left text-[13px] md:table">
            <caption className="sr-only">Suppliers directory</caption>
            <thead>
              <tr className="border-b border-border bg-background/40 text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                <th className="py-3 pr-4 pl-5 font-medium">Supplier</th>
                <th className="py-3 pr-4 font-medium">Tax / PAN</th>
                <th className="py-3 pr-4 font-medium">Phone</th>
                <th className="py-3 pr-4 text-right font-medium">Bills</th>
                <th className="w-28 py-3 pr-5 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {suppliers.map((supplier) => (
                <tr key={supplier.id} className="align-middle hover:bg-muted/40">
                  <td className="py-3.5 pr-4 pl-5">
                    <p className="font-medium">{supplier.name}</p>
                    <p className="mt-0.5 line-clamp-1 max-w-xs text-[12px] text-muted-foreground">
                      {supplier.address ?? 'No address on file'}
                    </p>
                  </td>
                  <td className="py-3.5 pr-4 tabular-nums text-muted-foreground">{supplier.tax_number ?? '—'}</td>
                  <td className="py-3.5 pr-4 text-muted-foreground">{supplier.phone ?? '—'}</td>
                  <td className="py-3.5 pr-4 text-right tabular-nums">{supplier.invoice_count ?? 0}</td>
                  <td className="py-3.5 pr-5">
                    <div className="flex items-center justify-end gap-1">
                      {confirmId === supplier.id ? (
                        <>
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={deletingId === supplier.id}
                            onClick={() => remove(supplier)}
                          >
                            {deletingId === supplier.id ? <Loader2 className="size-3 animate-spin" /> : 'Delete'}
                          </Button>
                          <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmId(null)}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(supplier)}
                            aria-label={`Edit ${supplier.name}`}
                            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(supplier.id)}
                            aria-label={`Delete ${supplier.name}`}
                            title={
                              (supplier.invoice_count ?? 0) > 0
                                ? 'Linked to bills — reassign them before deleting.'
                                : 'Delete supplier'
                            }
                            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="divide-y divide-border md:hidden">
            {suppliers.map((supplier) => (
              <li key={supplier.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-medium">{supplier.name}</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      Tax {supplier.tax_number ?? '—'} · {supplier.invoice_count ?? 0} bill(s)
                    </p>
                    {supplier.phone ? <p className="mt-0.5 text-[12px] text-muted-foreground">{supplier.phone}</p> : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(supplier)}
                      aria-label={`Edit ${supplier.name}`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(supplier.id)}
                      aria-label={`Delete ${supplier.name}`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {confirmId === supplier.id ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                    <span className="text-[12px]">Delete this supplier?</span>
                    <span className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        disabled={deletingId === supplier.id}
                        onClick={() => remove(supplier)}
                      >
                        Delete
                      </Button>
                      <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmId(null)}>
                        Cancel
                      </Button>
                    </span>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="border-t border-border px-4 py-2.5 text-[11.5px] text-muted-foreground sm:px-5">
            {suppliers.length} supplier{suppliers.length === 1 ? '' : 's'} on file · bills count per supplier is all-time
          </div>
        </section>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit supplier' : 'Add supplier'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="supplier-name">Supplier name</Label>
              <Input
                id="supplier-name"
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="ABC Suppliers Pvt. Ltd."
                className="h-9 bg-background"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="supplier-tax">Tax / PAN number</Label>
                <Input
                  id="supplier-tax"
                  value={form.tax_number}
                  onChange={(event) => setForm({ ...form, tax_number: event.target.value })}
                  placeholder="301234567"
                  className="h-9 bg-background"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier-phone">Phone</Label>
                <Input
                  id="supplier-phone"
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                  placeholder="01-4256789"
                  className="h-9 bg-background"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="supplier-address">Address</Label>
              <Textarea
                id="supplier-address"
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
                placeholder="New Road, Kathmandu"
                rows={2}
                className="bg-background text-[13px]"
              />
            </div>
            {error ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || form.name.trim().length < 2}>
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {editing ? 'Save changes' : 'Add supplier'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
