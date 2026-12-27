'use client'

import { Loader2, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react'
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
import { api, ClientError, swrFetcher } from '@/lib/client'
import { formatDate } from '@/lib/format'
import type { Product } from '@/lib/types'

interface ProductForm {
  name: string
  sku: string
  unit: string
}

const EMPTY_FORM: ProductForm = { name: '', sku: '', unit: '' }

export function ProductsClient() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  const query = debounced ? `?search=${encodeURIComponent(debounced)}` : ''
  const { data, isLoading, mutate } = useSWR<{ data: Product[] }>(`/api/v1/products${query}`, swrFetcher, {
    keepPreviousData: true,
  })
  const products = data?.data ?? []

  function openCreate() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setError(null)
    setDialogOpen(true)
  }

  function openEdit(product: Product) {
    setEditing(product)
    setForm({ name: product.name, sku: product.sku ?? '', unit: product.unit ?? '' })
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
        sku: form.sku.trim() || null,
        unit: form.unit.trim() || null,
      }
      if (editing) {
        await api(`/api/v1/products/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        toast.success('Product updated.')
      } else {
        await api('/api/v1/products', { method: 'POST', body: JSON.stringify(payload) })
        toast.success('Product added.')
      }
      setDialogOpen(false)
      await mutate()
    } catch (err) {
      setError(err instanceof ClientError ? err.message : 'Could not save the product.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(product: Product) {
    setDeletingId(product.id)
    try {
      await api(`/api/v1/products/${product.id}`, { method: 'DELETE' })
      toast.success('Product removed.')
      setConfirmId(null)
      await mutate()
    } catch (err) {
      toast.error(err instanceof ClientError ? err.message : 'Could not remove the product.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Directory"
        title="Products"
        description="Your canonical product names and units. Approving a bill adds its line items here so future bills map to the same catalogue."
        actions={
          <Button type="button" onClick={openCreate} className="h-9 px-3.5 text-[13px]">
            <Plus className="size-4" aria-hidden="true" />
            Add product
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
          placeholder="Search products or SKUs"
          aria-label="Search products"
          className="h-9 bg-card pr-3 pl-9 text-[13px]"
        />
      </div>

      {isLoading && !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title={debounced ? 'No products match that search' : 'No products yet'}
          description={
            debounced
              ? 'Try a shorter search term or clear the search to see the whole catalogue.'
              : 'Approve your first bill and its line items are filed here automatically — or add a product by hand.'
          }
          action={
            !debounced ? (
              <Button type="button" onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                Add product
              </Button>
            ) : undefined
          }
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="hidden w-full text-left text-[13px] md:table">
            <caption className="sr-only">Product catalogue</caption>
            <thead>
              <tr className="border-b border-border bg-background/40 text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                <th className="py-3 pr-4 pl-5 font-medium">Product</th>
                <th className="py-3 pr-4 font-medium">SKU</th>
                <th className="py-3 pr-4 font-medium">Unit</th>
                <th className="py-3 pr-4 font-medium">Added</th>
                <th className="w-28 py-3 pr-5 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.map((product) => (
                <tr key={product.id} className="align-middle hover:bg-muted/40">
                  <td className="py-3.5 pr-4 pl-5 font-medium">{product.name}</td>
                  <td className="py-3.5 pr-4 text-muted-foreground">{product.sku ?? '—'}</td>
                  <td className="py-3.5 pr-4 text-muted-foreground">{product.unit ?? '—'}</td>
                  <td className="py-3.5 pr-4 text-muted-foreground">{formatDate(product.created_at)}</td>
                  <td className="py-3.5 pr-5">
                    <div className="flex items-center justify-end gap-1">
                      {confirmId === product.id ? (
                        <>
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={deletingId === product.id}
                            onClick={() => remove(product)}
                          >
                            {deletingId === product.id ? <Loader2 className="size-3 animate-spin" /> : 'Delete'}
                          </Button>
                          <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmId(null)}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(product)}
                            aria-label={`Edit ${product.name}`}
                            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(product.id)}
                            aria-label={`Delete ${product.name}`}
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
            {products.map((product) => (
              <li key={product.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-medium">{product.name}</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      Unit {product.unit ?? '—'}
                      {product.sku ? ` · ${product.sku}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(product)}
                      aria-label={`Edit ${product.name}`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(product.id)}
                      aria-label={`Delete ${product.name}`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {confirmId === product.id ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                    <span className="text-[12px]">Delete this product?</span>
                    <span className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        disabled={deletingId === product.id}
                        onClick={() => remove(product)}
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
            {products.length} product{products.length === 1 ? '' : 's'} in the catalogue
          </div>
        </section>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit product' : 'Add product'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="product-name">Product name</Label>
              <Input
                id="product-name"
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Basmati Rice"
                className="h-9 bg-background"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="product-sku">SKU</Label>
                <Input
                  id="product-sku"
                  value={form.sku}
                  onChange={(event) => setForm({ ...form, sku: event.target.value })}
                  placeholder="Optional"
                  className="h-9 bg-background"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="product-unit">Default unit</Label>
                <Input
                  id="product-unit"
                  value={form.unit}
                  onChange={(event) => setForm({ ...form, unit: event.target.value })}
                  placeholder="kg, pcs, ltr…"
                  className="h-9 bg-background"
                />
              </div>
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
                {editing ? 'Save changes' : 'Add product'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
