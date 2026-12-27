export class ClientError extends Error {
  status: number
  data: Record<string, unknown>
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.data = data
  }
}

async function parseError(res: Response): Promise<ClientError> {
  let message = `Request failed (${res.status})`
  let data: Record<string, unknown> = {}
  try {
    const body = await res.json()
    if (body && typeof body === 'object') {
      data = body as Record<string, unknown>
      if (typeof body.error === 'string') message = body.error
    }
  } catch {
    // Non-JSON error body; keep the default message.
  }
  return new ClientError(message, res.status, data)
}

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(url, { ...init, headers, credentials: 'same-origin' })
  if (!res.ok) throw await parseError(res)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

export async function apiForm<T>(url: string, form: FormData): Promise<T> {
  const res = await fetch(url, { method: 'POST', body: form, credentials: 'same-origin' })
  if (!res.ok) throw await parseError(res)
  return (await res.json()) as T
}

/** POSTs a JSON body and downloads the returned file, honouring Content-Disposition. */
export async function downloadFromPost(url: string, payload: unknown, fallbackName: string): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'same-origin',
  })
  if (!res.ok) throw await parseError(res)
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const match = disposition.match(/filename="?([^";]+)"?/i)
  const fileName = match?.[1] ?? fallbackName
  const blob = await res.blob()
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
}

export function swrFetcher<T>(url: string): Promise<T> {
  return api<T>(url)
}
