import { readFileSync } from 'node:fs'
import { inspect, streamTiming } from './probe.ts'
import { rate } from './timing.ts'
import { exportTimeline } from './export.ts'

// Run blocking FFprobe work outside the desktop window's event loop.
try {
  const { file, ranges, out } = JSON.parse(readFileSync(0, 'utf8'))
  if (out) {
    console.log(exportTimeline(file, ranges, out).length)
  } else {
    const { streams, format } = inspect(file)
    const video = streams.find((s) => s.codec_type === 'video')
    if (!video) throw Error('No video stream found.')
    const [n, d] = video.r_frame_rate.split('/').map(Number)
    const audio = streams.filter((s) => s.codec_type === 'audio')
    const { warnings } = streamTiming(video, audio, rate(video.r_frame_rate))
    const duration = Number(video.duration ?? (format as { duration?: string }).duration)
    console.log(
      JSON.stringify({
        width: video.width,
        height: video.height,
        fps: d ? +(n / d).toFixed(3) : null,
        durationMs: duration > 0 ? Math.ceil(duration * 1000) : null,
        audio: audio.length,
        warnings,
      }),
    )
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
