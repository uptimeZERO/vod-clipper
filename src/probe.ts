import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import ffprobe from '@ffprobe-installer/ffprobe'
import { rate, timecodeFrames } from './timing.ts'

type Stream = {
  index: number
  codec_type: string
  codec_name: string
  start_time?: string
  start_pts?: number
  duration?: string
  tags?: { timecode?: string; title?: string; handler_name?: string; language?: string }
  width: number
  height: number
  avg_frame_rate: string
  r_frame_rate: string
  time_base: string
  nb_frames?: string
  channels: number
  sample_rate: string
  channel_layout?: string
  sample_aspect_ratio?: string
  field_order?: string
  side_data_list?: { rotation?: number }[]
}

function read(path: string, ...args: string[]) {
  return execFileSync(ffprobe.path, ['-v', 'error', ...args, path], {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  })
}

export function inspect(file: string) {
  const path = resolve(file)
  const metadata: {
    streams: Stream[]
    format: { start_time?: string; duration?: string; tags?: { timecode?: string } }
  } = JSON.parse(read(path, '-show_streams', '-show_format', '-of', 'json'))
  return { path, ...metadata }
}

type Start = Pick<Stream, 'index' | 'codec_type' | 'start_time'>

export function streamTiming(video: Start, audio: Start[], fps: ReturnType<typeof rate>) {
  function start(s: Start) {
    const seconds = Number(s.start_time)
    if (!Number.isFinite(seconds))
      throw Error(`Unknown start offset for ${s.codec_type} stream ${s.index}.`)
    return seconds
  }
  const origin = start(video)
  const offsets = audio.map((s) => ({
    index: s.index,
    seconds: Number((start(s) - origin).toFixed(6)),
  }))
  const warnings: string[] = []
  for (const { index, seconds } of offsets) {
    if (!seconds) continue
    const delta = Number((Math.abs(seconds) * 1000).toFixed(3))
    const detail = `Audio stream ${index} starts ${delta} ms ${seconds < 0 ? 'before' : 'after'} video.`
    if (Math.abs(seconds) > fps.den / fps.num + 1e-6)
      throw Error(detail + ' This offset exceeds one frame. Export stopped to protect sync.')
    warnings.push(detail + ' Original audio retained. Verify sync in Resolve.')
  }
  return { origin, offsets, warnings }
}

// Packet order may differ from display order. Some MP4s use a 90 kHz
// clock but store only whole milliseconds (e.g. 0, 16, 33, 50 at 60 fps).
export function checkGrid(pts: string, timeBase: string, fps: ReturnType<typeof rate>, origin = 0) {
  const [a, b] = timeBase.split('/').map(Number)
  const ticks = (b * fps.den) / (a * fps.num)
  if (!Number.isFinite(ticks) || ticks < 1 || !Number.isSafeInteger(origin))
    throw Error('Unsupported time base or video origin')
  const ms = b / (1000 * a)
  let wholeMs = Number.isInteger(ms) && ms > 0 && ticks > ms * 2
  let minError = 0,
    maxError = 0
  const seen = new Set<number>()
  let next = 0
  for (const line of pts.matchAll(/^([^\r\n,]+).*$/gm)) {
    const stamp = Number(line[1]) - origin
    const index = Math.round(stamp / ticks)
    const error = stamp - index * ticks
    minError = Math.min(minError, error)
    maxError = Math.max(maxError, error)
    wholeMs &&= stamp % ms === 0
    // Accept a single consistent rounding phase, never cumulative drift.
    const rounded = wholeMs && maxError - minError < ms - 1e-6
    if (
      !Number.isSafeInteger(stamp) ||
      (!rounded && Math.max(maxError, -minError) > 0.500001) ||
      index < next ||
      seen.has(index)
    )
      throw Error('Variable frame rate or invalid video timestamps')
    seen.add(index)
    while (seen.delete(next)) next++
  }
  if (!next || seen.size) throw Error('Missing frames or unsupported video offset')
  return next
}

export function probe(file: string) {
  const raw = inspect(file)
  const videos = raw.streams.filter((s) => s.codec_type === 'video')
  const audio = raw.streams.filter((s) => s.codec_type === 'audio')
  if (videos.length !== 1) throw Error('Expected one video stream')
  const [v] = videos
  if (
    (v.sample_aspect_ratio && !['1:1', 'N/A'].includes(v.sample_aspect_ratio)) ||
    v.side_data_list?.some((s) => s.rotation) ||
    (v.field_order && !['progressive', 'unknown'].includes(v.field_order))
  )
    throw Error('Unsupported pixel aspect, rotation or interlacing')
  const fps = rate(v.r_frame_rate)
  const timing = streamTiming(v, audio, fps)
  if (v.start_pts === undefined) throw Error('Unknown video start timestamp on stream ' + v.index)
  const [n, d] = v.avg_frame_rate.split('/').map(Number)
  const frames = checkGrid(
    read(raw.path, '-select_streams', 'v:0', '-show_entries', 'packet=pts', '-of', 'csv=p=0'),
    v.time_base,
    fps,
    v.start_pts,
  )
  const duration = (frames * fps.den) / fps.num
  if (!(n > 0 && d > 0) || Math.abs((frames * d) / n - duration) > 0.001001)
    throw Error('Average video rate disagrees with the frame timestamps')
  if (
    (v.nb_frames && Number(v.nb_frames) !== frames) ||
    (v.duration && Math.abs(Number(v.duration) - duration) > 0.001)
  )
    throw Error('Video duration or frame count mismatch')
  for (const [i, s] of audio.entries()) {
    if (
      ![1, 2].includes(s.channels) ||
      !(Number(s.sample_rate) > 0) ||
      s.sample_rate !== audio[0].sample_rate
    )
      throw Error('Expected mono or stereo tracks with a common sample rate')
    const endDelta = timing.offsets[i].seconds + Number(s.duration) - duration
    if (s.duration && Math.abs(endDelta) > fps.den / fps.num + 1e-6)
      throw Error(
        `Audio stream ${s.index} ends ${Math.round(Math.abs(endDelta) * 1000)} ms ${endDelta < 0 ? 'before' : 'after'} video. Export stopped to protect sync.`,
      )
  }
  const timecode =
    v.tags?.timecode ??
    raw.format.tags?.timecode ??
    raw.streams.find((s) => s.codec_type === 'data' && s.tags?.timecode)?.tags?.timecode ??
    '00:00:00:00'
  return {
    ...raw,
    fps,
    frames,
    duration,
    timing,
    width: v.width,
    height: v.height,
    audio,
    timecode,
    timecodeFrame: timecodeFrames(timecode, fps),
    timelineStart: '00:00:00:00',
  }
}
export type Source = ReturnType<typeof probe>
