import { registerAccount } from './auth'
import { run } from './db'
import { randomToken } from './ids'
import { ingestSampleBill } from './intake'
import { DEMO_SAMPLE_IDS } from './samples'

/**
 * Creates a real, isolated workspace (owner account + company + sample bills
 * processed through the genuine OCR pipeline) so the app can be tried without
 * signing up first.
 */
export function createDemoWorkspace(): {
  user: { id: string; name: string; email: string }
  company: { id: string; name: string; currency: string }
} {
  const suffix = randomToken(5).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)
  const { user, company } = registerAccount({
    name: 'Demo Reviewer',
    email: `demo-${suffix}@purchasescan.local`,
    password: randomToken(24),
    companyName: 'Himal Traders Pvt. Ltd.',
    currency: 'NPR',
  })
  run(
    `UPDATE companies SET tax_number = ?, address = ? WHERE id = ?`,
    '301234567',
    'Lazimpat, Kathmandu, Nepal',
    company.id,
  )

  for (const sampleId of DEMO_SAMPLE_IDS) {
    ingestSampleBill({ companyId: company.id, userId: user.id, currency: company.currency, sampleId })
  }

  return {
    user: { id: user.id, name: user.name, email: user.email },
    company: { id: company.id, name: company.name, currency: company.currency },
  }
}
