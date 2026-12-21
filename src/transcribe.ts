import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pcm, recording } from './audio.ts'
import { digest, ensureModel, models, root, type Model } from './models.ts'

export type SpeechOptions = {
  file: string
  directory: string
  stream: number
  model: Model
  cpu?: boolean
  sample?: boolean
  startMs?: number
}
export type Segment = { startMs: number; endMs: number; text: string }
type Decoder = (data: Buffer) => Promise<Segment[]>
const windowMs = 120000
const overlap = 3000

export function atomic(file: string, value: unknown) {
  const temp = file + '.' + randomUUID() + '.part'
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx' })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

function validate(input: unknown): Segment[] {
  if (
    !Array.isArray(input) ||
    !input.every(
      (s) =>
        Number.isSafeInteger(s?.startMs) &&
        s.startMs >= 0 &&
        Number.isSafeInteger(s.endMs) &&
        s.endMs >= s.startMs &&
        typeof s.text === 'string',
    )
  )
    throw Error('Invalid speech segment data')
  return input
}
export function loadTranscript(file: string) {
  const data = JSON.parse(readFileSync(file, 'utf8'))
  const segments = validate(data.segments)
  if (!data.complete || !segments.every((s, i) => data.segments[i].id === 's' + (i + 1)))
    throw Error('Expected a completed VOD Clipper transcript')
  return data
}

export function cacheKey(settings: object) {
  return createHash('sha256').update(JSON.stringify(settings)).digest('hex')
}

// Each window owns segments whose midpoint lies inside its non-overlapping core.
// Reconcile shifted copies at the seam without removing repeated lines elsewhere.
export function merge(parts: Segment[][]) {
  const result: Segment[] = []
  for (const part of parts) {
    const seam = result.length
    for (const s of part) {
      const duplicate = result
        .slice(Math.max(0, seam - 3), seam)
        .some(
          (prev) =>
            prev.text.trim() === s.text.trim() &&
            Math.min(prev.endMs, s.endMs) > Math.max(prev.startMs, s.startMs),
        )
      if (!duplicate) result.push(s)
    }
  }
  return result.sort((a, b) => a.startMs - b.startMs).map((s, i) => ({ ...s, id: 's' + (i + 1) }))
}

function infer(
  binary: string,
  model: string,
  data: Buffer,
  signal: AbortSignal,
): Promise<Segment[]> {
  return new Promise((accept, reject) => {
    const child = execFile(
      binary,
      [model],
      {
        windowsHide: true,
        signal,
        env: { ...process.env, PATH: join(root, '.local', 'cuda', 'bin') + ';' + process.env.PATH },
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err)
          return reject(new Error('Whisper failed (' + err.code + '). ' + stderr.slice(-450)))
        try {
          if (binary.includes('target\\cuda\\') && !/CUDA\d+|using CUDA/i.test(stderr))
            throw Error('CUDA device was not detected')
          accept(validate(JSON.parse(stdout)))
        } catch (e) {
          reject(e)
        }
      },
    )
    child.stdin?.on('error', () => {
      /* exit handler reports worker errors */
    })
    child.stdin?.end(data)
  })
}

