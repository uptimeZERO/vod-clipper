import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test(
  'Windows packaging rejects partial signing settings and failed signatures',
  { skip: process.platform !== 'win32' },
  () => {
    const run = (script: string) =>
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `$ErrorActionPreference='Stop'; . ./scripts/sign-windows.ps1; $env:SIGNING_CERT_THUMBPRINT=''; $env:TIMESTAMP_URL=''; ${script}`,
        ],
        { encoding: 'utf8', stdio: 'pipe' },
      )
    assert.equal(run('Get-ReleaseSigner').trim(), '')
    assert.throws(
      () => run("$env:TIMESTAMP_URL='https://example.invalid'; Get-ReleaseSigner"),
      /Signing requires/,
    )
    assert.throws(
      () => run("$env:SIGNING_CERT_THUMBPRINT='0'*40; Get-ReleaseSigner"),
      /Signing requires/,
    )
    assert.throws(
      () =>
        run(
          "function Test-SignatureTool { $global:LASTEXITCODE=1 }; Protect-ReleaseExecutable Test-SignatureTool 'mock.exe'",
        ),
      /Signing failed/,
    )
  },
)

test(
  'Windows release hashing works without Get-FileHash',
  { skip: process.platform !== 'win32' },
  () => {
    const file = 'VOD Clipper.cmd'
    const expected = createHash('sha256').update(readFileSync(file)).digest('hex')
    const actual = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `$ErrorActionPreference='Stop'; function Get-FileHash { throw 'Unavailable' }; . ./scripts/sha256.ps1; Get-ReleaseSha256 '${file}'`,
      ],
      { encoding: 'utf8' },
    )
    assert.equal(actual.trim(), expected)
  },
)
