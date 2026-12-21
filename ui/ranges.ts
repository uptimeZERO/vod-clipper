export type Row = { id: string; start: string; end: string }
export type Range = { id: string; startMs: number; endMs: number }

export function clock(ms: number) {
  const s = Math.floor(ms / 1000)
  return (
    [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((v) => String(v).padStart(2, '0'))
      .join(':') + (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '')
  )
}

function parse(value: string) {
  const m = /^(?:(\d+):)?([0-5]?\d):([0-5]?\d)(?:\.(\d{1,3}))?$/.exec(value.trim())
  if (!m) return NaN
  return (
    ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 +
    Number((m[4] ?? '').padEnd(3, '0'))
  )
}

export function ranges(rows: Row[], duration: number | null) {
  const ids = new Set<string>()
  return rows.map(({ id, start, end }, i) => {
    const startMs = parse(start),
      endMs = parse(end)
    if (!/^[a-zA-Z0-9][\w.-]*$/.test(id) || ids.has(id))
      throw Error('Use a unique ID for range ' + (i + 1) + '.')
    ids.add(id)
    if (![startMs, endMs].every(Number.isSafeInteger))
      throw Error('Enter both times as HH:MM:SS or MM:SS, optionally with milliseconds.')
    if (startMs >= endMs) throw Error(id + ' must end after it starts.')
    if (duration && startMs >= duration) throw Error(id + ' starts outside this recording.')
    return { id, startMs, endMs }
  })
}

export function importRows(text: string): Row[] {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (!Array.isArray(data) || !data.length) throw Error('Expected a non-empty JSON range list.')
  const rows = data.map((r) => {
    if (
      typeof r?.id !== 'string' ||
      ![r.startMs, r.endMs].every((v) => Number.isSafeInteger(v) && v >= 0)
    )
      throw Error('Each range needs an id, startMs and endMs.')
    return { id: r.id, start: clock(r.startMs), end: clock(r.endMs) }
  })
  ranges(rows, null)
  return rows
}
