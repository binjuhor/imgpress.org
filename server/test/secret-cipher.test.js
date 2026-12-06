import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'
import { decryptSecret, encryptSecret } from '../utils/secret-cipher.js'

const key = crypto.randomBytes(32).toString('base64')

test('secret round-trips and uses a fresh IV each time', () => {
  const first = encryptSecret('r2-secret-value', key)
  assert.notEqual(first, encryptSecret('r2-secret-value', key))
  assert.equal(decryptSecret(first, key), 'r2-secret-value')
})

test('tampered ciphertext or wrong key fails authentication', () => {
  const [iv, tag, data] = encryptSecret('r2-secret-value', key).split(':')
  const flipped = Buffer.from(data, 'base64')
  flipped[0] ^= 0xff
  assert.throws(() => decryptSecret([iv, tag, flipped.toString('base64')].join(':'), key))
  assert.throws(() => decryptSecret([iv, tag, data].join(':'), crypto.randomBytes(32).toString('base64')))
})

test('invalid encryption key length is rejected', () => {
  assert.throws(() => encryptSecret('x', ''), /32 bytes/)
  assert.throws(() => encryptSecret('x', Buffer.alloc(16).toString('base64')), /32 bytes/)
})
