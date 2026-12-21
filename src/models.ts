import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export const root = fileURLToPath(new URL('../', import.meta.url))
export const dataDir = process.env.VOD_CLIPPER_DATA || root
export const models = {
  'tiny.en': '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f',
  'base.en': 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
  'small.en': 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d',
  'medium.en': 'cc37e93478338ec7700281a7ac30a10128929eb8f427dda2e865faa8f6da4356',
}
export type Model = keyof typeof models
export function modelPath(name: Model) {
  if (!Object.hasOwn(models, name)) throw Error('Unknown model')
  return join(dataDir, '.local', 'models', 'ggml-' + name + '.bin')
}
export async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file, { signal, highWaterMark: 4 * 1024 * 1024 }))
    hash.update(chunk)
  return hash.digest('hex')
}
export async function ensureModel(name: Model, signal: AbortSignal) {
  const dest = modelPath(name)
  if (existsSync(dest) && (await digest(dest, signal)) === models[name]) return dest
  mkdirSync(join(dataDir, '.local', 'models'), { recursive: true })
  const temp = dest + '.' + randomUUID() + '.part'
  try {
    await promisify(execFile)(
      'curl.exe',
      [
        '-q',
        '--fail',
        '--location',
        '--proto',
        '=https',
        '--silent',
        '--show-error',
        '--retry',
        '2',
        '-o',
        temp,
        'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-' + name + '.bin',
      ],
      { windowsHide: true, signal },
    )
    if ((await digest(temp, signal)) !== models[name]) throw Error('Model checksum failed')
    renameSync(temp, dest)
    return dest
  } finally {
    rmSync(temp, { force: true })
  }
}
