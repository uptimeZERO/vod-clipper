import { readFileSync } from 'node:fs'
import { inspect } from './probe.ts'
import { exportTimeline } from './export.ts'
import { parseArgs } from 'node:util'
import { recording } from './audio.ts'
import { loadTranscript, transcribe } from './transcribe.ts'
import type { Model } from './models.ts'

async function run(args: string[]) {
  const [command, file, ranges, out] = args
  if (command === 'tracks' && args.length === 2) {
    console.log(JSON.stringify(recording(file).tracks, null, 2))
    return
  }
  if (command === 'transcript' && args.length === 2) {
    console.log(JSON.stringify(loadTranscript(file).segments, null, 2))
    return
  }
  if ((command === 'benchmark' || command === 'transcribe') && file) {
    const { values } = parseArgs({
      args: args.slice(2),
      options: {
        'audio-stream': { type: 'string' },
        model: { type: 'string', default: 'base.en' },
        out: { type: 'string', default: 'jobs' },
        cpu: { type: 'boolean' },
        'start-ms': { type: 'string', default: '0' },
      },
    })
    const tracks = recording(file).tracks
    if (!values['audio-stream'] && tracks.length !== 1)
      throw Error('Use tracks VIDEO then specify --audio-stream INDEX')
    const controller = new AbortController()
    process.once('SIGINT', () => controller.abort())
    const result = await transcribe(
      {
        file,
        directory: values.out,
        stream: Number(values['audio-stream'] ?? tracks[0].index),
        model: values.model as Model,
        cpu: values.cpu,
        sample: command === 'benchmark',
        startMs: Number(values['start-ms']),
      },
      controller.signal,
      (event) => console.error(JSON.stringify(event)),
    )
    console.log(JSON.stringify(result))
    return
  }
  if (command === 'inspect' && args.length === 2) {
    console.log(JSON.stringify(inspect(file), null, 2))
    return
  }
  if (command !== 'export' || args.length !== 4 || !out)
    throw Error(
      'Usage: vodclip inspect|tracks VIDEO | benchmark|transcribe VIDEO [--audio-stream INDEX] [--model base.en] [--out DIRECTORY] [--cpu] | transcript FILE | export VIDEO RANGES.json NEW_DIRECTORY',
    )

  const input = JSON.parse(readFileSync(ranges, 'utf8').replace(/^\uFEFF/, ''))
  const cuts = exportTimeline(file, input, out)
  console.log(
    `Wrote ${cuts.length} editable selects to ${out}. Verify sync and trim handles in Resolve.`,
  )
}

try {
  await run(process.argv.slice(2))
} catch (error) {
  console.error('Stopped:', error instanceof Error ? error.message : error)
  process.exitCode = 1
}
