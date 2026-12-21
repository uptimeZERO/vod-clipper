export function rate(value: string) {
  const [num, den] = value.split('/').map(Number)
  const base = Math.round(num / den)
  const ntsc = num * 1001 === base * 1000 * den
  if (
    !/^\d+\/\d+$/.test(value) ||
    !Number.isSafeInteger(num) ||
    !Number.isSafeInteger(den) ||
    !(den > 0 && base >= 1 && base <= 99) ||
    (!ntsc && num !== base * den)
  ) {
    throw Error('Unsupported frame rate ' + value)
  }
  return { num, den, base, ntsc }
}
export type Rate = ReturnType<typeof rate>

export function timecodeFrames(tc: string, fps: Rate) {
  const match = /^(\d\d):(\d\d):(\d\d)([:;])(\d\d)$/.exec(tc)
  if (!match) throw Error('Invalid source timecode')
  const [, h, m, s, , f] = match.map(Number)
  const drop = match[4] === ';'
  const skip = drop ? fps.base / 15 : 0
  if (
    h >= 24 ||
    m >= 60 ||
    s >= 60 ||
    f >= fps.base ||
    (drop && (!fps.ntsc || ![30, 60].includes(fps.base) || (m % 10 && !s && f < skip)))
  ) {
    throw Error('Unsupported source timecode ' + tc)
  }
  const minutes = h * 60 + m
  return (minutes * 60 + s) * fps.base + f - skip * (minutes - Math.floor(minutes / 10))
}

export function recordTime(frame: number, fps: Rate) {
  const seconds = Math.floor(frame / fps.base)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % fps.base]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

export function timeline(input: unknown, fps: Rate, count: number) {
  if (!Array.isArray(input) || !input.length) throw Error('Expected a non-empty array of ranges')
  const ids = new Set<string>()
  const divisor = 1000n * BigInt(fps.den)
  function frame(ms: number, ceil: boolean) {
    const n = BigInt(ms) * BigInt(fps.num)
    return Math.min(count, Number((n + (ceil ? divisor - 1n : 0n)) / divisor))
  }
  let cursor = 0
  return input
    .map((item, i) => {
      const { id, startMs, endMs } = item ?? {}
      if (
        typeof id !== 'string' ||
        !/^[a-zA-Z0-9][\w.-]*$/.test(id) ||
        ids.has(id) ||
        !Number.isSafeInteger(startMs) ||
        !Number.isSafeInteger(endMs) ||
        startMs < 0 ||
        startMs >= endMs
      )
        throw Error('Invalid range or duplicate ID at rank ' + (i + 1))
      ids.add(id)
      const sourceIn = frame(startMs, false)
      const sourceOut = frame(endMs, true)
      if (sourceIn >= sourceOut) throw Error(id + ' outside source')
      return {
        rank: i + 1,
        id,
        startMs: Number(startMs),
        endMs: Number(endMs),
        sourceIn,
        sourceOut,
      }
    })
    .sort((a, b) => a.startMs - b.startMs)
    .map((cut) => {
      const start = cursor
      cursor += cut.sourceOut - cut.sourceIn
      return { ...cut, start, end: cursor, recordTime: recordTime(start, fps) }
    })
}
export type Cuts = ReturnType<typeof timeline>
