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

export type FieldIssue = { row: number; field: keyof Row; message: string }

export function checkRanges(rows: Row[], duration: number | null) {
  const ids = new Set<string>()
  const issues: FieldIssue[] = []
  const cuts = rows.map(({ id, start, end }, i) => {
    const startMs = parse(start),
      endMs = parse(end)
    if (!/^[a-zA-Z0-9][\w.-]*$/.test(id))
      issues.push({
        row: i,
        field: 'id',
        message:
          'Start the ID with a letter or digit. Use letters, digits, periods, underscores or hyphens.',
      })
    else if (ids.has(id))
      issues.push({ row: i, field: 'id', message: 'This clip ID is already in use.' })
    ids.add(id)
    if (!Number.isSafeInteger(startMs))
      issues.push({
        row: i,
        field: 'start',
        message: 'Enter a start time such as 01:30 or 00:01:30.500.',
      })
    else if (duration && startMs >= duration)
      issues.push({ row: i, field: 'start', message: 'Start before the end of the recording.' })
    if (!Number.isSafeInteger(endMs))
      issues.push({
        row: i,
        field: 'end',
        message: 'Enter an end time such as 02:00 or 00:02:00.500.',
      })
    else if (startMs >= endMs)
      issues.push({ row: i, field: 'end', message: 'End time must be later than the start.' })
    return { id, startMs, endMs }
  })
  return { cuts: issues.length ? [] : cuts, issues }
}

export function ranges(rows: Row[], duration: number | null) {
  const { cuts, issues } = checkRanges(rows, duration)
  if (issues.length) throw Error('Range ' + (issues[0].row + 1) + '. ' + issues[0].message)
  return cuts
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
