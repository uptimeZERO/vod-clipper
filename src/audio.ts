import { mediaTool } from './media.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { inspect } from './probe.ts'

export function recording(file: string, metadata = inspect(file)) {
  const { path, streams, format } = metadata
  const video = streams.find((s) => s.codec_type === 'video')
  if (!video || !Number.isFinite(Number(video.start_time)))
    throw Error('A timed video stream is required.')
  const origin = Number(video.start_time)
  const containerStart = Number(format.start_time ?? origin)
  const durationMs = Math.round(
    1000 *
      (video.duration ? Number(video.duration) : Number(format.duration) + containerStart - origin),
  )
  const tracks = streams
    .filter((s) => s.codec_type === 'audio')
    .map((s) => ({
      index: s.index,
      label: s.tags?.title || s.tags?.handler_name || 'Audio',
      language: s.tags?.language,
      channels: s.channels,
      layout: s.channel_layout,
      codec: s.codec_name,
      sampleRate: Number(s.sample_rate),
      offsetMs: s.start_time == null ? null : Math.round((Number(s.start_time) - origin) * 1000),
    }))
  return { path, origin, containerStart, durationMs, tracks }
}
export type Recording = ReturnType<typeof recording>

// Seek with preroll, keep absolute packet timestamps, then rebase on picture time.
// first_pts trims early audio and inserts silence for late tracks. No silence removal.
export async function pcm(
  source: Recording,
  index: number,
  startMs: number,
  endMs: number,
  signal?: AbortSignal,
) {
  const track = source.tracks.find((t) => t.index === index)
  if (!track || track.offsetMs == null)
    throw Error('Choose a timed audio stream by its FFprobe index.')
  if (
    !Number.isSafeInteger(startMs) ||
    !Number.isSafeInteger(endMs) ||
    startMs < 0 ||
    endMs <= startMs ||
    endMs - startMs > 310000
  )
    throw Error('Invalid audio window')
  const start = source.origin + startMs / 1000
  const seek = Math.max(0, start - source.containerStart - 2)
  const samples = (endMs - startMs) * 16
  const { stdout } = await promisify(execFile)(
    mediaTool('ffmpeg'),
    [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-copyts',
      '-ss',
      String(seek),
      '-i',
      source.path,
      '-map',
      '0:' + index,
      '-af',
      'asetpts=PTS-(' +
        start +
        ')/TB,aresample=16000:async=1:first_pts=0,apad,atrim=end_sample=' +
        samples,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      's16le',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: samples * 2 + 65536, windowsHide: true, signal },
  )
  if (stdout.length !== samples * 2) throw Error('Incomplete PCM extraction at ' + startMs + ' ms')
  return stdout
}
