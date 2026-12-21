import { readFileSync } from 'node:fs'
import { inspect } from './probe.ts'
import { exportTimeline } from './export.ts'

function run(args: string[]) {
  const [command, file, ranges, out] = args
  if (command === 'inspect' && args.length === 2) {
    console.log(JSON.stringify(inspect(file), null, 2))
    return
  }
  if (command !== 'export' || args.length !== 4 || !out)
    throw Error('Usage: vodclip inspect VIDEO | vodclip export VIDEO RANGES.json NEW_DIRECTORY')

  const input = JSON.parse(readFileSync(ranges, 'utf8').replace(/^\uFEFF/, ''))
  const cuts = exportTimeline(file, input, out)
  console.log(
    `Wrote ${cuts.length} editable selects to ${out}. Verify sync and trim handles in Resolve.`,
  )
}

try {
  run(process.argv.slice(2))
} catch (error) {
  console.error('Stopped:', error instanceof Error ? error.message : error)
  process.exitCode = 1
}
