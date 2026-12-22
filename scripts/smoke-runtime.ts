import { strict as assert } from 'node:assert'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import ffmpeg from '@ffmpeg-installer/ffmpeg'

const runtime = resolve(process.argv[2])
const data = mkdtempSync(join(tmpdir(), 'VOD Clipper test '))
try {
  const file = join(data, 'Demo & café.mov')
  execFileSync(ffmpeg.path, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=320x180:rate=30:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=2:sample_rate=48000',
    '-threads',
    '1',
    '-c:v',
    'libx264',
    '-c:a',
    'pcm_s16le',
    file,
  ])
  const out = join(data, 'selects')
  const env = {
    ...process.env,
    VOD_CLIPPER_DATA: data,
    PATH: join(process.env.SystemRoot!, 'System32'),
  }
  const request = (body: object) =>
    JSON.parse(
      execFileSync(join(runtime, 'node.exe'), [join(runtime, 'src/desktop.ts')], {
        cwd: data,
        env,
        encoding: 'utf8',
        input: JSON.stringify(body),
      }),
    )
  assert.equal(request({ file }).durationMs, 2000)
  request({ file, out })
  assert.match(readFileSync(join(out, 'selects.xml'), 'utf8'), /Demo%20%26%20caf%C3%A9.mov/)
  const prefs = request({ action: 'settings' })
  request({ action: 'settings', prefs })
  assert.equal(
    JSON.parse(readFileSync(join(data, '.local/analysis.json'), 'utf8')).provider,
    prefs.provider,
  )
  const cpu = spawnSync(join(runtime, 'worker/target/cpu/release/vod-whisper.exe'), [], {
    encoding: 'utf8',
    cwd: data,
    env,
  })
  assert.match(cpu.stderr, /Expected a model path/)
  console.log('Standalone runtime export, settings and CPU worker passed.')
  // Exercise the audio download, decoder and native inference without a paid API.
  const model = '.local/models/ggml-base.en.bin'
  const localModel = existsSync(model)
  if (localModel) {
    mkdirSync(join(data, '.local/models'), { recursive: true })
    copyFileSync(model, join(data, model))
  }
  const cuda = process.argv.includes('--cuda')
  const result = JSON.parse(
    execFileSync(
      join(runtime, 'node.exe'),
      [
        join(runtime, 'src/cli.ts'),
        'benchmark',
        file,
        '--model',
        localModel ? 'base.en' : 'tiny.en',
        ...(cuda ? [] : ['--cpu']),
      ],
      { cwd: data, env, encoding: 'utf8' },
    ),
  )
  assert.equal(result.device, cuda ? 'cuda' : 'cpu', JSON.stringify(result.warnings))
  assert.equal(result.totalMs, 2000)
  console.log('Packaged media tools and local speech inference passed.')
} finally {
  rmSync(data, { recursive: true, force: true })
}
