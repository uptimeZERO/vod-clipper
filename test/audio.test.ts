import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { pcm, recording } from '../src/audio.ts'

test('select labelled track by stream index and keep silence, including after a seek', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'audio-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'multi.mov')
  execFileSync(ffmpeg.path, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=160x90:rate=30:duration=6',
    '-f',
    'lavfi',
    '-i',
    'sine=d=6:r=48000',
    '-itsoffset',
    '0.5',
    '-f',
    'lavfi',
    '-i',
    'sine=d=5.5:r=48000',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-c:a',
    'pcm_s16le',
    '-metadata:s:a:1',
    'handler_name=Commentary',
    file,
  ])
  const rec = recording(file)
  assert.equal(rec.tracks[1].label, 'Commentary')
  assert.equal(rec.tracks[1].offsetMs, 500)
  const b = await pcm(rec, 2, 0, 6000)
  assert.equal(b.length, 192000)
  assert.ok(b.subarray(0, 15960).every((x) => x === 0))
  assert.ok(b.subarray(16010, 16100).some((x) => x !== 0))
  assert.ok((await pcm(rec, 1, 0, 500)).some((x) => x !== 0))
  const tail = await pcm(rec, 2, 4000, 6000)
  assert.deepEqual(tail.subarray(100, 300), b.subarray(128100, 128300))
  await assert.rejects(pcm(rec, 0, 0, 500))
})
