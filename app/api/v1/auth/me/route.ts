import { getAuth } from '@/lib/auth'
import { handleError, json } from '@/lib/http'

export const runtime = 'nodejs'

export async function GET() {
  try {
    const auth = await getAuth()
    if (!auth) return json({ user: null, company: null, role: null })
    return json({
      user: auth.user,
      company: auth.company,
      role: auth.role,
      can_manage: auth.role === 'OWNER' || auth.role === 'ADMIN',
    })
  } catch (error) {
    return handleError(error)
  }
}
