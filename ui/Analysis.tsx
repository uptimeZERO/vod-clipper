import { useEffect, useRef, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { createPortal } from 'react-dom'
import { FileDown, FileUp, Settings2, Search } from 'lucide-react'
import {
  builtins,
  catalog,
  defaults,
  preferences,
  saveTemplate,
  selected,
  type Padding,
  type Preferences,
  type Provider,
  type Template,
} from '../src/preferences.ts'
import type { Preview, Report } from '../src/analysis.ts'
import { clock, importRows, type Row } from './ranges.ts'

const names = { gemini: 'Google Gemini', openai: 'OpenAI', fake: 'Offline demo' }
const usd = (n: number) => '$' + n.toFixed(4)
const providers = Object.keys(names) as Provider[]
export type Transcript = { name: string; count: number }
type Props = {
  transcript?: Transcript
  setTranscript: (t: Transcript) => void
  hasVideo: boolean
  apply: (rows: Row[]) => void
  hasRanges: boolean
  task: (label: string, action: () => Promise<void>) => Promise<void>
}

function Pad({ value, change }: { value: Padding; change: (p: Padding) => void }) {
  return (
    <div className="analysis-grid">
      {(['before', 'reaction', 'after'] as const).map((k) => (
        <label key={k}>
          {{ before: 'Lead-in (s)', reaction: 'Reaction lead-in (s)', after: 'Tail (s)' }[k]}
          <input
            type="number"
            min="0"
            max="86400"
            required
            value={Number.isNaN(value[k]) ? '' : value[k]}
            onChange={(e) => change({ ...value, [k]: e.target.valueAsNumber })}
          />
        </label>
      ))}
    </div>
  )
}

function Settings({
  current,
  save,
  close,
}: {
  current: Preferences
  save: (p: Preferences) => Promise<void>
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [p, set] = useState(current)
  const [key, setKey] = useState('')
  const [stored, setStored] = useState(false)
  const [checked, setChecked] = useState(false)
  const [remove, setRemove] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const provider = p.provider
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    let live = true
    if (provider !== 'fake')
      invoke<boolean>('credential', { provider, remove: false })
        .then((v) => {
          if (live) setStored(v)
        })
        .catch((e) => {
          if (live) setError(String(e))
        })
    return () => {
      live = false
    }
  }, [provider])
  return (
    <dialog ref={dialog} aria-labelledby="settings-title" onClose={close}>
      <form
        onChange={() => setChecked(false)}
        onSubmit={async (e) => {
          e.preventDefault()
          setSaving(true)
          try {
            const clean = preferences(p)
            if (provider !== 'fake' && (key || remove))
              await invoke('credential', { provider, value: key || null, remove })
            await save(clean)
            dialog.current?.close()
          } catch (e) {
            setError(String(e))
          } finally {
            setSaving(false)
          }
        }}
      >
        <h2 id="settings-title">Analysis settings</h2>
        <fieldset disabled={saving}>
          <div className="analysis-grid">
            <label>
              Provider
              <select
                value={provider}
                onChange={(e) => {
                  setKey('')
                  setStored(false)
                  setRemove(false)
                  setError('')
                  set({ ...p, provider: e.target.value as Provider })
                }}
              >
                {providers.map((k) => (
                  <option key={k} value={k}>
                    {names[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Model
              <select
                value={p.models[provider]}
                onChange={(e) => set({ ...p, models: { ...p.models, [provider]: e.target.value } })}
              >
                {Object.keys(catalog[provider]).map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          </div>
          {provider !== 'fake' && (
            <>
              <label>
                {names[provider]} API key
                <input
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  disabled={remove}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={
                    stored
                      ? 'Saved · enter a replacement'
                      : 'Paste a key or use the environment variable'
                  }
                />
              </label>
              <p className="hint">
                Stored in Windows Credential Manager. Saved keys stay on this device when you switch
                providers.
              </p>
              <button
                type="button"
                className="link"
                disabled={remove}
                onClick={async () => {
                  setSaving(true)
                  setError('')
                  setChecked(false)
                  try {
                    await invoke('check_model', {
                      provider,
                      model: p.models[provider],
                      value: key.trim() || null,
                    })
                    setChecked(true)
                  } catch (e) {
                    setError(String(e))
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                Check model access
              </button>
              <p className="hint" role="status">
                {checked
                  ? 'Model lookup succeeded.'
                  : 'Checks the provider catalogue with your key. No transcript is sent.'}
              </p>
              {stored && (
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={remove}
                    onChange={(e) => setRemove(e.target.checked)}
                  />
                  Forget this provider’s saved key
                </label>
              )}
            </>
          )}
          <label>
            Optional spending limit per run (USD)
            <input
              type="number"
              min="0.0001"
              step="any"
              placeholder="No limit"
              value={p.limit ?? ''}
              onChange={(e) => set({ ...p, limit: e.target.value ? e.target.valueAsNumber : null })}
            />
          </label>
          <h3>Default padding</h3>
          <Pad value={p.padding} change={(padding) => set({ ...p, padding })} />
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button className="primary">Save settings</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  )
}

export function Analysis({ transcript, setTranscript, hasVideo, apply, hasRanges, task }: Props) {
  const [p, set] = useState(defaults)
  const [draft, setDraft] = useState<Template>(() => selected(p))
  const [ready, setReady] = useState(false)
  const [settings, setSettings] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [result, setResult] = useState<Report>()
  const [progress, setProgress] = useState('')
  const [copy, setCopy] = useState(false)
  const [name, setName] = useState('')
  const [pending, setPending] = useState<'save' | 'estimate'>('save')
  const naming = useRef<HTMLDialogElement>(null)
  const review = useRef<HTMLDialogElement>(null)
  const replacing = useRef<HTMLDialogElement>(null)
  const deleting = useRef<HTMLDialogElement>(null)
  const [previous, setPrevious] = useState(transcript)
  const original = selected(p)
  const custom = p.custom.some((t) => t.id === p.selected)
  const dirty =
    original.text !== draft.text ||
    JSON.stringify(original.padding) !== JSON.stringify(draft.padding)
  function reset() {
    setPreview(undefined)
    setResult(undefined)
    setMessage('')
    setError('')
  }
  if (previous !== transcript) {
    setPrevious(transcript)
    reset()
  }
  useEffect(() => {
    let live = true
    invoke<Preferences>('settings')
      .then((value) => {
        if (live) {
          set(value)
          setDraft(selected(value))
          setReady(true)
        }
      })
      .catch((e) => setError(String(e)))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    if (preview) review.current?.showModal()
  }, [preview])
  async function persist(next: Preferences) {
    const clean = preferences(next)
    await invoke('settings', { prefs: clean })
    set(clean)
    return clean
  }
  function job(label: string, fn: () => Promise<void>) {
    setError('')
    setMessage('')
    void task(label, async () => {
      try {
        await fn()
      } catch (e) {
        setError(String(e))
      }
    })
  }
  function promptName(estimate: boolean) {
    setName('')
    setCopy(true)
    setPending(estimate ? 'estimate' : 'save')
    naming.current?.showModal()
  }
  async function estimate(next: Preferences) {
    const clean = await persist(next)
    const progress = new Channel()
    setPreview(await invoke<Preview>('highlights', { prefs: clean, progress }))
  }
  function saveDraft(asNew: boolean, estimateNext = false) {
    job('Saving instruction', async () => {
      const next = saveTemplate(
        p,
        { ...draft, name: asNew ? name : draft.name },
        asNew ? crypto.randomUUID() : undefined,
      )
      const clean = await persist(next)
      setDraft(selected(clean))
      setMessage('Saved ' + selected(clean).name)
      if (estimateNext) await estimate(clean)
    })
  }
  function run() {
    const approval = preview!.approval
    review.current?.close()
    job('Analysing transcript', async () => {
      const progress = new Channel<{ index: number; total: number }>()
      progress.onmessage = (event) => setProgress('Window ' + event.index + ' of ' + event.total)
      setProgress('Starting analysis')
      setResult(undefined)
      try {
        setResult(await invoke<Report>('highlights', { prefs: p, approval, progress }))
      } finally {
        setProgress('')
      }
    })
  }
  function useRanges() {
    if (!result) return
    job('Matching recording', async () => {
      if (!(await invoke<boolean>('transcript_file', { action: 'match' })))
        throw Error(
          'Choose the recording that created this transcript. Its fingerprint must match before applying ranges.',
        )
      apply(importRows(JSON.stringify(result.candidates)))
      setMessage('Ranges added below in ranked order. Review them before exporting.')
    })
  }
  return (
    <section className="analysis">
      <div className="line">
        <h2>
          <Search />
          Find highlights
        </h2>
        <button className="link" disabled={!ready} onClick={() => setSettings(true)}>
          <Settings2 />
          Settings
        </button>
      </div>
      <p className="hint">
        {transcript
          ? transcript.name + ' · ' + transcript.count + ' segments'
          : 'Transcribe a recording or load an existing transcript.'}
      </p>
      <div className="actions">
        <button
          className="secondary"
          onClick={() =>
            job('Loading transcript', async () => {
              const info = await invoke<Transcript | null>('transcript_file', { action: 'import' })
              if (info) setTranscript(info)
            })
          }
        >
          <FileUp />
          Load transcript
        </button>
        <button
          className="secondary"
          disabled={!transcript}
          onClick={() =>
            job('Saving transcript', async () => {
              if (await invoke('transcript_file', { action: 'save' }))
                setMessage('Transcript saved.')
            })
          }
        >
          <FileDown />
          Save transcript as…
        </button>
      </div>
      {ready && transcript && (
        <>
          <p className="hint">
            {names[p.provider]} · {p.models[p.provider]}
          </p>
          <label>
            What would you like to clip?
            <select
              value={p.selected}
              disabled={dirty}
              onChange={(e) => {
                const next = { ...p, selected: e.target.value }
                set(next)
                setDraft(selected(next))
                reset()
              }}
            >
              {builtins.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name}
                </option>
              ))}
              {p.custom.length > 0 && (
                <optgroup label="Saved instructions">
                  {p.custom.map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            Selection instructions
            <textarea
              rows={6}
              value={draft.text}
              placeholder="Describe what makes a moment worth clipping."
              onChange={(e) => {
                setDraft({ ...draft, text: e.target.value })
                reset()
              }}
            />
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={!!draft.padding}
              onChange={(e) => {
                setDraft({ ...draft, padding: e.target.checked ? { ...p.padding } : undefined })
                reset()
              }}
            />
            Override default padding for this instruction
          </label>
          {draft.padding && (
            <Pad
              value={draft.padding}
              change={(padding) => {
                setDraft({ ...draft, padding })
                reset()
              }}
            />
          )}
          <div className="actions">
            {custom && (
              <button className="secondary" disabled={!dirty} onClick={() => saveDraft(false)}>
                Save
              </button>
            )}
            {(dirty || custom) && (
              <button
                className="secondary"
                disabled={!draft.text.trim()}
                onClick={() => promptName(false)}
              >
                Save as new
              </button>
            )}
            {dirty && (
              <button
                className="link"
                onClick={() => {
                  reset()
                  setDraft(original)
                }}
              >
                Reset edits
              </button>
            )}
            {custom && !dirty && (
              <button
                className="link"
                onClick={() => {
                  setCopy(false)
                  setName(draft.name)
                  naming.current?.showModal()
                }}
              >
                Rename
              </button>
            )}
            {custom && !dirty && (
              <button className="link" onClick={() => deleting.current?.showModal()}>
                Delete
              </button>
            )}
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              checked={p.split}
              onChange={(e) => {
                set({
                  ...p,
                  split: e.target.checked,
                  ...(!e.target.checked &&
                  (!Number.isInteger(p.minutes) ||
                    p.minutes < 1 ||
                    p.minutes > 1440 ||
                    !Number.isInteger(p.overlap) ||
                    p.overlap < 0 ||
                    p.overlap >= p.minutes * 60)
                    ? { minutes: 15, overlap: 60 }
                    : {}),
                })
                reset()
              }}
            />
            Split transcript into windows
          </label>
          {p.split ? (
            <div className="analysis-grid">
              <label>
                Window (minutes)
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={Number.isNaN(p.minutes) ? '' : p.minutes}
                  onChange={(e) => {
                    set({ ...p, minutes: e.target.valueAsNumber })
                    reset()
                  }}
                />
              </label>
              <label>
                Overlap (seconds)
                <input
                  type="number"
                  min="0"
                  max={p.minutes * 60 - 1}
                  value={Number.isNaN(p.overlap) ? '' : p.overlap}
                  onChange={(e) => {
                    set({ ...p, overlap: e.target.valueAsNumber })
                    reset()
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="hint">
              Send all transcript segments in one request. Oversized transcripts stop before
              sending.
            </p>
          )}
          {dirty && (
            <p className="hint">
              {custom
                ? 'Save your edits or save as new before estimating.'
                : 'You’ll be asked to name this custom instruction before use.'}
            </p>
          )}
          <button
            className="primary estimate"
            disabled={!draft.text.trim() || (custom && dirty)}
            onClick={() => {
              if (dirty) promptName(true)
              else job('Estimating locally', () => estimate(p))
            }}
          >
            Review cost and requests
          </button>
        </>
      )}
      {message && (
        <p role="status" className="hint">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
      {result && (
        <div className="review-results">
          <h3 role="status">
            {result.candidates.length} suggestions · {usd(result.spent)} in reported usage
          </h3>
          {result.failures.length > 0 && (
            <div role="alert" className="warning">
              <strong>
                Window {result.failures[0].window} ({clock(result.failures[0].from)}) —{' '}
                {result.failures[0].error}
              </strong>
              <p>
                Transcript windows · {result.completed} completed ·{' '}
                {result.failures.length - result.skipped} incomplete · {result.skipped} skipped
              </p>
              {result.failures[0].error.endsWith('HTTP 503') &&
                'The provider was unavailable. Wait a little before retrying. '}
              Select “Review cost and requests” to resume. Check provider billing for incomplete
              calls.
            </div>
          )}
          {result.rejected.length > 0 && (
            <p className="hint">
              {result.rejected.length} invalid suggestions excluded. See candidates.json.
            </p>
          )}
          <ol>
            {result.candidates.map((c) => (
              <li key={c.id}>
                <strong>{c.title}</strong> · {c.score}/100
                <small>
                  {clock(c.startMs)} – {clock(c.endMs)}{' '}
                  {c.needsVisualReview ? ' · Check visuals' : ''}
                </small>
                <blockquote>{c.quote}</blockquote>
                <p>{c.reason}</p>
              </li>
            ))}
          </ol>
          <div className="actions">
            <button
              className="secondary"
              onClick={() => job('Opening results', () => invoke<void>('open', { analysis: true }))}
            >
              Open results
            </button>
            {result.candidates.length > 0 && (
              <button
                className="secondary"
                disabled={!hasVideo}
                onClick={() => (hasRanges ? replacing.current?.showModal() : useRanges())}
              >
                Use suggested ranges
              </button>
            )}
          </div>
        </div>
      )}
      {settings && (
        <Settings
          current={p}
          save={async (next) => {
            await persist(next)
            reset()
            setMessage('Settings saved.')
          }}
          close={() => setSettings(false)}
        />
      )}
      <dialog ref={naming} aria-labelledby="name-title">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            naming.current?.close()
            if (copy) saveDraft(true, pending === 'estimate')
            else
              job('Renaming', async () => {
                const next = await persist(saveTemplate(p, { ...draft, name }))
                setDraft(selected(next))
              })
          }}
        >
          <h2 id="name-title">{copy ? 'Save as new instruction' : 'Rename instruction'}</h2>
          <label>
            Instruction name
            <input required value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className="secondary" onClick={() => naming.current?.close()}>
              Cancel
            </button>
            <button className="primary" disabled={!name.trim()}>
              Save
            </button>
          </div>
        </form>
      </dialog>
      <dialog ref={review} aria-labelledby="review-title" onClose={() => setPreview(undefined)}>
        {preview && (
          <>
            <h2 id="review-title">Review analysis</h2>
            <p>
              {names[p.provider]} · {preview.model} · {selected(p).name}
            </p>
            <dl>
              <dt>New requests</dt>
              <dd>{preview.requests}</dd>
              <dt>Cached windows</dt>
              <dd>{preview.cached}</dd>
              <dt>Estimated input tokens</dt>
              <dd>{preview.input.toLocaleString()}</dd>
              <dt>Estimated cost</dt>
              <dd>{usd(preview.estimate)}</dd>
              <dt>Reserved budget</dt>
              <dd>{usd(preview.reserve)}</dd>
              <dt>Run limit</dt>
              <dd>{p.limit === null ? 'None' : usd(p.limit)}</dd>
            </dl>
            {p.provider !== 'fake' && preview.requests > 0 ? (
              <>
                <p>
                  Your selected instructions and transcript dialogue, timestamps and IDs will be
                  sent to {names[p.provider]}. No media or local paths are sent.
                </p>
                <p className="hint">
                  USD estimates assume 1,024 output tokens per request. The reserve uses a
                  conservative input allowance and 4,096 output tokens. Provider pricing and final
                  charges can vary.
                </p>
              </>
            ) : (
              <p>No network requests or charges.</p>
            )}
            {preview.blocked && (
              <p role="alert" className="warning">
                Reserved cost exceeds your run limit. Adjust the limit or model in Settings.
              </p>
            )}
            <div className="actions">
              <button className="secondary" onClick={() => review.current?.close()}>
                Cancel
              </button>
              <button className="primary" disabled={preview.blocked} onClick={run}>
                {!preview.requests
                  ? 'Use cached results'
                  : p.provider === 'fake'
                    ? 'Run offline demo'
                    : 'Confirm paid analysis'}
              </button>
            </div>
          </>
        )}
      </dialog>
      <dialog ref={deleting} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete “{original.name}”?</h2>
        <div className="actions">
          <button className="secondary" onClick={() => deleting.current?.close()}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => {
              deleting.current?.close()
              job('Deleting instruction', async () => {
                const clean = await persist({
                  ...p,
                  selected: 'funny',
                  custom: p.custom.filter((t) => t.id !== p.selected),
                })
                setDraft(selected(clean))
                reset()
              })
            }}
          >
            Delete instruction
          </button>
        </div>
      </dialog>
      <dialog ref={replacing} aria-labelledby="replace-title">
        <h2 id="replace-title">Replace the current ranges?</h2>
        <div className="actions">
          <button className="secondary" onClick={() => replacing.current?.close()}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => {
              replacing.current?.close()
              useRanges()
            }}
          >
            Replace ranges
          </button>
        </div>
      </dialog>
      {progress &&
        createPortal(
          <div className="speech-progress line">
            <p role="status">{progress}</p>
            <button className="secondary" onClick={() => void invoke('cancel')}>
              Cancel
            </button>
          </div>,
          document.body,
        )}
    </section>
  )
}
