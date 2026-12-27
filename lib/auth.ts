import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cookies } from 'next/headers'
import { get, run, transaction } from './db'
import { newId } from './ids'
import type { AuthContext, Company, CompanyRole, User } from './types'

const COOKIE_NAME = 'ps_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

function getSecret(): Buffer {
  const secretPath = path.join(process.cwd(), '.data', 'session.secret')
  try {
    return fs.readFileSync(secretPath)
  } catch {
    fs.mkdirSync(path.dirname(secretPath), { recursive: true })
    const secret = crypto.randomBytes(48)
    fs.writeFileSync(secretPath, secret, { mode: 0o600 })
    return secret
  }
}

function sign(value: string): string {
  return crypto.createHmac('sha256', getSecret()).update(value).digest('base64url')
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16)
  const derived = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  return `scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltHex, hashHex] = parts
  try {
    const derived = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    })
    const expected = Buffer.from(hashHex, 'hex')
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export interface PublicUser {
  id: string
  name: string
  email: string
}

interface SessionRow {
  session_id: string
  expires_at: string
  user_id: string
  user_name: string
  user_email: string
  user_created_at: string
}

interface CompanyRow {
  id: string
  name: string
  tax_number: string | null
  address: string | null
  currency: string
  created_at: string
  role: CompanyRole
}

export async function createSession(userId: string): Promise<void> {
  const sid = crypto.randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  run(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
    newId(),
    userId,
    sha256(sid),
    expiresAt,
    new Date().toISOString(),
  )
  const store = await cookies()
  store.set(COOKIE_NAME, `${sid}.${sign(sid)}`, {
    httpOnly: true,
    // The preview renders inside a cross-origin frame, so the session cookie
    // has to be SameSite=None; mutation routes enforce a same-origin check.
    sameSite: 'none',
    secure: true,
    path: '/',
    expires: new Date(expiresAt),
  })
}

export async function destroySession(): Promise<void> {
  const store = await cookies()
  const raw = store.get(COOKIE_NAME)?.value
  if (raw) {
    const [sid] = raw.split('.')
    if (sid) run(`DELETE FROM sessions WHERE token_hash = ?`, sha256(sid))
  }
  store.set(COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: 0,
  })
}

export async function getAuth(): Promise<AuthContext | null> {
  const store = await cookies()
  const raw = store.get(COOKIE_NAME)?.value
  if (!raw) return null
  const [sid, signature] = raw.split('.')
  if (!sid || !signature) return null
  const expected = sign(sid)
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  const session = get<SessionRow>(
    `SELECT s.id AS session_id, s.expires_at, u.id AS user_id, u.name AS user_name,
            u.email AS user_email, u.created_at AS user_created_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    sha256(sid),
  )
  if (!session) return null
  if (new Date(session.expires_at).getTime() < Date.now()) {
    run(`DELETE FROM sessions WHERE id = ?`, session.session_id)
    return null
  }

  const company = get<CompanyRow>(
    `SELECT c.id, c.name, c.tax_number, c.address, c.currency, c.created_at, cu.role
     FROM company_users cu JOIN companies c ON c.id = cu.company_id
     WHERE cu.user_id = ? ORDER BY cu.created_at ASC LIMIT 1`,
    session.user_id,
  )
  if (!company) return null

  return {
    sessionId: session.session_id,
    user: {
      id: session.user_id,
      name: session.user_name,
      email: session.user_email,
      created_at: session.user_created_at,
    },
    company: {
      id: company.id,
      name: company.name,
      tax_number: company.tax_number,
      address: company.address,
      currency: company.currency,
      created_at: company.created_at,
    },
    role: company.role,
  }
}

export function canManageWorkspace(role: CompanyRole): boolean {
  return role === 'OWNER' || role === 'ADMIN'
}

export interface RegisterInput {
  name: string
  email: string
  password: string
  companyName: string
  currency?: string
}

export function registerAccount(input: RegisterInput): { user: PublicUser; company: Company } {
  const email = normalizeEmail(input.email)
  const now = new Date().toISOString()
  const currency = (input.currency ?? 'NPR').toUpperCase().slice(0, 3)

  return transaction(() => {
    const existing = get<{ id: string }>(`SELECT id FROM users WHERE email = ?`, email)
    if (existing) throw new AuthError('An account with this email already exists.', 409)

    const userId = newId()
    const companyId = newId()
    run(
      `INSERT INTO users (id, name, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      userId,
      input.name.trim(),
      email,
      hashPassword(input.password),
      now,
      now,
    )
    run(
      `INSERT INTO companies (id, name, tax_number, address, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      companyId,
      input.companyName.trim(),
      null,
      null,
      currency,
      now,
    )
    run(
      `INSERT INTO company_users (id, company_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`,
      newId(),
      companyId,
      userId,
      'OWNER',
      now,
    )
    return {
      user: { id: userId, name: input.name.trim(), email },
      company: {
        id: companyId,
        name: input.companyName.trim(),
        tax_number: null,
        address: null,
        currency,
        created_at: now,
      },
    }
  })
}

export function authenticate(emailInput: string, password: string): PublicUser | null {
  const email = normalizeEmail(emailInput)
  const row = get<{ id: string; name: string; email: string; password_hash: string }>(
    `SELECT id, name, email, password_hash FROM users WHERE email = ?`,
    email,
  )
  if (!row) {
    // Keep timing roughly constant for unknown accounts.
    hashPassword(password)
    return null
  }
  if (!verifyPassword(password, row.password_hash)) return null
  return { id: row.id, name: row.name, email: row.email }
}

export class AuthError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function getUserCompany(userId: string): { company: Company; role: CompanyRole } | null {
  const company = get<CompanyRow>(
    `SELECT c.id, c.name, c.tax_number, c.address, c.currency, c.created_at, cu.role
     FROM company_users cu JOIN companies c ON c.id = cu.company_id
     WHERE cu.user_id = ? ORDER BY cu.created_at ASC LIMIT 1`,
    userId,
  )
  if (!company) return null
  return {
    company: {
      id: company.id,
      name: company.name,
      tax_number: company.tax_number,
      address: company.address,
      currency: company.currency,
      created_at: company.created_at,
    },
    role: company.role,
  }
}

export type { User }
