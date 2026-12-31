'use strict'
const fs = require('node:fs'),
  path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '../..')
const results = path.join(root, 'release/v040')
fs.mkdirSync(results, { recursive: true })
const handles = []
try {
  for (const name of ['stdout', 'stderr'])
    handles.push(fs.openSync(path.join(results, 'desktop-' + name + '.log'), 'a'))
  // A GUI process launched directly from PowerShell can outlive its pipes.
  // Give Chromium inherited files and wait for the actual application exit code.
  const result = spawnSync(
    path.join(root, 'node_modules/electron/dist/electron.exe'),
    [path.join(__dirname, 'desktop-qa.cjs'), ...process.argv.slice(2)],
    { cwd: root, windowsHide: true, stdio: ['ignore', ...handles], timeout: 170000 },
  )
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  for (const handle of handles) fs.closeSync(handle)
}
