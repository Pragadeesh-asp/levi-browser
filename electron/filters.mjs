// Ad and tracker lists: where they come from, how they are read and how often they are renewed.
// The lists are the ones uBlock Origin uses. They are compiled in a process of their own
// (filter-worker.mjs), because reading 100,000 rules would freeze every window for seconds.
import { Env, evaluatePreprocessor } from './filter-env.mjs'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Script } from 'node:vm'

const ublock = 'https://ublockorigin.github.io/uAssets/filters'
export const filterLists = [
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/easyprivacy.txt',
  ...['filters', 'filters-general', 'filters-2020', 'filters-2021', 'filters-2022', 'filters-2023', 'filters-2024', 'filters-2025', 'filters-2026', 'quick-fixes', 'unbreak', 'privacy', 'resource-abuse', 'badware'].map(name => `${ublock}/${name}.txt`),
]
// The small scripts some rules name, such as the ones that take the ads out of a video page.
export const scriptletFile = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json'

/** Keeps the lines meant for a Chromium browser: lists hold parts for Firefox and phones too. */
export function forThisBrowser(text) {
  const env = new Env([['env_chromium', true], ['cap_user_stylesheet', true]]), open = []
  return text.split('\n').filter(raw => {
    const line = raw.trim()
    if (line.startsWith('!#if ')) { open.push(evaluatePreprocessor(line.slice(5), env)); return false }
    if (line === '!#else') { if (open.length) open.push(!open.pop()); return false }
    if (line === '!#endif') { open.pop(); return false }
    return open.every(Boolean)
  }).join('\n')
}

const ownStore = /^\s*if \(typeof scriptletGlobals === 'undefined'\) \{ var scriptletGlobals = \{\}; \};?/
const readable = new Map()
function canRun(script) {
  if (!readable.has(script)) {
    if (readable.size > 2000) readable.clear()
    let fine = true
    try { new Script(`(() => { ${script}\n })`) } catch { fine = false }
    readable.set(script, fine)
  }
  return readable.get(script)
}
/**
 * One script out of all those a page needs. They keep the browser's untouched functions in
 * `scriptletGlobals`, which has to be shared: with a store of its own, each script would take the
 * functions the one before it had already wrapped, and the work would double with every script.
 * On YouTube that froze the page for seconds. One that can't be read is left out, not all of them.
 */
export function pageScript(scripts) {
  const parts = [...new Set(scripts)].map(script => script.replace(ownStore, '')).filter(canRun)
  return parts.length ? `(() => { const scriptletGlobals = {};\n${parts.map(script => `(() => { try { ${script}\n } catch {} })();`).join('\n')}\n})()` : ''
}

/** host: { folder, fetch, agent, compile } — `compile` gets the texts and returns the engine's bytes. */
export function createFilterStore({ folder, fetch, agent, compile }) {
  const name = url => `${createHash('sha256').update(url).digest('hex').slice(0, 16)}.txt`
  const marksFile = join(folder, 'marks.json')
  let running = null

  async function download(url, marks, least) {
    const file = join(folder, name(url)), saved = await readFile(file, 'utf8').catch(() => null)
    const headers = { 'User-Agent': agent, ...(saved !== null && marks[url] ? { 'If-None-Match': marks[url] } : {}) }
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(90_000) })
    if (response.status === 304 && saved !== null) return { url, text: saved, changed: false }
    if (!response.ok) throw new Error(`${new URL(url).pathname.split('/').at(-1)} answered ${response.status}`)
    const text = await response.text()
    if (text.length < least || text.length > 20_000_000 || /^\s*</.test(text)) throw new Error('A list had an unexpected shape.')
    const changed = text !== saved
    if (changed) await writeFile(file, text)
    marks[url] = response.headers.get('etag') ?? undefined
    return { url, text, changed }
  }

  /** Renews the lists. Returns the new engine's bytes, or null when nothing changed. */
  async function refresh(needed) {
    await mkdir(folder, { recursive: true })
    const marks = JSON.parse(await readFile(marksFile, 'utf8').catch(() => '{}'))
    const results = await Promise.all([...filterLists, scriptletFile].map(url => download(url, marks, url === scriptletFile ? 1000 : 100)
      .catch(async error => ({ url, text: await readFile(join(folder, name(url)), 'utf8').catch(() => null), changed: false, failed: error.cause?.code ?? error.message }))))
    const failed = results.filter(item => item.failed), lists = results.filter(item => item.url !== scriptletFile && item.text !== null)
    // A list that is gone is left out; without the main one there is nothing worth using.
    if (!lists.some(item => item.url === filterLists[0])) throw new Error(`The ad lists could not be downloaded. (${failed[0]?.failed ?? 'no answer'})`)
    const bytes = needed || results.some(item => item.changed)
      ? await compile({ lists: lists.map(item => item.text), scriptlets: results.find(item => item.url === scriptletFile).text }) : null
    await writeFile(marksFile, JSON.stringify(marks))
    return { bytes, failed: failed.map(item => item.failed), complete: failed.length < 3 }
  }
  return { refresh: needed => running ??= refresh(needed).finally(() => { running = null }) }
}
