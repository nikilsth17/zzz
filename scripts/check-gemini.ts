// Usage: node --env-file=.env.local --import tsx scripts/check-gemini.ts <bill.jpg|png|pdf>
import { extractWithGemini } from '../lib/vision'

async function main() {
  const file = process.argv[2]
  if (!file) throw new Error('Pass the path of a bill image or PDF.')
  const ext = file.split('.').pop()?.toLowerCase()
  const mime = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg'
  console.log('Model:', process.env.GEMINI_MODEL || '(GEMINI_MODEL not set)')
  console.log('API key:', process.env.GEMINI_API_KEY ? 'set' : '(GEMINI_API_KEY not set)')
  console.log(JSON.stringify(await extractWithGemini(file, mime, ''), null, 2))
}

main()
