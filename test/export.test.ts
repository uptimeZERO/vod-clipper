import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { checkGrid, probe, streamTiming } from '../src/probe.ts'
import { rate, timeline } from '../src/timing.ts'
import { exportXml } from '../src/xml.ts'

const parser = new XMLParser({ ignoreAttributes: false })
test('60 fps MP4 with a 16 ms video origin and millisecond-rounded PTS', () => {
  const fps = rate('60/1')
  const video = { index: 0, codec_type: 'video', start_time: '0.016000' }
  const audio = { index: 1, codec_type: 'audio', start_time: '0.000000' }
  const timing = streamTiming(video, [audio], fps)
  assert.equal(timing.offsets[0].seconds, -0.016)
  assert.match(timing.warnings[0], /16 ms before video/)
  const grid = (pts: string) => checkGrid(pts, '1/90000', fps, 1440)
  assert.equal(grid('1440\n5940\n2880\n4410\n10440\n7380\n8910'), 7)
  assert.throws(() => grid('1440\n2880\n5940'), /Missing/)
  assert.throws(() => grid('1440\n2880\n4500\n5940'), /Variable/)
  assert.throws(() => grid('1440\n2880\n4411'), /Variable/)
  assert.throws(() => streamTiming(video, [{ ...audio, start_time: '0.050' }], fps), /34 ms after/)
  assert.throws(() => streamTiming(video, [{ ...audio, start_time: undefined }], fps), /Unknown/)
  assert.deepEqual(
    streamTiming(video, [{ ...audio, start_time: video.start_time }], fps).warnings,
    [],
  )
})

test('real file with a shared non-zero origin keeps cuts relative to the first picture', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vodclip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'shifted.mov')
  execFileSync(ffmpeg.path, [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=160x90:rate=60:duration=1',
    '-f',
    'lavfi',
    '-i',
    'sine=d=1:r=48000',
    '-c:v',
    'libx264',
    '-c:a',
    'pcm_s16le',
    '-output_ts_offset',
    '2',
    file,
  ])
  const s = probe(file)
  assert.equal(s.timing.origin, 2)
  assert.equal(s.frames, 60)
  const seq = parser.parse(
    exportXml(s, timeline([{ id: 'a', startMs: 100, endMs: 500 }], s.fps, s.frames)),
  ).xmeml.sequence
  for (const track of [seq.media.video.track, seq.media.audio.track]) {
    assert.equal(track.clipitem.in, 6)
    assert.equal(track.clipitem.out, 30)
  }
})

test('timestamp grid accepts reordered packets and rejects gaps, duplicates and jitter', () => {
  const check = (stamps: string) => checkGrid(stamps, '1/3000', rate('30/1'))
  assert.equal(check('0\n200\n100'), 3)
  for (const bad of ['0\n101\n200', '0\n200', '0\n0', 'N/A', '100\n200'])
    assert.throws(() => check(bad))
})

test('real fixture to parsed xmeml and ranked lists, with full source and linked sound', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vodclip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync(process.execPath, ['scripts/fixture.ts', dir])
  const file = join(dir, 'Demo & café.mov')
  const hash = () => createHash('sha256').update(readFileSync(file)).digest('hex')
  const before = hash()
  // Sample the white bar and tone immediately before, on and after second 25.
  const decode = (...options: string[]) =>
    execFileSync(ffmpeg.path, [
      '-loglevel',
      'error',
      '-ss',
      '24.8',
      '-i',
      file,
      '-t',
      '0.4',
      ...options,
      'pipe:1',
    ])
  const pixels = decode(
    '-an',
    '-vf',
    'crop=20:20:100:20,scale=1:1',
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
  )
  assert.equal(pixels[6], 255)
  assert.ok(pixels[5] < 240 && pixels[7] < 240)
  const pcm = decode('-vn', '-ac', '1', '-f', 's16le')
  assert.ok(pcm.subarray(0, 19200).every((x) => x === 0))
  assert.ok(pcm.subarray(19200, 19220).some((x) => x !== 0))
  assert.ok(pcm.subarray(28800).every((x) => x === 0))
  const out = join(dir, 'review')
  const args = ['src/cli.ts', 'export', file, 'examples/ranges.json', out]
  execFileSync(process.execPath, args)
  const read = (name: string) => readFileSync(join(out, name), 'utf8')
  const xml = read('selects.xml')
  assert.equal(XMLValidator.validate(xml), true)
  const seq = parser.parse(xml).xmeml.sequence
  assert.equal(seq.duration, 420)
  assert.equal(seq.timecode.frame, 0)
  assert.deepEqual(seq.rate, { timebase: 30, ntsc: 'FALSE' })
  const video = seq.media.video.track.clipitem
  const media = video[0].file
  assert.equal(fileURLToPath(media.pathurl), file)
  assert.match(media.pathurl, /Demo%20%26%20caf%C3%A9.mov/)
  assert.equal(media.name, 'Demo & café.mov')
  assert.equal(media.duration, 1800)
  assert.equal(media.timecode.frame, 108000)
  assert.equal(media.media.audio.channelcount, 2)
  const audio = seq.media.audio.track
  assert.equal(audio.length, 2)
  for (const [i, expected] of [
    [360, 540, 0, 180],
    [1050, 1290, 180, 420],
  ].entries()) {
    const items = [video[i], audio[0].clipitem[i], audio[1].clipitem[i]]
    for (const [track, c] of items.entries()) {
      assert.deepEqual([c.in, c.out, c.start, c.end], expected)
      assert.equal(c.file['@_id'], media['@_id'])
      assert.equal(c.sourcetrack.trackindex, track || 1)
      assert.deepEqual(
        c.link.map((l: { linkclipref: string }) => l.linkclipref),
        items.map((x) => x['@_id']),
      )
    }
  }
  assert.equal(JSON.parse(read('source.json')).audio[0].channel_layout, 'stereo')
  assert.equal(JSON.parse(read('cuts.json'))[0].id, 'c002')
  assert.match(read('cuts.csv'), /\n1,c002,35000,43000,1050,1290,180,420,00:00:06:00/)
  assert.equal(spawnSync(process.execPath, args).status, 1)
  assert.equal(read('selects.xml'), xml)
  assert.equal(hash(), before)
})

test('59.94 fps with two mono streams and an unsupported delayed stream', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vodclip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function make(name: string, delay: string) {
    const file = join(dir, name)
    execFileSync(ffmpeg.path, [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=size=160x90:rate=60000/1001:duration=1',
      '-f',
      'lavfi',
      '-i',
      'sine=d=1.001',
      '-itsoffset',
      delay,
      '-f',
      'lavfi',
      '-i',
      'sine=d=1.001',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-c:a',
      'pcm_s16le',
      file,
    ])
    return file
  }
  const s = probe(make('two.mov', '0'))
  const cuts = timeline([{ id: 'a', startMs: 1, endMs: 500 }], s.fps, s.frames)
  const seq = parser.parse(exportXml(s, cuts)).xmeml.sequence
  assert.deepEqual(seq.rate, { timebase: 60, ntsc: 'TRUE' })
  assert.equal(seq.duration, 30)
  assert.equal(seq.media.audio.track.length, 2)
  assert.throws(() => probe(make('offset.mov', '0.5')), /offset/)
})
