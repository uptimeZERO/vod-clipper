import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { defaults, preferences, saveTemplate, selected } from '../src/preferences.ts'
import { resolveMoments, windows } from '../src/moments.ts'
import { plan, analyse } from '../src/analysis.ts'
import { adapter, checkModel } from '../src/providers.ts'
import { exportTimeline } from '../src/export.ts'
import { execFileSync } from 'node:child_process'
import ffmpeg from '@ffmpeg-installer/ffmpeg'

test('model access check is metadata-only and never puts keys in URLs or errors', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.body, undefined)
    assert.ok(!url.includes('test-secret'))
    return new Response('test-secret', { status: 403 })
  })
  await assert.rejects(
    checkModel('openai', 'gpt-5.4-mini', 'test-secret'),
    (e: Error) => e.message.includes('403') && !e.message.includes('test-secret'),
  )
  await assert.rejects(checkModel('gemini', 'unrecognised', 'test-secret'))
  assert.equal(mock.mock.calls.length, 1)
})

const lines = [0, 8, 55, 60, 120].map((s, i) => ({
  id: 's' + i,
  startMs: s * 1000,
  endMs: s * 1000 + 2000,
  text: 'quote ' + i,
}))
const row = {
  title: 'Reaction',
  category: 'delayed_reaction',
  score: 85,
  reason: 'Reason',
  startId: 's3',
  anchorId: 's3',
  endId: 's4',
  needsVisualReview: true,
}
const pad = defaults().padding
function fixture(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'vod-analysis-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'transcript.json')
  writeFileSync(
    file,
    JSON.stringify({ segments: lines, durationMs: 125000, source: { path: 'private-name' } }),
  )
  return { file, dir }
}
test('custom templates preserve builtins, save vs save as new and strip keys', () => {
  const p = defaults()
  const original = selected(p)
  const draft = { ...original, name: 'Custom A', text: 'Short stories', padding: pad }
  assert.throws(() => saveTemplate(p, draft))
  const a = saveTemplate(p, draft, 'one')
  const b = saveTemplate(a, { ...selected(a), text: 'Updated' })
  const c = saveTemplate(b, { ...selected(b), name: 'Custom B' }, 'two')
  assert.equal(c.custom.length, 2)
  assert.equal(c.custom[0].text, 'Updated')
  assert.equal(selected(p).name, 'Funny moments')
  assert.throws(() => saveTemplate(c, draft, 'three'))
  assert.ok(
    !JSON.stringify(preferences(Object.assign(p, { key: 'never-save' }))).includes('never-save'),
  )
})
test('validates responses, merges duplicates before padding and keeps distinct anchors', () => {
  const invalid = [
    null,
    { ...row, score: 110 },
    { ...row, anchorId: 'unknown' },
    { ...row, anchorId: 's2' },
    { ...row, startId: 's4', endId: 's3' },
  ]
  const result = resolveMoments(
    [
      {
        window: 1,
        lines,
        proposals: [
          ...invalid,
          row,
          { ...row, startId: 's1', score: 42 },
          { ...row, anchorId: 's4', score: 0 },
        ],
      },
    ],
    125000,
    pad,
  )
  assert.equal(result.rejected.length, 5)
  assert.equal(result.candidates.length, 2)
  assert.equal(result.candidates[0].quote, 'quote 3')
  assert.equal(result.candidates[0].startMs, 8000)
  assert.equal(result.candidates[0].endMs, 125000)
  assert.equal(result.candidates[0].score, 85)
})
test('delayed reaction acceptance example and standard padding', () => {
  const cut = (start: number, category = 'delayed_reaction') =>
    resolveMoments(
      [
        {
          window: 1,
          lines: [{ ...lines[3], startMs: start, endMs: start + 7000 }],
          proposals: [{ ...row, endId: 's3', category }],
        },
      ],
      5000000,
      pad,
    ).candidates[0]
  assert.equal(cut(3725000).startMs, 3705000)
  assert.equal(cut(3725000).endMs, 3737000)
  assert.equal(cut(8000).startMs, 0)
  assert.equal(cut(8000, 'story').startMs, 3000)
})
test('overlap, explicit confirmation, spending limit, resume and free re-padding', async (t) => {
  const { file, dir } = fixture(t)
  assert.deepEqual(
    windows(lines, true, 1, 10).map((g) => g[0].id),
    ['s0', 's2', 's4'],
  )
  const p = { ...defaults(), minutes: 1, overlap: 10 }
  let calls = 0
  const run = (approval?: string) =>
    analyse(
      file,
      dir,
      p,
      approval,
      undefined,
      new AbortController().signal,
      () => {},
      async () => {
        calls++
        if (calls === 2) throw Error('secret provider detail')
        return { proposals: [], input: 10, output: 3 }
      },
    )
  const first = plan(file, dir, p).preview
  assert.equal(first.requests, 3)
  await assert.rejects(run(), /confirm/)
  p.limit = 0.00001
  await assert.rejects(run(first.approval), /limit/)
  assert.equal(calls, 0)
  p.limit = null
  const one = await run(first.approval)
  assert.ok(!one.complete)
  assert.ok(!JSON.stringify(one).includes('secret provider detail'))
  const next = plan(file, dir, p).preview
  assert.equal(next.requests, 2)
  await assert.rejects(run(first.approval), /confirm/)
  assert.ok((await run(next.approval)).complete)
  assert.equal(calls, 4)
  p.padding.before = 7
  await run()
  assert.equal(calls, 4)
  p.selected = 'stories'
  assert.equal(plan(file, dir, p).preview.requests, 3)
  p.split = false
  assert.equal(plan(file, dir, p).preview.requests, 1)
})
test('HTTP 503 stops sequential requests and distinguishes failed and skipped windows', async (t) => {
  const { file, dir } = fixture(t)
  const p = { ...defaults(), minutes: 1, overlap: 10 }
  let active = 0,
    peak = 0,
    calls = 0
  const report = await analyse(
    file,
    dir,
    p,
    plan(file, dir, p).preview.approval,
    undefined,
    new AbortController().signal,
    () => {},
    async () => {
      const call = ++calls
      peak = Math.max(peak, ++active)
      await new Promise<void>((resolve) => setImmediate(resolve))
      active--
      if (call === 2) throw Error('Provider returned HTTP 503')
      return { proposals: [], input: 10, output: 3 }
    },
  )
  assert.equal(peak, 1)
  assert.equal(calls, 2)
  assert.equal(report.completed, 1)
  assert.equal(report.skipped, 1)
  assert.equal(report.failures[0].error, 'Provider returned HTTP 503')
  assert.deepEqual(
    report.failures.map((f) => [f.window, f.skipped]),
    [
      [2, false],
      [3, true],
    ],
  )
  assert.equal(plan(file, dir, p).preview.requests, 2)
})
test('full transcript never silently truncates or splits when too large', (t) => {
  const { dir, file } = fixture(t)
  writeFileSync(
    file,
    JSON.stringify({ durationMs: 2000, segments: [{ ...lines[0], text: 'x'.repeat(1100000) }] }),
  )
  assert.throws(() => plan(file, dir, { ...defaults(), split: false }), /context/)
})
test('both structured providers send only dialogue fields and instructions, keys in headers', async (t) => {
  const { file, dir } = fixture(t)
  for (const provider of ['openai', 'gemini'] as const) {
    const p = { ...defaults(), provider, split: false }
    const { tasks } = plan(file, dir, p)
    const mock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      assert.ok(!url.includes('secret-token'))
      assert.ok(JSON.stringify(options.headers).includes('secret-token'))
      const payload = String(options.body)
      assert.ok(!payload.includes('private-name') && !payload.includes('secret-token'))
      for (const s of lines) assert.ok(payload.includes(s.text))
      const text = JSON.stringify({ moments: [row] })
      return Response.json(
        provider === 'openai'
          ? {
              choices: [{ finish_reason: 'stop', message: { content: text } }],
              usage: { prompt_tokens: 10, completion_tokens: 3 },
            }
          : {
              candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
              usageMetadata: { promptTokenCount: 10, totalTokenCount: 13 },
            },
      )
    })
    assert.deepEqual(
      await adapter(
        provider,
        p.models[provider],
        'test',
        'secret-token',
      )(tasks[0].group, new AbortController().signal),
      { proposals: [row], input: 10, output: 3 },
    )
    mock.mock.restore()
  }
})
test('offline transcript through fake provider to original-file XML', async (t) => {
  const { file, dir } = fixture(t)
  const media = join(dir, 'original.mov')
  execFileSync(ffmpeg.path, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=64x64:rate=1:duration=125',
    '-c:v',
    'libx264',
    media,
  ])
  const result = await analyse(
    file,
    dir,
    { ...defaults(), provider: 'fake' },
    undefined,
    undefined,
    new AbortController().signal,
    () => {},
  )
  const ranges = JSON.parse(readFileSync(join(result.out, 'ranges.json'), 'utf8'))
  exportTimeline(media, ranges, join(dir, 'timeline'))
  assert.match(readFileSync(join(dir, 'timeline', 'selects.xml'), 'utf8'), /original.mov/)
  assert.ok(existsSync(join(result.out, 'candidates.json')))
})