export async function transcribe(
  options: SpeechOptions,
  signal: AbortSignal,
  report: (event: object) => void,
  decoder?: Decoder,
) {
  const { file, directory, stream, model, sample = false, startMs = 0 } = options
  const source = recording(file)
  if (!source.tracks.some((t) => t.index === stream && t.offsetMs !== null))
    throw Error('Select a timed audio stream.')
  if (!Object.hasOwn(models, model)) throw Error('Invalid model')
  if (
    !Number.isSafeInteger(source.durationMs) ||
    !Number.isSafeInteger(startMs) ||
    startMs < 0 ||
    startMs >= source.durationMs ||
    (!sample && startMs)
  )
    throw Error('Invalid recording or sample duration')
  const endMs = sample ? Math.min(source.durationMs, startMs + 60000) : source.durationMs
  const totalMs = endMs - startMs
  let completedMs = 0
  const began = Date.now()
  const warnings: string[] = []
  let device = options.cpu ? 'cpu' : 'cuda'
  function status(stage: string) {
    report({
      stage,
      device,
      elapsedMs: Date.now() - began,
      totalMs,
      completedMs,
      warnings: [...warnings],
    })
  }
  status('Fingerprinting recording')
  const original = statSync(file)
  const settings = {
    version: 1,
    source: await digest(file, signal),
    stream,
    model,
    modelHash: models[model],
    language: 'en',
    windowMs,
    overlap,
    startMs,
    endMs,
    sample,
    cpu: !!options.cpu,
  }
  const key = cacheKey(settings)
  const out = resolve(directory, (sample ? 'benchmark-' : 'transcript-') + key.slice(0, 20))
  const target = join(out, 'transcript.json')
  if (existsSync(target)) {
    const data = loadTranscript(target)
    if (data.key !== key) throw Error('Transcript cache mismatch')
    return {
      out,
      count: data.segments.length,
      cached: true,
      device: data.device,
      warnings: data.warnings,
      elapsedMs: Date.now() - began,
      totalMs,
    }
  }
  mkdirSync(out, { recursive: true })
  const binary = (kind: string) =>
    join(root, 'worker', 'target', kind, 'release', 'vod-whisper.exe')
  const parts: Segment[][] = []
  let modelFile = ''
  for (let from = startMs; from < endMs; from += windowMs) {
    signal.throwIfAborted()
    const to = Math.min(endMs, from + windowMs)
    const checkpoint = join(out, 'part-' + from + '.json')
    if (existsSync(checkpoint)) {
      const saved = JSON.parse(readFileSync(checkpoint, 'utf8'))
      if (saved.key !== key || saved.to !== to) throw Error('Checkpoint mismatch')
      parts.push(validate(saved.segments))
      for (const warning of saved.warnings) if (!warnings.includes(warning)) warnings.push(warning)
      if (saved.device === 'cpu') device = 'cpu'
    } else {
      if (!decoder && !modelFile) {
        if (!existsSync(binary(device)) && device === 'cuda') {
          warnings.push('CUDA worker unavailable. Using CPU.')
          device = 'cpu'
        }
        if (!existsSync(binary(device)))
          throw Error('Double-click Setup transcription.cmd in the project folder first.')
        status('Checking or downloading ' + model)
        modelFile = await ensureModel(model, signal)
      }
      const left = Math.max(startMs, from - overlap),
        right = Math.min(endMs, to + overlap)
      status('Extracting audio')
      const audio = await pcm(source, stream, left, right, signal)
      status('Transcribing')
      let local: Segment[]
      try {
        local = decoder
          ? await decoder(audio)
          : await infer(binary(device), modelFile, audio, signal)
      } catch (e) {
        if (decoder || signal.aborted || device === 'cpu' || !existsSync(binary('cpu'))) throw e
        device = 'cpu'
        warnings.push('CUDA inference failed. Retrying on CPU.')
        status('Transcribing')
        local = await infer(binary(device), modelFile, audio, signal)
      }
      signal.throwIfAborted()
      const segments = validate(local)
        .map((s) => ({
          startMs: left + s.startMs,
          endMs: Math.min(right, left + s.endMs),
          text: s.text,
        }))
        .filter(
          (s) =>
            s.endMs > s.startMs &&
            (s.startMs + s.endMs) / 2 >= from &&
            (s.startMs + s.endMs) / 2 < to,
        )
      atomic(checkpoint, { key, to, device, warnings, segments })
      parts.push(segments)
    }
    completedMs = to - startMs
    status('Saved checkpoint')
  }
  signal.throwIfAborted()
  const current = statSync(file)
  if (original.size !== current.size || original.mtimeMs !== current.mtimeMs)
    throw Error('Recording changed during transcription')
  const segments = merge(parts)
  const elapsedMs = Date.now() - began
  atomic(target, { complete: true, key, settings, source, device, warnings, elapsedMs, segments })
  return { out, count: segments.length, cached: false, device, warnings, elapsedMs, totalMs }
}
