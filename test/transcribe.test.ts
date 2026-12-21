import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { transcribe, merge, loadTranscript } from '../src/transcribe.ts'

test('overlap removes a repeated timestamp, keeps intentional repetition', () => {
  const line = { text: 'Wait, wait', startMs: 119000, endMs: 120200 }
  const result = merge([
    [line],
    [
      { ...line, startMs: 119900, endMs: 120700 },
      { ...line, startMs: 121000, endMs: 122000 },
    ],
  ])
  assert.deepEqual(
    result.map((s) => s.startMs),
    [119000, 121000],
  )
})

test('cancel, resume only unfinished windows, then reuse transcript independent of inference', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'voice.mov')
  execFileSync(ffmpeg.path, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=64x64:rate=1:duration=125',
    '-f',
    'lavfi',
    '-i',
    'sine=d=125:r=16000',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-c:a',
    'pcm_s16le',
    file,
  ])
  const opts = { file, stream: 1, model: 'base.en' as const, directory: dir }
  const controller = new AbortController()
  const ok = new AbortController().signal
  const quiet = () => {}
  let calls = 0
  const fake = async () => {
    calls++
    return [{ text: ' I, I...', startMs: 4000, endMs: 5200 }]
  }
  await assert.rejects(
    transcribe(
      opts,
      controller.signal,
      (event) => {
        if ('stage' in event && event.stage === 'Saved checkpoint') controller.abort()
      },
      fake,
    ),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
  const result = await transcribe(opts, ok, quiet, fake)
  assert.equal(calls, 2)
  assert.deepEqual(loadTranscript(join(result.out, 'transcript.json')).segments, [
    { id: 's1', text: ' I, I...', startMs: 4000, endMs: 5200 },
    { id: 's2', text: ' I, I...', startMs: 121000, endMs: 122200 },
  ])
  assert.ok((await transcribe(opts, ok, quiet)).cached)
  assert.equal(calls, 2)
  assert.ok(!readdirSync(result.out).some((f) => f.endsWith('.part') || f.endsWith('.wav')))
  for (const change of [
    { model: 'tiny.en' as const },
    { stream: 2 },
    { sample: true, startMs: 2000 },
  ]) {
    const next = await transcribe({ ...opts, ...change }, ok, quiet, fake)
    assert.notEqual(result.out, next.out)
    assert.equal(next.cached, false)
  }
  await assert.rejects(transcribe({ ...opts, stream: 0 }, ok, quiet, fake), /timed audio/)
})
