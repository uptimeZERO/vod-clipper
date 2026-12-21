import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { dataDir, root } from './models.ts'

type Tool = 'ffmpeg' | 'ffprobe'
type Package = { resolved: string; integrity: string; version: string }
const require = createRequire(import.meta.url)
export function verifyDownload(bytes: Buffer, integrity: string) {
  if ('sha512-' + createHash('sha512').update(bytes).digest('base64') !== integrity)
    throw Error('Media tool download failed integrity verification.')
}

// Source builds use npm. Installed builds fetch the same locked packages on first use.
export function mediaTool(tool: Tool) {
  const manifest = join(root, 'media.json')
  if (!existsSync(manifest)) return require('@' + tool + '-installer/' + tool).path as string
  const pkg: Package = JSON.parse(readFileSync(manifest, 'utf8'))[tool]
  const dir = join(dataDir, '.local', 'media', tool + '-' + pkg.version)
  const exe = join(dir, tool + '.exe')
  if (existsSync(exe)) return exe
  mkdirSync(dir, { recursive: true })
  const temp = join(dir, randomUUID())
  mkdirSync(temp)
  const archive = join(temp, 'download.tgz')
  const extracted = join(temp, tool + '.exe')
  const options = { windowsHide: true, stdio: 'pipe' as const }
  try {
    execFileSync(
      'curl.exe',
      [
        '-q',
        '--fail',
        '--proto',
        '=https',
        '--retry',
        '2',
        '--max-time',
        '180',
        '-o',
        archive,
        pkg.resolved,
      ],
      options,
    )
    verifyDownload(readFileSync(archive), pkg.integrity)
    execFileSync(
      'tar.exe',
      ['-xf', archive, '-C', temp, '--strip-components', '1', 'package/' + tool + '.exe'],
      options,
    )
    if (!existsSync(exe)) renameSync(extracted, exe)
    return exe
  } catch {
    throw Error('Could not set up ' + tool + '. Check your internet connection and retry.')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
