import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { verifyDownload } from '../src/media.ts'

test('media tools require the exact locked archive before extraction', () => {
  const archive = Buffer.from('archive')
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64')
  verifyDownload(archive, integrity)
  assert.throws(() => verifyDownload(Buffer.from('other'), integrity), /integrity/)
  assert.throws(() => verifyDownload(archive, ''), /integrity/)
})
