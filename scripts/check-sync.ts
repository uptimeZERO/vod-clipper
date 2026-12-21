import { spawn } from 'node:child_process'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { recording, pcm } from '../src/audio.ts'

// Compare independently sought windows to one uninterrupted decode. Retain
// only the three short reference slices in memory, even on an eight-hour VOD.
const source = recording(process.argv[2])
const index = Number(process.argv[3])
const times = [10000, Math.floor(source.durationMs / 2), source.durationMs - 10000]
if (source.durationMs < 30000) throw Error('Choose at least 30 seconds of footage')
const references = times.map(() => Buffer.alloc(32000))
const child = spawn(
  ffmpeg.path,
  [
    '-v',
    'error',
    '-copyts',
    '-i',
    source.path,
    '-map',
    '0:' + index,
    '-af',
    'asetpts=PTS-(' + source.origin + ')/TB,aresample=16000:async=1:first_pts=0',
    '-ac',
    '1',
    '-f',
    's16le',
    'pipe:1',
  ],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
)
const exit = new Promise((resolve) => child.on('close', resolve))
let offset = 0
for await (const data of child.stdout) {
  for (const [i, time] of times.entries()) {
    const start = time * 32
    const left = Math.max(start, offset)
    const right = Math.min(start + 32000, offset + data.length)
    if (right > left) data.copy(references[i], left - start, left - offset, right - offset)
  }
  offset += data.length
}
if ((await exit) !== 0) throw Error('Reference decode failed')
for (const [i, time] of times.entries()) {
  const actual = (await pcm(source, index, time - 1000, time + 2000)).subarray(32000, 64000)
  const ref = references[i]
  let energy = 0,
    error = 0
  for (let j = 0; j < 32000; j += 2) {
    const expected = ref.readInt16LE(j)
    energy += expected ** 2
    error += (actual.readInt16LE(j) - expected) ** 2
  }
  const relativeError = Math.sqrt(error / energy)
  console.log({ time, relativeError })
  if (!(relativeError < 0.01)) process.exitCode = 1
}
