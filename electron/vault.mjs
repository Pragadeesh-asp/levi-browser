// Decisions about saved passwords, without windows or files, so they can be tested on their own.
import { randomInt, randomUUID } from 'node:crypto'

const limits = { username: 500, password: 2000, note: 5000, name: 200 }
const text = (value, max) => String(value ?? '').slice(0, max)

/** The site a password belongs to: scheme, host and port. Null for anything that isn't a website. */
export function siteOrigin(raw) {
  const value = String(raw ?? '').trim()
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) && !/^[^/:]+:\d+(\/|$)/.test(value) ? value : `https://${value}`)
    return /^https?:$/.test(url.protocol) && url.hostname ? url.origin : null
  } catch { return null }
}
export const siteName = origin => { try { return new URL(origin).host.replace(/^www\./, '') } catch { return '' } }

/** May a password saved for one address go to this page? Only the same host; "www." makes no difference. */
export function fitsSite(saved, page) {
  try {
    const a = new URL(saved), b = new URL(page)
    if (!/^https?:$/.test(b.protocol) || siteName(a.origin) !== siteName(b.origin)) return false
    return a.protocol === b.protocol || (a.protocol === 'http:' && b.protocol === 'https:') // Never from https down to http.
  } catch { return false }
}

export function cleanEntry(raw, now = Date.now()) {
  const origin = siteOrigin(raw?.origin), password = text(raw?.password, limits.password)
  if (!origin || !password) return null
  const time = value => Number.isFinite(value) ? value : now
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : randomUUID(), origin, username: text(raw.username, limits.username).trim(), password,
    note: text(raw.note, limits.note), created: time(raw.created), changed: time(raw.changed), used: Number.isFinite(raw.used) ? raw.used : 0,
  }
}
export function cleanVault(raw) {
  return {
    entries: (Array.isArray(raw?.entries) ? raw.entries : []).map(entry => cleanEntry(entry)).filter(Boolean),
    never: (Array.isArray(raw?.never) ? raw.never : []).map(siteOrigin).filter(Boolean),
    made: (Array.isArray(raw?.made) ? raw.made : []).filter(item => item?.password && item.origin && Date.now() - item.at < 30 * 86_400_000).slice(0, 20),
    gate: raw?.gate?.salt && raw.gate.hash ? { salt: String(raw.gate.salt), hash: String(raw.gate.hash) } : null,
    offer: raw?.offer !== false, askFill: raw?.askFill === true,
  }
}

export function loginsFor(entries, page) {
  return entries.filter(entry => fitsSite(entry.origin, page)).sort((a, b) => b.used - a.used || a.username.localeCompare(b.username))
}

/** What to do with a login that was just typed: nothing, save it, or update the saved one. */
export function weigh(entries, login) {
  const own = loginsFor(entries, login.origin), same = own.find(entry => entry.username.toLowerCase() === login.username.toLowerCase())
  if (same) return { what: same.password === login.password ? 'known' : 'update', entry: same }
  if (!login.username && own.some(entry => entry.password === login.password)) return { what: 'known', entry: own.find(entry => entry.password === login.password) }
  if (!login.username && own.length === 1) return { what: 'update', entry: own[0] }
  return { what: 'save', entry: null }
}

