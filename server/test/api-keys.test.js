import assert from 'node:assert/strict'
import test from 'node:test'
import { generateApiKey, hashApiKey, verifyApiKey } from '../utils/api-keys.js'

test('generated keys are prefixed, unique and verify against their hash', () => {
  const key = generateApiKey()
  assert.match(key, /^imgp_[A-Za-z0-9_-]{43}$/)
  assert.notEqual(key, generateApiKey())
  assert.equal(verifyApiKey(key, hashApiKey(key)), true)
})

test('wrong, missing or unset keys are rejected', () => {
  const hash = hashApiKey(generateApiKey())
  assert.equal(verifyApiKey(generateApiKey(), hash), false)
  assert.equal(verifyApiKey('', hash), false)
  assert.equal(verifyApiKey(undefined, hash), false)
  assert.equal(verifyApiKey('imgp_x', null), false)
})
