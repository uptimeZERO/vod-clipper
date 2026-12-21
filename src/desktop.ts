import { readFileSync } from 'node:fs'
import { inspect, streamTiming } from './probe.ts'
import { rate } from './timing.ts'
import { exportTimeline } from './export.ts'
import { recording } from './audio.ts'
import { readSettings, writeSettings } from './settings.ts'
import { readSpeech, plan } from './analysis.ts'
import { digest } from './models.ts'
import { checkModel } from './providers.ts'

// Run blocking FFprobe work outside the desktop window's event loop.
try {
  const { file, ranges, out, action, prefs, directory, source, provider, model, key } = JSON.parse(
    readFileSync(0, 'utf8'),
  )
  if (action === 'checkModel') console.log(JSON.stringify(await checkModel(provider, model, key)))
  else if (action === 'settings')
    console.log(JSON.stringify(prefs ? writeSettings(prefs) : readSettings()))
  else if (action === 'estimate') console.log(JSON.stringify(plan(file, directory, prefs).preview))
  else if (action === 'import') {
    const { lines, duration } = readSpeech(file)
    console.log(JSON.stringify({ count: lines.length, duration }))
  } else if (action === 'match') {
    const fingerprint = JSON.parse(readFileSync(file, 'utf8')).settings?.source
    console.log(
      JSON.stringify(Boolean(source && fingerprint && (await digest(source)) === fingerprint)),
    )
  } else if (out) {
    console.log(exportTimeline(file, ranges, out).length)
  } else {
    const metadata = inspect(file)
    const { streams, format } = metadata
    const video = streams.find((s) => s.codec_type === 'video')
    if (!video) throw Error('No video stream found.')
    const [n, d] = video.r_frame_rate.split('/').map(Number)
    const audio = streams.filter((s) => s.codec_type === 'audio')
    // Delayed tracks can still be transcribed even if XML export is unsafe.
    let warnings: string[]
    try {
      warnings = streamTiming(video, audio, rate(video.r_frame_rate)).warnings
    } catch (e) {
      warnings = ['Timeline export: ' + String(e)]
    }
    const duration = Number(video.duration ?? format.duration)
    console.log(
      JSON.stringify({
        width: video.width,
        height: video.height,
        fps: d ? +(n / d).toFixed(3) : null,
        durationMs: duration > 0 ? Math.ceil(duration * 1000) : null,
        audio: audio.length,
        tracks: recording(file, metadata).tracks,
        warnings,
      }),
    )
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
