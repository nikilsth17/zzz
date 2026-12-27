import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyGeminiError } from '../lib/vision'

test('a model error is not reported as a rate limit', () => {
  const failure = classifyGeminiError(new Error('models/x is not found or not supported for generateContent'))
  assert.equal(failure.code, 'MODEL')
  assert.match(failure.message, /not found/)
})
