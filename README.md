# PurchaseScan

PurchaseScan turns photographed or scanned purchase bills into structured, validated purchase data. Upload a JPG, PNG or PDF invoice, and the app extracts the text with OCR (or the PDF's embedded text layer), parses supplier, invoice header, line items and totals, validates the arithmetic, flags problems for review, and lets you approve the bill and export it as Excel, PDF, CSV or JSON — or pull approved purchases from your ERP through a workspace API key.

The extraction pipeline is hybrid: deterministic OCR/parsing remains the default for clear printed and digital documents, while Google Gemini Vision assists handwriting and complex layouts when configured.

## Features

- **Upload intake** — drag-and-drop or pick up to 10 bills per batch (JPG, PNG, PDF, 8 MB each). Files are validated by magic bytes, stored privately, and processed one at a time.
- **Hybrid OCR + Gemini pipeline** — digital PDFs use their text layer; printed images use Tesseract; handwritten, mixed, scanned-PDF and unknown documents can use Gemini Vision; OCR and Vision evidence are reconciled field by field and conflicts are logged for review.
- **Deterministic parser and validator** — extracts supplier, tax/PAN number, invoice number and date, product rows (quantity, unit, unit price, discount, tax rate) and totals, then checks line math, tax, duplicated bills and missing fields.
- **Review workspace** — original bill preview with zoom/page controls next to editable fields and line items; blocking issues must be resolved before approval.
- **Dashboard and invoice list** — totals, pending review, failed jobs, monthly purchase value, search, status/supplier/date filters, pagination and bulk export.
- **Exports** — XLSX (summary, items, supplier sheets), PDF, CSV and JSON generated from the same standardized JSON contract, plus export history.
- **Suppliers, products and integration settings** — master data, export templates, hashed API keys, and an OpenAPI spec.
- **Multi-company isolation** — every query is scoped to the signed-in user's company; sessions are signed HTTP-only cookies.

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| UI | Tailwind CSS v4, shadcn/ui (Base UI), Lucide icons, Sonner toasts |
| API | Next.js route handlers under `/api/v1` |
| Database | SQLite through the built-in `node:sqlite` module (`DatabaseSync`) |
| Background processing | In-process FIFO queue with retry/backoff and durable job rows |
| OCR / documents | Tesseract.js, Sharp, pdfjs-dist, `@napi-rs/canvas` |
| Exports | ExcelJS (xlsx), PDFKit (pdf) |
| Validation | Zod |
| Client data fetching | SWR |

Compared with the original architecture document, this implementation runs as a single Next.js app: Express, Prisma/PostgreSQL, BullMQ and Redis are replaced by Next.js route handlers, SQLite and an in-process job queue. That keeps local setup to a single command, but it also means the app is designed for a single long-running Node.js server (see [Deployment notes](#deployment-notes)).

## Requirements

- **Node.js 24.x** (minimum 22.5 — the database layer uses the built-in `node:sqlite` module; Node 24 LTS is recommended)
- **pnpm 12.x** (the repo pins `pnpm@12.3.4`; enable it with `corepack enable` or install it globally with `npm install -g pnpm`)
- A writable project directory — the SQLite database, session secret, OCR cache and uploaded files are stored under `.data/` and `storage/` at runtime
- Linux or macOS for development (native packages `sharp` and `@napi-rs/canvas` ship prebuilt binaries for common platforms)
- No database server, Redis, or cloud account is required

The English Tesseract language data is bundled at `assets/tessdata/eng.traineddata.gz`, so OCR works offline. If that file is removed, Tesseract.js downloads the language data on first use instead.

## Getting started

```bash
# 1. Install dependencies
pnpm install

# 2. Start the development server
pnpm dev
```

Open <http://localhost:3000>.

On first start the app creates everything it needs automatically:

- `.data/purchasescan.db` — SQLite database; tables are created with `CREATE TABLE IF NOT EXISTS` on first access
- `.data/session.secret` — random HMAC key used to sign session cookies
- `.data/tess-cache/` — Tesseract language cache
- `storage/uploads/<company-id>/` — privately stored original bill files

Nothing needs to be seeded manually. On the sign-in screen you can either create an account, or choose **Try the demo workspace**, which creates an isolated account + company populated with the five sample bills from `assets/samples/` run through the real OCR pipeline.

### Environment variables

No environment variables are required for basic OCR. Gemini Vision is optional and server-only.

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | For Vision | Google Gemini API key. Never expose this variable to client code. |
| `GEMINI_MODEL` | For Vision | Exact image-capable model available to the API key, for example `gemini-2.5-flash`. |
| `PURCHASCAN_DB_PATH` | No | Override the SQLite database path. Defaults to `.data/purchasescan.db`. |

Create `.env.local` from `.env.example`:

```bash
cp .env.example .env.local
```

1. Open Google AI Studio and create an API key for the Gemini API.
2. Confirm in Google AI Studio that the key has access to at least one image-input/free-tier model in your region.
3. Set the exact model name in `GEMINI_MODEL`; the app will not silently switch models.
4. Restart `pnpm dev` after changing environment variables.

Gemini calls are made only for handwritten, mixed, scanned-PDF and unknown documents. Clear printed images and PDFs with usable text layers remain deterministic. Gemini keys are read only inside server modules and are never written to extraction logs.

### Gemini free-tier and privacy

- Free-tier quotas, model availability and regional limits are controlled by Google and may change. The app assumes no unlimited access.
- Quota and rate-limit responses are logged and preserved as OCR drafts for manual review; the app does not retry indefinitely.
- Network/model/invalid-JSON failures use bounded retries. No paid model fallback occurs.
- Uploaded invoices sent to Gemini leave the server to Google's API. Do not enable Vision for sensitive documents unless that privacy model is acceptable.
- Configure provider limits and rate controls before production use. The local queue remains serialized; `GEMINI_MODEL` is an explicit configuration, not a hidden fallback.

### Production build

```bash
pnpm build
pnpm start
```

The production server listens on port 3000 by default. Session cookies are issued with `Secure` and `SameSite=None`, so browsers require HTTPS outside localhost.

## Using the app

1. **Upload bills** — open *Upload bills*, drop in PDF/PNG/JPG files, or pick one of the bundled sample bills to watch the pipeline run.
2. **Wait for processing** — bills move through `UPLOADED → PROCESSING → EXTRACTED` or `NEEDS_REVIEW`, or `FAILED` if extraction cannot complete. Images take roughly 5–20 seconds each because OCR runs one job at a time.
3. **Review** — open a bill from *Invoices*. Fix any field or line item; blocking issues (missing invoice number or supplier, invalid date, arithmetic mismatches, duplicate invoice number for the same supplier) must be resolved before the bill can be approved.
4. **Approve** — approved bills become the source for exports and the integration API.
5. **Export** — use *Export center* (or the buttons on a bill) to download XLSX, PDF, CSV or JSON. Each export is logged.
6. **Integrate** — in *Integrations & API*, create an API key (`ps_live_…`, shown once, stored hashed), then call the integration endpoints with `Authorization: Bearer <key>` or `X-API-Key: <key>`.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the development server on port 3000 (use `pnpm dev --port 3001` if 3000 is busy) |
| `pnpm build` | Create a production build in `.next/` |
| `pnpm start` | Serve the production build |
| `pnpm exec tsc --noEmit` | Type-check the project |
| `pnpm test` | Run extraction normalization and financial helper tests |
| `node scripts/make-samples.mjs` | Regenerate the sample bills in `assets/samples/` with Sharp and PDFKit |

Note: `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, so run `pnpm exec tsc --noEmit` when you want a strict type check.

## Project structure

```text
app/
  page.tsx                    Sign-in / registration / demo gateway
  auth-gateway.tsx            Auth UI
  (app)/                      Authenticated screens
    dashboard/                Overview stats, monthly totals, recent bills
    invoices/                 List, filters and review workspace ([id])
    upload/                   Drag-and-drop intake and sample bills
    suppliers/  products/     Master data
    export/                   Export center
    integrations/             API keys, templates, OpenAPI link
  api/v1/                     REST API route handlers
    auth/                     register · login · logout · me · demo
    invoices/                 upload · sample · list/create · [id] · file · approve · reprocess
    exports/                  xlsx / pdf / csv / json export + history
    suppliers/  products/     CRUD
    api-keys/  export-templates/
    integrations/purchases/   API-key-protected purchase feed
    openapi.json/             OpenAPI 3.1 description
components/                   App shell, shadcn/ui primitives, brand + status components
lib/
  db.ts                       SQLite connection, schema, helpers
  auth.ts                     scrypt password hashing, signed sessions, accounts
  http.ts                     JSON helpers, auth guards, rate limiting, origin checks
  intake.ts                   Validated upload intake and sample ingestion
  ocr.ts                      Tesseract worker + PDF text/rendering
  vision.ts                   Gemini Vision, Zod validation and bounded retry
  parsing/                    Invoice parser and reconciliation
  pipeline/                   Processing steps and in-process job queue
  documents/                  Standard JSON, XLSX, PDF, CSV builders
  validation.ts  money.ts     Arithmetic checks and integer-minor money helpers
  storage.ts  samples.ts      Private file storage, bundled sample registry
assets/
  samples/                    Five demo purchase bills (PNG and PDF)
  tessdata/                   Tesseract English language data
scripts/make-samples.mjs      Sample bill generator
.data/                        Runtime SQLite DB, session secret, OCR cache (git-ignored)
storage/uploads/              Uploaded bill originals (git-ignored)
```

## API overview

All endpoints live under `/api/v1`. App endpoints authenticate with the `ps_session` cookie; integration endpoints (`/api/v1/integrations/purchases`, `/api/v1/integrations/purchases/:id`) authenticate with a workspace API key.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | Create an account and its company |
| POST | `/api/v1/auth/login` · `/logout` · `/me` | Session management |
| POST | `/api/v1/auth/demo` | Create a demo workspace with sample bills |
| POST | `/api/v1/invoices/upload` | Upload one or more bills (multipart, field `files`) |
| GET | `/api/v1/invoices/sample` · POST | List or queue a bundled sample bill |
| GET | `/api/v1/invoices` · `/:id` | List (filter/paginate) and fetch a bill |
| PATCH/DELETE | `/api/v1/invoices/:id` | Update fields/items or delete a bill |
| POST | `/api/v1/invoices/:id/approve` · `/reprocess` | Approve or re-run extraction |
| GET | `/api/v1/invoices/:id/file` | Stream the private original file |
| GET | `/api/v1/exports` | Export history |
| POST | `/api/v1/exports` | Build and stream an export (`format`: `xlsx`, `pdf`, `csv`, `json`; optional `invoice_ids`, filters, `template_id`) |
| GET/POST | `/api/v1/suppliers`, `/api/v1/products` | List and create master data |
| PATCH/DELETE | `/api/v1/suppliers/:id`, `/api/v1/products/:id` | Update or delete master data |
| GET/POST | `/api/v1/api-keys` | List and create API keys |
| DELETE | `/api/v1/api-keys/:id` | Revoke an API key |
| GET/POST | `/api/v1/export-templates` | List and create export templates |
| DELETE | `/api/v1/export-templates/:id` | Delete an export template |
| GET | `/api/v1/integrations/purchases` · `/:id` | Approved purchases as standardized JSON (API key) |
| GET | `/api/v1/openapi.json` | OpenAPI 3.1 specification |

The standardized JSON contract (`document_type`, `invoice`, `supplier`, `items`, `totals`) is the single source for every export format and the integration feed.

## Data, storage and resets

- Everything local lives in `.data/` and `storage/uploads/`; both are git-ignored.
- Uploaded bills are never served as public static files. They are readable only through the authenticated `/api/v1/invoices/:id/file` route, which checks company ownership.
- To reset the app to a clean state, stop the server and delete the runtime data:

  ```bash
  rm -rf .data storage/uploads
  ```

  Directories and an empty database are recreated on the next request.

## Processing limits and behavior

- Accepted files: JPG, JPEG, PNG and PDF up to 8 MB each; up to 10 files per upload request.
- PDFs are checked for a real text layer first; only pages without usable text are rendered and OCR'd, with a cap of 8 OCR pages per document.
- The in-process queue has a concurrency of 1 and retries failed jobs up to 3 times with exponential backoff. Unfinished jobs are resumed when the server restarts (`instrumentation.ts`).
- OCR runs in a shared Tesseract worker and is serialized, so large batches queue up rather than running in parallel.

## Deployment notes

The app uses a local SQLite file and the local filesystem for uploaded originals. It is therefore intended to run as a standard Node.js server with a persistent disk (a VM, container, or similar) where the project directory survives restarts. Serverless platforms with ephemeral or read-only filesystems will lose `.data/` and `storage/` between invocations; deploying there would require moving the database to a managed PostgreSQL instance and uploads to object storage first.

## Troubleshooting

- **`node:sqlite` warning or missing module** — you are on a Node.js version older than 22.5. Upgrade to Node 24 LTS.
- **Port 3000 already in use** — run `pnpm dev --port 3001`.
- **OCR seems slow** — the first bill warms the Tesseract worker and language data; images take a few seconds each and the queue processes one at a time. Digital PDFs are near-instant.
- **Gemini reports quota or rate limit** — OCR results remain available for review. Check Google AI Studio quota/limits, wait for reset, and reprocess after quota is available.
- **Gemini key not configured** — set both `GEMINI_API_KEY` and `GEMINI_MODEL` in `.env.local`, then restart the server. The app preserves OCR results and never silently changes models.
- **Gemini JSON validation fails** — the worker retries invalid JSON once, then requires manual review. Inspect the extraction activity diagnostics and OCR text.
- **Sample bill fails to process** — confirm `assets/samples/` and `assets/tessdata/eng.traineddata.gz` are present.
- **Native module errors after switching platforms** — reinstall dependencies with `rm -rf node_modules .next && pnpm install`.
- **Test handwritten invoices** — upload yellow estimate pads, white handwritten receipts, and pink mixed printed/handwritten invoices with Gemini configured. Verify supplier versus buyer, BS dates, quantities, rates, totals and conflicts against the original image in `/invoices/[id]`.
- **Can't sign in after a fresh clone in a browser that already has cookies** — delete the old `ps_session` cookie or clear site data for localhost; sessions are stored in `.data/purchasescan.db`.
- **Locked database** — only one server process should use a given `.data/purchasescan.db`. Stop other `pnpm dev` / `pnpm start` processes first.

## Security notes

- Passwords are hashed with scrypt (per-user salt, constant-time comparison); sessions use signed, HTTP-only cookies.
- API keys are stored only as SHA-256 hashes and shown once at creation.
- All data access is scoped to the authenticated user's company; integration routes verify the API key's company on every request.
- Mutation routes reject cross-origin requests, uploads are type-checked by magic bytes and size-limited, and authentication/upload endpoints are rate-limited in memory.
- Response hardening headers (`X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `Permissions-Policy`) are set in `next.config.mjs`.
