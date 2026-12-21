import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { cacheKey, atomic } from './transcribe.ts'
import { catalog, preferences, selected, type Preferences } from './preferences.ts'
import { resolveMoments, windows, type Evidence, type Line } from './moments.ts'
import { adapter, outputLimit, request, type Call, type Reply } from './providers.ts'

export function readSpeech(path: string) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  const duration = data.source?.durationMs ?? data.durationMs ?? data.settings?.endMs
  const ids = new Set<string>()
  let last = -1
  if (
    !Array.isArray(data.segments) ||
    data.complete === false ||
    !Number.isSafeInteger(duration) ||
    duration <= 0
  )
    throw Error('Choose a completed transcript.json with a source duration.')
  const lines: Line[] = data.segments.map((s: Line) => {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !/^[-a-zA-Z0-9_.]+$/.test(s.id) ||
      ids.has(s.id) ||
      typeof s.text !== 'string' ||
      !Number.isSafeInteger(s.startMs) ||
      !Number.isSafeInteger(s.endMs) ||
      s.startMs < last ||
      s.startMs < 0 ||
      s.startMs >= s.endMs ||
      s.endMs > duration
    )
      throw Error('Invalid or duplicate transcript segment')
    last = s.startMs
    ids.add(s.id)
    return { id: s.id, startMs: s.startMs, endMs: s.endMs, text: s.text }
  })
  return { lines, duration }
}

export function plan(file: string, directory: string, prefs: Preferences) {
  const p = preferences(prefs),
    provider = p.provider,
    model = p.models[provider],
    brief = selected(p)
  if (!brief.text.trim()) throw Error('Enter an instruction.')
  const [inRate, outRate, context] = (catalog[provider] as Record<string, readonly number[]>)[model]
  const { lines, duration } = readSpeech(file)
  if (!lines.length) throw Error('The transcript contains no segments.')
  const out = resolve(directory, 'analysis-' + cacheKey({ lines, duration }).slice(0, 20))
  const price = (input: number, output: number) => {
    const large = model === 'gpt-5.4' && input > 272000
    return (input * inRate * (large ? 2 : 1) + output * outRate * (large ? 1.5 : 1)) / 1e6
  }
  function prepare(
    group: Line[],
  ): { group: Line[]; file: string; id: string; bytes: number; cached: boolean }[] {
    const payload = request(provider, model, brief.text, group)
    const bytes = Buffer.byteLength(JSON.stringify(payload)) + 2048
    if (bytes + outputLimit > context) {
      if (!p.split || group.length < 2)
        throw Error(
          'Transcript may exceed the model context. Enable splitting or use a larger model.',
        )
      const middle = Math.ceil(group.length / 2)
      return [...prepare(group.slice(0, middle)), ...prepare(group.slice(middle))]
    }
    const id = cacheKey({ provider, model, payload })
    const file = join(out, 'windows', id + '.json')
    return [{ group, file, id, bytes, cached: existsSync(file) }]
  }
  const tasks = windows(lines, p.split, p.minutes, p.overlap).flatMap(prepare)
  const pending = tasks.filter((t) => !t.cached)
  const input = pending.reduce((n, t) => n + Math.ceil(t.bytes / 3), 0)
  const estimate = pending.reduce((n, t) => n + price(Math.ceil(t.bytes / 3), 1024), 0)
  const reserve = pending.reduce((n, t) => n + price(t.bytes, outputLimit), 0)
  const approval = cacheKey({ out, p, ids: pending.map((t) => t.id), reserve })
  const preview = {
    provider,
    model,
    requests: pending.length,
    cached: tasks.length - pending.length,
    input,
    estimate,
    reserve,
    blocked: p.limit !== null && reserve > p.limit,
    approval,
  }
  return { out, tasks, price, preview, p, brief, duration }
}
export type Preview = ReturnType<typeof plan>['preview']

export async function analyse(
  file: string,
  directory: string,
  prefs: Preferences,
  approval: string | undefined,
  key: string | undefined,
  signal: AbortSignal,
  progress: (e: object) => void,
  custom?: Call,
) {
  const started = Date.now()
  const { out, tasks, price, preview, p, brief, duration } = plan(file, directory, prefs)
  if (preview.blocked) throw Error('The reserved cost exceeds your per-run limit.')
  if (preview.requests && p.provider !== 'fake') {
    if (!approval || approval !== preview.approval)
      throw Error('Review a fresh estimate and confirm this run.')
    if (!key && !custom)
      throw Error('Save a provider API key or set the environment variable first.')
  }
  const call = custom ?? adapter(p.provider, preview.model, brief.text, key)
  mkdirSync(join(out, 'windows'), { recursive: true })
  const evidence: Evidence[] = []
  const failures: { window: number; from: number; to: number; error: string; skipped: boolean }[] =
    []
  let spent = 0,
    input = 0,
    output = 0
  for (const [i, t] of tasks.entries()) {
    const first = t.group[0],
      last = t.group.at(-1)!
    progress({ stage: 'Analysing', index: i + 1, total: tasks.length, spent })
    const range = { window: i + 1, from: first.startMs, to: last.endMs }
    // A failed call may still be billed. Only read cached results until a new approval.
    if (!t.cached && failures.length) {
      failures.push({ ...range, skipped: true, error: 'Skipped after analysis stopped' })
      continue
    }
    try {
      let reply: Reply
      if (t.cached) reply = JSON.parse(readFileSync(t.file, 'utf8'))
      else {
        if (signal.aborted) throw Error('Cancelled')
        if (p.limit !== null && spent + price(t.bytes, outputLimit) > p.limit)
          throw Error('Budget exhausted')
        reply = await call(t.group, signal)
        input += reply.input
        output += reply.output
        spent += price(reply.input, reply.output)
        atomic(t.file, reply)
      }
      if (!Array.isArray(reply.proposals)) throw Error('Invalid cached result')
      evidence.push({ window: i + 1, lines: t.group, proposals: reply.proposals })
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      const error = signal.aborted
        ? 'Cancelled'
        : /^Provider returned HTTP \d{3}$/.test(msg)
          ? msg
          : 'Request failed or response invalid'
      failures.push({ ...range, error, skipped: false })
    }
  }
  const resolved = resolveMoments(evidence, duration, brief.padding ?? p.padding)
  const report = {
    ...resolved,
    completed: evidence.length,
    skipped: failures.filter((f) => f.skipped).length,
    out,
    failures,
    input,
    output,
    spent,
    provider: p.provider,
    model: preview.model,
    complete: !failures.length,
  }
  atomic(join(out, 'candidates.json'), report)
  atomic(
    join(out, 'ranges.json'),
    resolved.candidates.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
  )
  const run = {
    ...preview,
    startedAt: new Date(started).toISOString(),
    elapsedMs: Date.now() - started,
    instruction: brief.name,
    padding: brief.padding ?? p.padding,
    limit: p.limit,
    estimatedInput: preview.input,
    windows: tasks.map((t) => ({ id: t.id, cached: t.cached })),
    input,
    output,
    spent,
    failures,
    complete: report.complete,
  }
  mkdirSync(join(out, 'history'), { recursive: true })
  atomic(join(out, 'history', started + '-' + randomUUID() + '.json'), run)
  atomic(join(out, 'run.json'), run)
  return report
}
export type Report = Awaited<ReturnType<typeof analyse>>
