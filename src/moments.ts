import type { Padding } from './preferences.ts'
export type Line = { id: string; startMs: number; endMs: number; text: string }
export type Proposal = {
  title: string
  category: string
  startId: string
  anchorId: string
  endId: string
  score: number
  reason: string
  needsVisualReview: boolean
}
export type Evidence = { window: number; lines: Line[]; proposals: unknown[] }
export function windows(lines: Line[], split: boolean, minutes: number, overlap: number) {
  if (!split) return [lines]
  const groups: Line[][] = []
  let start = 0
  while (start < lines.length) {
    const boundary = lines[start].startMs + minutes * 60000
    let end = start + 1
    while (end < lines.length && lines[end].startMs < boundary) end++
    groups.push(lines.slice(start, end))
    if (end === lines.length) break
    let next = end
    while (next > start + 1 && lines[next - 1].startMs >= boundary - overlap * 1000) next--
    start = next
  }
  return groups
}
const stringFields = ['title', 'category', 'startId', 'anchorId', 'endId', 'reason'] as const
export function resolveMoments(groups: Evidence[], duration: number, pad: Padding) {
  const rejected: { window: number; raw: unknown; reason: string }[] = []
  type Hit = { raw: Proposal; first: Line; last: Line; anchor: Line; window: number }
  const hits: Hit[] = []
  for (const { window, lines, proposals } of groups) {
    const ids = new Map(lines.map((s, i) => [s.id, i]))
    for (const raw of proposals) {
      const r = raw as Proposal
      const reject = (reason: string) => rejected.push({ window, raw, reason })
      if (
        !r ||
        !stringFields.every((k) => typeof r[k] === 'string' && r[k].trim()) ||
        typeof r.needsVisualReview !== 'boolean' ||
        Object.keys(r).length !== 8
      ) {
        reject('Invalid proposal fields')
        continue
      }
      if (!Number.isInteger(r.score) || r.score < 0 || r.score > 100) {
        reject('Invalid score')
        continue
      }
      const a = ids.get(r.startId),
        b = ids.get(r.endId),
        c = ids.get(r.anchorId)
      if (a === undefined || b === undefined || c === undefined) {
        reject('Unknown segment ID')
        continue
      }
      if (a > b || c < a || c > b) {
        reject('Reversed range or anchor outside span')
        continue
      }
      hits.push({ raw: r, first: lines[a], last: lines[b], anchor: lines[c], window })
    }
  }
  const unique: { best: Hit; from: number; to: number; evidence: Hit[] }[] = []
  for (const h of hits.sort(
    (a, b) => b.raw.score - a.raw.score || a.anchor.startMs - b.anchor.startMs,
  )) {
    const match = unique.find(
      ({ best }) =>
        best.anchor.id === h.anchor.id ||
        (best.window !== h.window &&
          Math.abs(best.anchor.startMs - h.anchor.startMs) <= 1500 &&
          best.anchor.text.trim().toLowerCase() === h.anchor.text.trim().toLowerCase() &&
          best.raw.title.toLowerCase() === h.raw.title.toLowerCase() &&
          best.first.startMs <= h.last.endMs &&
          h.first.startMs <= best.last.endMs),
    )
    if (match) {
      match.from = Math.min(match.from, h.first.startMs)
      match.to = Math.max(match.to, h.last.endMs)
      match.evidence.push(h)
    } else unique.push({ best: h, from: h.first.startMs, to: h.last.endMs, evidence: [h] })
  }
  return {
    rejected,
    candidates: unique.map(({ best, from, to, evidence }, i) => {
      const { raw, anchor } = best
      const delayed = evidence.some((h) => h.raw.category === 'delayed_reaction')
      const start = delayed
        ? Math.min(from, anchor.startMs - pad.reaction * 1000)
        : from - pad.before * 1000
      return {
        id: 'c-' + anchor.id,
        rank: i + 1,
        ...raw,
        quote: anchor.text,
        anchorMs: anchor.startMs,
        startMs: Math.max(0, start),
        endMs: Math.min(duration, to + pad.after * 1000),
        needsVisualReview: evidence.some((h) => h.raw.needsVisualReview),
        evidence,
      }
    }),
  }
}