const common = new Set('password passwort passw0rd 123456 12345678 123456789 1234567890 qwerty qwertyuiop qwerty123 abc123 iloveyou admin welcome letmein monkey dragon football baseball sunshine princess master login hello freedom whatever trustno1 starwars secret superman batman shadow michael jordan ashley zaq12wsx 1q2w3e4r 1qaz2wsx asdfghjkl zxcvbnm changeme default india123 krishna ganesh computer internet samsung google facebook pokemon naruto cricket'.split(' '))
export function isWeak(password, { username = '', origin = '' } = {}) {
  const low = password.toLowerCase(), spell = value => value.replace(/@/g, 'a').replace(/0/g, 'o').replace(/[1!]/g, 'i').replace(/3/g, 'e').replace(/[$5]/g, 's')
  const core = value => value.replace(/^[^a-z]+|[^a-z]+$/g, '')
  if (password.length < 8 || new Set(low).size < 5) return true
  if ([low, spell(low), core(low), spell(core(low)), core(spell(low))].some(word => common.has(word))) return true
  let rest = low
  for (const known of [username.toLowerCase().split('@')[0], siteName(origin).split('.')[0]]) if (known.length > 3) rest = rest.replaceAll(known, '')
  // Runs such as abcdef or 876543 add next to nothing.
  rest = rest.replace(/./g, (char, at) => at > 1 && rest.charCodeAt(at) - rest.charCodeAt(at - 1) === rest.charCodeAt(at - 1) - rest.charCodeAt(at - 2) && Math.abs(rest.charCodeAt(at) - rest.charCodeAt(at - 1)) <= 1 ? '' : char)
  const pool = (/[a-z]/.test(password) ? 26 : 0) + (/[A-Z]/.test(password) ? 26 : 0) + (/\d/.test(password) ? 10 : 0) + (/[^a-zA-Z\d]/.test(password) ? 30 : 0)
  return rest.length * Math.log2(pool || 1) < 50
}
/** id → { weak, reused }, where reused counts the other sites with the same password. */
export function health(entries) {
  const sites = new Map()
  for (const { password, origin } of entries) sites.set(password, (sites.get(password) ?? new Set()).add(siteName(origin)))
  return new Map(entries.map(entry => [entry.id, { weak: isWeak(entry.password, entry), reused: sites.get(entry.password).size - 1 }]))
}

/** A random password without letters that look alike. Every kind asked for appears at least once. */
export function makePassword({ length = 20, symbols = true } = {}) {
  const kinds = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', ...(symbols ? ['-_.!*#@+='] : [])]
  const size = Math.max(8, Math.min(64, Math.round(length) || 20)), all = kinds.join('')
  for (;;) {
    const made = Array.from({ length: size }, () => all[randomInt(all.length)]).join('')
    if (kinds.every(kind => [...kind].some(char => made.includes(char)))) return made
  }
}

/* ---------- Files from other browsers and password managers ---------- */
export function parseCsv(source) {
  const rows = []; let row = [], cell = '', quoted = false
  const input = String(source).replace(/^\uFEFF/, '')
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (quoted) { if (char !== '"') cell += char; else if (input[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n' || char === '\r') { if (char === '\r' && input[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += char
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(item => item.some(Boolean))
}
const columns = {
  origin: ['url', 'login_uri', 'website', 'web site', 'uri'], username: ['username', 'login_username', 'user name', 'login'],
  password: ['password', 'login_password'], note: ['note', 'notes', 'extra'],
}
/** { entries, skipped }: skipped counts rows without a website or a password, such as Android apps. */
export function readExport(source) {
  const [head, ...rows] = parseCsv(source), names = (head ?? []).map(name => name.trim().toLowerCase())
  const at = Object.fromEntries(Object.entries(columns).map(([key, options]) => [key, names.findIndex(name => options.includes(name))]))
  if (at.origin < 0 || at.password < 0) throw new Error('This file has no “url” and “password” columns. Choose the CSV file your browser exported.')
  if (rows.length > 20_000) throw new Error('This file has too many rows.')
  const entries = rows.map(row => cleanEntry({ origin: row[at.origin]?.split(/,\s*(?=https?:)/)[0], username: row[at.username], password: row[at.password], note: row[at.note] })).filter(Boolean)
  return { entries, skipped: rows.length - entries.length }
}
/** Adds what is new. A different password for a saved login only replaces it when asked. */
export function mergeEntries(current, incoming, replace = false) {
  const entries = [...current], result = { added: 0, same: 0, different: 0 }, now = Date.now()
  const key = entry => `${entry.origin}\n${entry.username.toLowerCase()}`, places = new Map(entries.map((entry, at) => [key(entry), at]))
  for (const entry of incoming) {
    const at = places.get(key(entry))
    if (at === undefined) { places.set(key(entry), entries.length); entries.push(entry); result.added++ }
    else if (entries[at].password === entry.password) result.same++
    else { result.different++; if (replace) entries[at] = { ...entries[at], password: entry.password, changed: now } }
  }
  return { entries, ...result }
}
export function toCsv(entries) {
  const cell = value => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
  return ['name,url,username,password,note', ...entries.map(entry => [siteName(entry.origin), `${entry.origin}/`, entry.username, entry.password, entry.note].map(cell).join(','))].join('\r\n')
}
