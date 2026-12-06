import assert from 'node:assert/strict'
import test from 'node:test'
import { isPremiumSite } from '../middleware/auth.js'
import { buildObjectKey, isStorageEnabled } from '../services/r2-storage.js'
import { normalizePublicBaseUrl } from '../services/storage-settings.js'

test('object keys are content-addressed per site', () => {
  const key = buildObjectKey(7, Buffer.from('same bytes'), 'webp')
  assert.match(key, /^sites\/7\/[0-9a-f]{2}\/[0-9a-f]{64}\.webp$/)
  assert.equal(key, buildObjectKey(7, Buffer.from('same bytes'), 'webp'))
  assert.notEqual(key, buildObjectKey(8, Buffer.from('same bytes'), 'webp'))
  assert.notEqual(key, buildObjectKey(7, Buffer.from('other bytes'), 'webp'))
})

test('object key extension is sanitized', () => {
  assert.match(buildObjectKey(1, Buffer.from('x'), '../PNG'), /\.png$/)
  assert.match(buildObjectKey(1, Buffer.from('x'), ''), /\.bin$/)
})

test('only premium sites with a valid key qualify for CDN storage', () => {
  assert.equal(isPremiumSite({ isPremium: true, keyValid: true }), true)
  assert.equal(isPremiumSite({ isPremium: true, keyValid: false }), false)
  assert.equal(isPremiumSite({ isPremium: false, keyValid: true }), false)
  assert.equal(isPremiumSite(undefined), false)
})

test('public base URL must be https and loses trailing slashes', () => {
  assert.equal(normalizePublicBaseUrl('https://cdn.imgpress.org/'), 'https://cdn.imgpress.org')
  assert.equal(normalizePublicBaseUrl(' https://cdn.imgpress.org/assets// '), 'https://cdn.imgpress.org/assets')
  assert.throws(() => normalizePublicBaseUrl('http://cdn.imgpress.org'), /https/)
  assert.throws(() => normalizePublicBaseUrl('not a url'))
})

test('storage is disabled without database or R2 environment settings', async () => {
  assert.equal(await isStorageEnabled(), false)
})
