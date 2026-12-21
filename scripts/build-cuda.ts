import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

export function selectTargets(devices: string, compiler: string, override?: string) {
  const supported = new Set(
    compiler
      .split(/\s+/)
      .filter((s) => /^compute_\d+$/.test(s))
      .map((s) => s.slice(8)),
  )
  if (override) {
    const requested = override.split(';')
    if (requested.some((t) => !supported.has(t)))
      throw Error(
        'Use numeric CMAKE_CUDA_ARCHITECTURES supported by nvcc, separated by semicolons.',
      )
    return [...new Set(requested)]
  }
  const caps = devices
    .trim()
    .split(/\r?\n/)
    .map((s) => s.trim())
  if (!caps.every((s) => /^\d+\.\d$/.test(s))) return []
  const targets = [...new Set(caps.map((s) => s.replace('.', '')))]
  // Let ggml choose its broad compatibility build for unknown architectures.
  return targets.every((t) => supported.has(t)) ? targets.sort((a, b) => Number(a) - Number(b)) : []
}

if (import.meta.main) {
  let devices = ''
  try {
    devices = execFileSync('nvidia-smi', ['--query-gpu=compute_cap', '--format=csv,noheader'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    /* Older drivers may not report compute capability. */
  }
  const compiler = execFileSync('nvcc', ['--list-gpu-arch'], { encoding: 'utf8' })
  const targets = selectTargets(devices, compiler, process.env.CMAKE_CUDA_ARCHITECTURES)
  const env = { ...process.env }
  if (targets.length) {
    env.CMAKE_CUDA_ARCHITECTURES = targets.join(';')
    console.log('CUDA architectures:', env.CMAKE_CUDA_ARCHITECTURES)
  } else {
    delete env.CMAKE_CUDA_ARCHITECTURES
    console.warn(
      'No exact NVIDIA target detected. Using the broader whisper.cpp build. This may take longer.',
    )
  }
  // Keep CMake and Cargo caches separate on GPU upgrades and cross-builds.
  const build = join('worker', 'target', 'cuda-' + (targets.join('-') || 'portable'))
  execFileSync(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--manifest-path',
      'worker/Cargo.toml',
      '--target-dir',
      build,
      '--features',
      'cuda',
    ],
    { stdio: 'inherit', env },
  )
  const dest = join('worker', 'target', 'cuda', 'release')
  mkdirSync(dest, { recursive: true })
  const exe = join(dest, 'vod-whisper.exe')
  copyFileSync(join(build, 'release', 'vod-whisper.exe'), exe + '.new')
  renameSync(exe + '.new', exe)
}
