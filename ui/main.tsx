import { useEffect, useEffectEvent, useState, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebview, type DragDropEvent } from '@tauri-apps/api/webview'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  FileJson,
  FileVideo2,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { clock, importRows, checkRanges, type Row } from './ranges.ts'
import './style.css'
import { Speech, type Track } from './Speech.tsx'
import { Analysis, type Transcript } from './Analysis.tsx'

type Video = {
  tracks: Track[]
  name: string
  width: number
  height: number
  fps: number | null
  durationMs: number | null
  audio: number
  warnings: string[]
}
type Result = { out: string; count: number }

function App() {
  const [video, setVideo] = useState<Video>()
  const [selection, setSelection] = useState(0)
  const [transcript, setTranscript] = useState<Transcript>()
  const [rows, setRows] = useState<Row[]>([])
  const [folder, setFolder] = useState('')
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [drag, setDrag] = useState(false)
  const [editing, setEditing] = useState<number>()
  const rangeFocus = useRef<string | null>(null)
  const taskFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (rangeFocus.current) {
      document.getElementById(rangeFocus.current)?.focus()
      rangeFocus.current = null
    }
  }, [rows])
  useEffect(() => {
    if (!busy && taskFocus.current) {
      taskFocus.current.focus({ preventScroll: true })
      taskFocus.current = null
    }
  }, [busy])
  const drop = useEffectEvent((event: DragDropEvent) => {
    setDrag(event.type === 'enter' || event.type === 'over')
    if (busy || event.type !== 'drop') return
    if (event.paths.length === 1) select(false, event.paths[0])
    else setError('Drop one recording or JSON file at a time.')
  })
  useEffect(() => {
    invoke<string>('folder', { choose: false })
      .then(setFolder)
      .catch((e) => setError(String(e)))
    const listener = getCurrentWebview().onDragDropEvent(({ payload }) => drop(payload))
    listener.catch((e) => setError(String(e)))
    return () => {
      void listener.then(
        (off) => off(),
        () => {},
      )
    }
  }, [])
  function edit(next: Row[]) {
    setRows(next)
    setResult(undefined)
    setError('')
  }
  async function task(label: string, action: () => Promise<void>) {
    if (busy) return
    if (document.activeElement instanceof HTMLButtonElement)
      taskFocus.current = document.activeElement
    setBusy(label)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally {
      setBusy('')
    }
  }
  function select(json: boolean, path?: string) {
    return task(
      json || path?.toLowerCase().endsWith('.json') ? 'Reading ranges' : 'Inspecting recording',
      async () => {
        const file = path ?? (await invoke<string | null>('choose', { json }))
        if (!file) return
        const next = await invoke<Video | string>('load', { file })
        if (typeof next === 'string') return edit(importRows(next))
        setVideo(next)
        setTranscript(undefined)
        setSelection((i) => i + 1)
        setResult(undefined)
      },
    )
  }
  function add() {
    let n = rows.length + 1
    const id = () => 'c' + String(n).padStart(3, '0')
    while (rows.some((r) => r.id === id())) n++
    rangeFocus.current = 'range-' + rows.length + '-start'
    edit([
      ...rows,
      { id: id(), start: '00:00:00', end: video?.durationMs ? clock(video.durationMs) : '' },
    ])
  }
  const { cuts, issues } = checkRanges(rows, video?.durationMs ?? null)
  const duration = rows.length
    ? cuts.reduce((sum, r) => sum + Math.min(r.endMs, video?.durationMs ?? Infinity) - r.startMs, 0)
    : video?.durationMs
  const clipped = cuts.some((r) => video?.durationMs && r.endMs > video.durationMs)
  const count = video ? rows.length || 1 : 0
  return (
    <>
      <header>
        <div className="brand">
          <span>
            <AudioLines size={21} />
          </span>
          VOD Clipper
        </div>
        <small>
          <HardDrive size={15} /> Local workspace
        </small>
      </header>
      <main>
        <h1>Build a timeline</h1>
        <p>Choose your footage and mark the moments you want to review in Resolve.</p>
        <fieldset disabled={!!busy} aria-label="Timeline and transcription settings">
          <div className="workspace">
            <div className="left">
              <section>
                <h2>Source recording</h2>
                <button
                  className={'drop ' + (drag ? 'over' : '') + (video ? ' loaded' : '')}
                  onClick={() => select(false)}
                >
                  <span className="icon">{video ? <FileVideo2 /> : <Upload />}</span>
                  {video ? (
                    <>
                      <strong title={video.name}>{video.name}</strong>
                      <span>
                        {video.durationMs ? clock(video.durationMs) : 'Unknown duration'} ·{' '}
                        {video.width} × {video.height} · {video.fps ?? '?'} fps · {video.audio}{' '}
                        audio {video.audio === 1 ? 'track' : 'tracks'}
                      </span>
                      <b>Replace recording</b>
                    </>
                  ) : (
                    <>
                      <strong>Drop your VOD here</strong>
                      <span>MP4, MOV, MKV and more</span>
                      <b>Browse files</b>
                    </>
                  )}
                </button>
                {video?.warnings.map((message) => (
                  <p className="warning" key={message}>
                    {message}
                  </p>
                ))}
              </section>
              {video && video.tracks.length > 0 && (
                <Speech
                  key={selection}
                  tracks={video.tracks}
                  task={task}
                  onReady={(count, sample) =>
                    setTranscript({ count, name: sample ? 'One-minute sample' : video.name })
                  }
                />
              )}
              <Analysis
                transcript={transcript}
                setTranscript={setTranscript}
                task={task}
                hasVideo={!!video}
                hasRanges={!!rows.length}
                apply={edit}
              />
              <section>
                <div className="line">
                  <h2>Clip ranges</h2>
                  <button className="link" onClick={() => select(true)}>
                    <FileJson />
                    Load JSON
                  </button>
                </div>
                {!rows.length ? (
                  <p className="empty">
                    The full recording will be one editable clip. Add ranges to include specific
                    moments.
                  </p>
                ) : (
                  <>
                    <p className="hint" id="range-help">
                      Use MM:SS or HH:MM:SS.mmm. List clips in priority order. The timeline follows
                      source order.
                    </p>
                    {rows.map((r, i) => {
                      const visible = editing === i ? [] : issues.filter((issue) => issue.row === i)
                      return (
                        <fieldset className="range" key={i}>
                          <legend>Range {i + 1}</legend>
                          <div className="row">
                            {(['id', 'start', 'end'] as const).map((k) => {
                              const field = 'range-' + i + '-' + k
                              const invalid = visible.some((v) => v.field === k)
                              return (
                                <label key={k} htmlFor={field}>
                                  {{ id: 'Clip ID', start: 'Start', end: 'End' }[k]}
                                  <input
                                    id={field}
                                    required
                                    spellCheck={false}
                                    autoComplete="off"
                                    aria-invalid={invalid}
                                    aria-describedby={
                                      [
                                        k === 'id' ? '' : 'range-help',
                                        invalid ? field + '-error' : '',
                                      ]
                                        .join(' ')
                                        .trim() || undefined
                                    }
                                    value={r[k]}
                                    placeholder={k === 'id' ? 'c001' : '00:00:00'}
                                    onBlur={() => setEditing(undefined)}
                                    onChange={(e) => {
                                      setEditing(i)
                                      edit(
                                        rows.map((v, j) =>
                                          i === j ? { ...v, [k]: e.target.value } : v,
                                        ),
                                      )
                                    }}
                                  />
                                </label>
                              )
                            })}
                            <button
                              className="remove"
                              aria-label={'Remove range ' + (i + 1)}
                              onClick={() => {
                                rangeFocus.current =
                                  rows.length === 1
                                    ? 'add-range'
                                    : 'range-' + Math.min(i, rows.length - 2) + '-id'
                                edit(rows.filter((_, j) => i !== j))
                              }}
                            >
                              <Trash2 />
                            </button>
                          </div>
                          <div aria-live="polite">
                            {visible.map((v) => (
                              <p
                                key={v.field}
                                id={'range-' + i + '-' + v.field + '-error'}
                                className="warning"
                              >
                                {v.message}
                              </p>
                            ))}
                          </div>
                        </fieldset>
                      )
                    })}
                  </>
                )}
                <button id="add-range" className="secondary" onClick={add}>
                  <Plus />
                  Add range
                </button>
                {clipped && (
                  <p className="warning">Ranges beyond the recording will end at its last frame.</p>
                )}
              </section>
            </div>
            <aside>
              <section>
                <h2>
                  <Clapperboard />
                  Resolve timeline
                </h2>
                <div className="tracks" aria-hidden="true">
                  {['V1', 'A1'].map((t) => (
                    <div key={t}>
                      {t}
                      <span>
                        {Array.from({ length: Math.min(count || 1, 60) }, (_, i) => (
                          <i key={i} className={count ? 'active' : ''} />
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
                <dl>
                  <dt>Clips</dt>
                  <dd>{count}</dd>
                  <dt>Est. duration</dt>
                  <dd>{video && duration ? clock(duration) : '—'}</dd>
                  <dt>Format</dt>
                  <dd>Final Cut Pro 7 XML</dd>
                </dl>
                <div className="line">
                  <h3>Output folder</h3>
                  <button
                    className="link"
                    onClick={() =>
                      task('Choosing folder', async () => {
                        setFolder(await invoke<string>('folder', { choose: true }))
                        setResult(undefined)
                      })
                    }
                  >
                    Change<span className="sr-only"> output folder</span>
                  </button>
                </div>
                <div className="path" title={folder}>
                  <FolderOpen />
                  <span>{folder}</span>
                </div>
                <button
                  className="primary"
                  disabled={!video || issues.length > 0}
                  onClick={() =>
                    task('Checking frames and exporting', async () => {
                      setResult(undefined)
                      setResult(
                        await invoke<Result>('export', { ranges: rows.length ? cuts : null }),
                      )
                    })
                  }
                >
                  Export timeline
                  <ArrowRight />
                </button>
                <p className="hint">
                  Creates a new folder with XML, cut lists and source metadata. Your VOD stays in
                  place.
                </p>
                <div>
                  {busy && (
                    <p className="status" role="status">
                      <LoaderCircle />
                      {busy}…
                    </p>
                  )}
                  {error && (
                    <div className="warning" role="alert">
                      <button aria-label="Dismiss" onClick={() => setError('')}>
                        <X />
                      </button>
                      {error}
                    </div>
                  )}
                  {result && (
                    <div className="success">
                      <h3 role="status">
                        <CheckCircle2 />
                        Timeline exported
                      </h3>
                      <p>Import selects.xml in Resolve and check audio sync and trim handles.</p>
                      <p className="location">{result.out}</p>
                      <button
                        className="secondary"
                        onClick={() => task('Opening folder', () => invoke<void>('open'))}
                      >
                        <FolderOpen />
                        Open folder
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </aside>
          </div>
        </fieldset>
      </main>
    </>
  )
}
window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => event.preventDefault())
createRoot(document.getElementById('root')!).render(<App />)
