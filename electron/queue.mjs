// What LEVI Browser and LEVI Command Center share when both are installed, and what either keeps
// for itself when it is alone: the list of prompts that wait, and the Claude limits that were seen.
// Both are plain files on this computer. This file only reads and changes them; it knows nothing
// about windows or pages.
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writeJsonAtomic } from './core.mjs'

export { limitNotice, resetTime, usageMeters } from './limits.mjs'

export const promptsName = 'prompts.json', limitsName = 'usage-limits.json', browserName = 'browser.json'
const lockName = 'prompts.lock', staleLock = 8000
export const maxPrompts = 200, maxText = 20_000
const keptSent = 20
// Claude counts in windows of five hours, so a limit without a time is forgotten after that.
export const limitAge = 5 * 3600
const idPattern = /^[a-z0-9-]{8,64}$/, spacePattern = /^[a-z0-9-]{1,80}$/

/* ---------- Prompts ---------- */
const whole = value => Number.isSafeInteger(value) && value >= 0 ? value : 0
function cleanPrompt(row) {
  if (!row || typeof row !== 'object' || typeof row.text !== 'string' || !row.text.trim() || !idPattern.test(row.id ?? '')) return null
  return {
    id: row.id, text: row.text.slice(0, maxText), spaceId: spacePattern.test(row.spaceId ?? '') ? row.spaceId : null,
    state: ['waiting', 'opened', 'sent'].includes(row.state) ? row.state : 'waiting',
    createdAtUnix: whole(row.createdAtUnix), changedAtUnix: whole(row.changedAtUnix),
  }
}
export async function readPrompts(folder) {
  let text
  try { text = await readFile(join(folder, promptsName), 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return []
    throw new Error('The list of prompts could not be read. Try again.')
  }
  let found
  try { found = JSON.parse(text) } catch { throw Object.assign(new Error('The list of prompts is damaged.'), { damaged: true }) }
  if (found?.schema !== 1 || !Array.isArray(found.prompts)) throw new Error('The list of prompts was made by a newer LEVI app. Update LEVI Browser.')
  return found.prompts.map(cleanPrompt).filter(Boolean)
}

/** One app changes the list at a time. A lock that an app left behind when it crashed does not count. */
async function locked(folder, work) {
  await mkdir(folder, { recursive: true })
  const file = join(folder, lockName)
  for (let attempt = 0; ; attempt++) {
    try { await (await open(file, 'wx')).close(); break }
    catch (error) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt > 60) throw new Error('The list of prompts is in use. Try again.')
      const age = await stat(file).then(info => Date.now() - info.mtimeMs, () => 0)
      if (age > staleLock) await rm(file, { force: true }).catch(() => undefined)
      else await new Promise(done => setTimeout(done, 40))
    }
  }
  try { return await work() } finally { await rm(file, { force: true, maxRetries: 4, retryDelay: 40 }).catch(() => undefined) }
}
let line = Promise.resolve()
/** Reads, changes and saves the list as one step. `change` gets the rows and returns the new ones. */
export function changePrompts(folder, change) {
  const run = line.then(() => locked(folder, async () => {
    const rows = await readPrompts(folder).catch(async error => {
      if (!error.damaged) throw error
      // Nothing is thrown away: the damaged file stays beside the new one.
      await rename(join(folder, promptsName), join(folder, `prompts.damaged-${Date.now()}.json`))
      return []
    })
    const next = change(rows)
    const sent = next.filter(row => row.state === 'sent').sort((a, b) => b.changedAtUnix - a.changedAtUnix).slice(0, keptSent)
    const kept = next.filter(row => row.state !== 'sent' || sent.includes(row))
    await writeJsonAtomic(join(folder, promptsName), { schema: 1, prompts: kept })
    return kept
  }))
  line = run.catch(() => undefined)
  return run
}

