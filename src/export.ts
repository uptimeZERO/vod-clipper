import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { probe } from './probe.ts'
import { timeline } from './timing.ts'
import { exportXml } from './xml.ts'

export function exportTimeline(file: string, input: unknown, out: string) {
  const source = probe(file)
  for (const message of source.timing.warnings) console.warn(message)
  const ranges =
    input === undefined
      ? [{ id: 'c001', startMs: 0, endMs: Math.ceil(source.duration * 1000) }]
      : input
  const cuts = timeline(ranges, source.fps, source.frames)
  const ranked = cuts.toSorted((a, b) => a.rank - b.rank)

  // Refuse existing destinations, even if an input has the same name as an output.
  mkdirSync(out)
  function save(name: string, content: string) {
    writeFileSync(join(out, name), content, { flag: 'wx' })
  }
  save('source.json', JSON.stringify(source, null, 2))
  save('cuts.json', JSON.stringify(ranked, null, 2))
  save(
    'cuts.csv',
    [Object.keys(ranked[0]).join(','), ...ranked.map((c) => Object.values(c).join(','))].join(
      '\r\n',
    ) + '\r\n',
  )
  save('selects.xml', exportXml(source, cuts))
  return cuts
}
