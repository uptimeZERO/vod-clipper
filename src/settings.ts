import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { dataDir } from './models.ts'
import { atomic } from './transcribe.ts'
import { defaults, preferences, type Preferences } from './preferences.ts'

const config = join(dataDir, '.local', 'analysis.json')
export function readSettings(path = config) {
  if (!existsSync(path) && path === config) return defaults()
  return preferences(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
}
export function writeSettings(value: Preferences) {
  const p = preferences(value)
  mkdirSync(dirname(config), { recursive: true })
  atomic(config, p)
  return p
}