const now = () => Math.floor(Date.now() / 1000)
export function promptText(raw) {
  const text = [...String(raw ?? '').replace(/\r\n?/g, '\n')].filter(char => { const code = char.codePointAt(0); return code === 9 || code === 10 || code > 31 && code !== 127 }).join('').trim()
  if (!text) throw new Error('Write the prompt first.')
  if (text.length > maxText) throw new Error(`A prompt can have ${maxText.toLocaleString('en')} characters at most.`)
  return text
}
export const spaceChoice = raw => spacePattern.test(raw ?? '') ? raw : null
const found = (rows, id) => rows.find(row => row.id === id) ?? (() => { throw new Error('That prompt is no longer in the list.') })()
export const edits = {
  add: (text, spaceId) => rows => {
    if (rows.filter(row => row.state !== 'sent').length >= maxPrompts) throw new Error(`The list holds ${maxPrompts} prompts. Delete some first.`)
    return [...rows, { id: randomUUID(), text: promptText(text), spaceId: spaceChoice(spaceId), state: 'waiting', createdAtUnix: now(), changedAtUnix: now() }]
  },
  edit: (id, text, spaceId) => rows => { Object.assign(found(rows, id), { text: promptText(text), spaceId: spaceChoice(spaceId), changedAtUnix: now() }); return rows },
  state: (id, state) => rows => { const row = rows.find(item => item.id === id); if (row) Object.assign(row, { state, changedAtUnix: now() }); return rows },
  remove: id => rows => rows.filter(row => row.id !== id),
  /** Moves a prompt past the next one that still waits, so sent ones in between don't count as a step. */
  move: (id, step) => rows => {
    const open = rows.filter(row => row.state !== 'sent'), at = open.findIndex(row => row.id === id), to = at + Math.sign(step)
    if (at < 0 || !step || !open[to]) return rows
    const a = rows.indexOf(open[at]), b = rows.indexOf(open[to]);
    [rows[a], rows[b]] = [rows[b], rows[a]]
    return rows
  },
}
/** The next prompt for a Space: its own, or one that may go to any. */
export const nextPrompt = (rows, spaceId) => rows.find(row => row.state === 'waiting' && (!row.spaceId || row.spaceId === spaceId)) ?? null

/* ---------- Limits ---------- */
const cleanMeter = row => typeof row?.name === 'string' && Number.isFinite(row.used) ? { name: row.name.slice(0, 60), used: Math.min(100, Math.max(0, Math.round(row.used))), resetAtUnix: whole(row.resetAtUnix) || null } : null
/** What was seen before the app was closed still counts. */
export async function readLimits(folder) {
  let saved
  try { saved = JSON.parse(await readFile(join(folder, limitsName), 'utf8')) } catch { return { signals: [], usage: [] } }
  if (saved?.schema !== 1) return { signals: [], usage: [] }
  const rows = value => (Array.isArray(value) ? value : []).filter(row => row && spacePattern.test(row.spaceId ?? '')).slice(0, 100)
  const base = row => ({ spaceId: row.spaceId, spaceName: String(row.spaceName ?? row.spaceId).slice(0, 80), seenAtUnix: whole(row.seenAtUnix) })
  return {
    signals: rows(saved.signals).filter(row => typeof row.message === 'string').map(row => ({ ...base(row), message: row.message.slice(0, 200), resetAtUnix: whole(row.resetAtUnix) || null })),
    usage: rows(saved.usage).map(row => ({ ...base(row), meters: (Array.isArray(row.meters) ? row.meters : []).map(cleanMeter).filter(Boolean).slice(0, 8) })),
  }
}
export const writeLimits = (folder, { signals, usage }) => writeJsonAtomic(join(folder, limitsName), { schema: 1, signals, usage })
export const limitOver = (signal, at = now()) => at >= (signal.resetAtUnix ?? signal.seenAtUnix + limitAge)

/* ---------- Finding the other apps ---------- */
export function browserCard({ version, executable, profiles }) {
  return {
    schema: 1, app: 'browser', name: 'LEVI Browser', version, executable, updatedAtUnix: now(),
    launch: { space: '--space', open: '--open', prompt: '--prompt' },
    spaces: profiles.map(({ id, name, avatar, accent }) => ({ id, name, avatar, accent })),
  }
}
/** Where LEVI Command Center is, or null when it is not on this computer. */
export async function commandCenter(folder) {
  try {
    const card = JSON.parse(await readFile(join(folder, 'command-center.json'), 'utf8'))
    if (card?.schema !== 1 || card.app !== 'command-center' || typeof card.executable !== 'string') return null
    if (!/[\\/][^\\/]*levi[^\\/]*command[^\\/]*$/i.test(card.executable) || !(await stat(card.executable)).isFile()) return null
    return { version: String(card.version ?? '').slice(0, 20), executable: card.executable }
  } catch { return null }
}
