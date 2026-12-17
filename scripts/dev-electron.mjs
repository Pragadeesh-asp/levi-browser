import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const viteScript = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js')
const electronBinary = require('electron')
const env = { ...process.env, LEVI_DATA_DIR: process.env.LEVI_DATA_DIR || resolve(root, '.local-test-data') }
await import('./build-page-preload.mjs')
const vite = spawn(process.execPath, [viteScript, '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { cwd: root, stdio: 'inherit', env })
let app

async function waitForVite() {
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error('Vite exited before becoming ready.')
    try { const response = await fetch('http://127.0.0.1:4173/'); if (response.ok) return } catch { /* Keep waiting. */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('Vite did not become ready within 45 seconds.')
}

try {
  await waitForVite()
  app = spawn(electronBinary, [root], { cwd: root, stdio: 'inherit', env })
  app.on('exit', code => { vite.kill(); process.exitCode = code ?? 0 })
  process.on('SIGINT', () => { app?.kill(); vite.kill() })
  process.on('SIGTERM', () => { app?.kill(); vite.kill() })
} catch (error) {
  vite.kill()
  console.error(error.message)
  process.exitCode = 1
}
