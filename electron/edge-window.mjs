// A window for the few services that turn LEVI down (Google sign-in, protected video). It is a real
// Microsoft Edge window without tabs, started with a folder that belongs to one Space. Signing in
// there lasts, and each Space keeps its own account, apart from the person's everyday Edge.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

const places = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
export function findEdge(env = process.env, exists = existsSync) {
  return places.map(name => env[name] && join(env[name], 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(file => file && exists(file)) ?? null
}
export const edgeFolder = spaceFolder => join(spaceFolder, 'edge-window')
/** `url` must already be a checked web address. */
export function edgeArguments(spaceFolder, url, isPrivate) {
  return [`--user-data-dir=${edgeFolder(spaceFolder)}`, '--no-first-run', '--no-default-browser-check', ...(isPrivate ? ['--inprivate'] : []), `--app=${url}`]
}
export async function openEdgeWindow(spaceFolder, url, isPrivate = false) {
  const edge = findEdge()
  if (!edge) throw new Error('Microsoft Edge isn’t installed on this PC.')
  await mkdir(edgeFolder(spaceFolder), { recursive: true })
  await new Promise((done, fail) => {
    const child = spawn(edge, edgeArguments(spaceFolder, url, isPrivate), { detached: true, stdio: 'ignore' })
    child.once('error', fail); child.once('spawn', () => { child.unref(); done() })
  })
}
export async function forgetEdgeWindow(spaceFolder) {
  if (!existsSync(edgeFolder(spaceFolder))) return
  try { await rm(edgeFolder(spaceFolder), { recursive: true, force: true, maxRetries: 3 }) }
  catch { throw new Error('Close this Space’s Google and video windows first, then clear again.') }
}
/** Where Google was going to send the person after signing in. */
export function afterGoogle(raw) {
  try {
    const next = new URL(new URL(raw).searchParams.get('continue') ?? '')
    return next.protocol === 'https:' && /(^|\.)(google\.com|youtube\.com)$/.test(next.hostname) ? next.href : 'https://www.google.com/'
  } catch { return 'https://www.google.com/' }
}
