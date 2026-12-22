import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const [, , runtime, flavor] = process.argv
const read = (path: string) => readFileSync(path, 'utf8')
const notices = new Map<string, string[]>()
const components: string[] = []

function collect(name: string, folder: string) {
  const files = readdirSync(folder, { withFileTypes: true }).filter(
    (f) => f.isFile() && /^(licen[cs]e|copying|notice|copyright)([._-]|$)/i.test(f.name),
  )
  for (const file of files) {
    const text = read(join(folder, file.name)).trim()
    const names = notices.get(text) ?? []
    names.push(name + ' / ' + file.name)
    notices.set(text, names)
  }
  if (!files.length) throw Error('Missing notice for ' + name)
}

for (const name of ['react', 'react-dom', 'scheduler', 'lucide-react', '@tauri-apps/api']) {
  const folder = join('node_modules', name)
  const { version, license } = JSON.parse(read(join(folder, 'package.json')))
  components.push(name + ' ' + version + ' — ' + license)
  collect(name + ' ' + version, folder)
}

const registry = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'src')
const sources = readdirSync(registry).filter((name) => name.startsWith('index.crates.io-'))
const crates = new Set<string>()
for (const project of ['src-tauri', 'worker']) {
  const features =
    project === 'src-tauri'
      ? ['--features', 'installed']
      : flavor === 'nvidia'
        ? ['--features', 'cuda']
        : []
  const tree = execFileSync(
    'cargo',
    [
      'tree',
      '--locked',
      '--offline',
      '--manifest-path',
      project + '/Cargo.toml',
      ...features,
      '-e',
      'normal',
      '--prefix',
      'none',
      '--format',
      '{p}|{l}',
    ],
    { encoding: 'utf8' },
  )
  for (const line of tree.trim().split(/\r?\n/)) {
    const match = /^(\S+) v(\S+)(?: \(proc-macro\))?\|(.+)$/.exec(line.replace(/ \(\*\)$/, ''))
    if (!match) {
      if (!/^vod-(clipper|whisper) v/.test(line)) throw Error('Unexpected Cargo dependency entry')
      continue
    }
    const [, name, version, license] = match
    const id = name + '-' + version
    if (crates.has(id)) continue
    crates.add(id)
    const folder = sources.map((source) => join(registry, source, id)).find(existsSync)
    if (!folder) throw Error('Missing crate source ' + id)
    components.push(
      id + ' — ' + license + ' — https://static.crates.io/crates/' + name + '/' + id + '.crate',
    )
    // These crates omit the workspace licence file from their .crate archive.
    const shared: Record<string, string> = {
      'alloc-stdlib-0.3.0': 'alloc-no-stdlib-3.0.0',
      'selectors-0.41.0': 'cssparser-0.38.0',
      'whisper-rs-sys-0.15.0': 'whisper-rs-0.16.0',
    }
    if (
      ['webview2-com-0.39.1', 'webview2-com-macros-0.8.1', 'webview2-com-sys-0.39.1'].includes(id)
    ) {
      const text = read('notices/webview2-rs.txt').trim()
      notices.set(text, [...(notices.get(text) ?? []), id])
    } else {
      collect(id, shared[id] ? join(folder, '..', shared[id]) : folder)
    }
  }
}
writeFileSync(
  join(runtime, 'licenses', 'Third-party.txt'),
  [
    'VOD Clipper uses third-party components under their own terms. See also the adjacent licence files.',
    'The inventory includes build-time macros. Rust source archives are available at the listed URLs, including the MPL 2.0 components.',
    components.sort().join('\n'),
    ...Array.from(notices, ([body, names]) => names.sort().join('\n') + '\n\n' + body),
  ].join('\n\n'),
)
