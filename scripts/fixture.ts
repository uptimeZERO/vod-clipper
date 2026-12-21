import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const dir = resolve(process.argv[2] ?? 'jobs/demo')
mkdirSync(dir, { recursive: true })
const output = resolve(dir, 'Demo & café.mov')
const font = process.platform === 'win32' ? "fontfile='C\\:/Windows/Fonts/arial.ttf'" : 'font=Sans'
const video = [
  'testsrc2=size=1280x720:rate=30:duration=60',
  "drawbox=x=0:y=0:w=iw:h=70:color=white:t=fill:enable='eq(mod(n,30),0)'",
  'drawtext=' +
    font +
    ":text='FRAME %{n}':fontsize=88:fontcolor=white:box=1:boxcolor=black:x=(w-tw)/2:y=(h-th)/2",
].join(',')
execFileSync(
  ffmpeg.path,
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-n',
    '-f',
    'lavfi',
    '-i',
    video,
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=0.25*sin(2*PI*880*t)*lt(mod(t\\,1)\\,0.1):s=48000:d=60',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '29',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'pcm_s16le',
    '-ac',
    '2',
    '-timecode',
    '01:00:00:00',
    output,
  ],
  { stdio: 'inherit' },
)
console.log(output)
