import { Channel, invoke } from '@tauri-apps/api/core'
import { useState, useEffect, useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, FolderOpen } from 'lucide-react'
import { clock } from './ranges.ts'

export type Track = {
  index: number
  label: string
  layout?: string
  channels: number
  offsetMs: number | null
}
type Status = {
  stage: string
  device: string
  totalMs: number
  completedMs: number
  elapsedMs: number
  warnings: string[]
}
type Result = Pick<Status, 'device' | 'elapsedMs' | 'warnings' | 'totalMs'> & {
  out: string
  cached: boolean
  segments: { id: string; startMs: number; endMs: number; text: string }[]
}

export function Speech({
  tracks,
  task,
  onReady,
}: {
  onReady: (count: number, sample: boolean) => void
  tracks: Track[]
  task: (label: string, action: () => Promise<void>) => Promise<void>
}) {
  const [stream, setStream] = useState(
    tracks.length === 1 && tracks[0].offsetMs !== null ? String(tracks[0].index) : '',
  )
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [model, setModel] = useState('base.en')
  const [cpu, setCpu] = useState(false)
  const [status, setStatus] = useState<Status>()
  const [result, setResult] = useState<Result>()
  const [seconds, setSeconds] = useState(0)
  const [started, setStarted] = useState(0)
  const [cancelled, setCancelled] = useState(false)
  useEffect(() => {
    if (!started) return
    cancelRef.current?.focus({ preventScroll: true })
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [started])
  function run(sample: boolean) {
    void task(sample ? 'Benchmarking' : 'Transcribing', async () => {
      const progress = new Channel<Status>()
      progress.onmessage = setStatus
      setResult(undefined)
      setExpanded(false)
      setCancelled(false)
      setSeconds(0)
      setStarted(Date.now())
      try {
        const data = await invoke<Result>('transcribe', {
          stream: Number(stream),
          model,
          cpu,
          sample,
          progress,
        })
        setResult(data)
        onReady(data.segments.length, sample)
      } finally {
        setStarted(0)
        setStatus(undefined)
      }
    })
  }
  return (
    <section className="speech">
      <h2>
        <AudioLines />
        Local transcription
      </h2>
      <div className="settings" onChange={() => setResult(undefined)}>
        <label htmlFor={id + '-stream'}>
          Audio stream
          <select
            id={id + '-stream'}
            required
            value={stream}
            onChange={(e) => setStream(e.target.value)}
          >
            <option value="" disabled>
              Choose a track
            </option>
            {tracks.map((t) => (
              <option key={t.index} value={t.index} disabled={t.offsetMs === null}>
                #{t.index} · {t.label} · {t.layout ?? t.channels + ' ch'} · {t.offsetMs ?? '?'} ms
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={id + '-model'}>
          English model
          <select id={id + '-model'} value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="tiny.en">Tiny · 78 MB</option>
            <option value="base.en">Base · 148 MB</option>
            <option value="small.en">Small · 488 MB</option>
            <option value="medium.en">Medium · 1.53 GB</option>
          </select>
        </label>
        <label className="cpu" htmlFor={id + '-cpu'}>
          <input
            id={id + '-cpu'}
            type="checkbox"
            checked={cpu}
            onChange={(e) => setCpu(e.target.checked)}
          />
          CPU only
        </label>
      </div>
      <p className="hint">
        First use downloads the model from Hugging Face. Your audio stays local. Try the first
        minute before a full run.
      </p>
      <div className="actions">
        <button className="secondary" disabled={!stream} onClick={() => run(true)}>
          Test 1 minute
        </button>
        <button className="secondary" disabled={!stream} onClick={() => run(false)}>
          Transcribe or resume
        </button>
      </div>
      {started > 0 &&
        createPortal(
          <div className="speech-progress">
            <div className="line">
              <div>
                <strong>{status?.stage ?? 'Starting'}</strong>
                <small role="timer">{clock(seconds * 1000)} elapsed</small>
              </div>
              <button
                ref={cancelRef}
                className="secondary"
                disabled={cancelled}
                onClick={() => {
                  setCancelled(true)
                  void invoke('cancel')
                }}
              >
                {cancelled ? 'Cancelling…' : 'Cancel'}
              </button>
            </div>
            <progress
              aria-label="Completed audio"
              max={status?.totalMs ?? 1}
              value={
                status?.stage === 'Fingerprinting recording' || status?.stage.startsWith('Checking')
                  ? undefined
                  : status?.completedMs
              }
            />
            {status && (
              <small>
                {clock(status.completedMs)} of {clock(status.totalMs)} ·{' '}
                {status.device.toUpperCase()}
              </small>
            )}
            {status?.warnings.map((w) => (
              <p key={w} role="status">
                {w}
              </p>
            ))}
          </div>,
          document.body,
        )}
      {result && (
        <div className="success">
          <h3 role="status">
            {result.cached ? 'Loaded from cache' : 'Transcript ready'} · {result.segments.length}{' '}
            segments
          </h3>
          <p>
            {result.device.toUpperCase()} · {clock(result.totalMs)} audio ·{' '}
            {(result.elapsedMs / 1000).toFixed(1)}s elapsed
          </p>
          {result.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <button
            className="secondary"
            onClick={() => task('Opening folder', () => invoke<void>('open', { speech: true }))}
          >
            <FolderOpen />
            Open transcript folder
          </button>
          <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
            <summary>Review transcript</summary>
            {expanded && (
              <div className="lines" tabIndex={0} role="region" aria-label="Transcript segments">
                {result.segments.map((s) => (
                  <p key={s.id}>
                    <b>{clock(s.startMs)}</b> {s.text}
                  </p>
                ))}
              </div>
            )}
          </details>
        </div>
      )}
    </section>
  )
}
