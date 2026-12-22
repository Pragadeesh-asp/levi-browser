import { getDomain, parse } from 'tldts'
import { isIP } from 'node:net'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const DEFAULT_SEARCH = 'https://www.google.com/search?q={query}'
const UNSAFE_SCHEMES = new Set(['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'view-source', 'chrome', 'edge', 'ftp', 'mailto', 'tel', 'ws', 'wss'])

export function validProfileId(id) { return typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id) }

export function searchUrl(query, searchTemplate = DEFAULT_SEARCH) {
  let templateText = searchTemplate
  if (typeof templateText !== 'string') throw new Error('The selected search engine is not a safe HTTPS search URL.')
  if (!templateText.trim()) templateText = DEFAULT_SEARCH
  let template
  try {
    if (!templateText.includes('{query}')) throw new Error()
    template = new URL(templateText.split('{query}').join('levi'))
    if (template.protocol !== 'https:' || !template.hostname || template.username || template.password) throw new Error()
  } catch { throw new Error('The selected search engine is not a safe HTTPS search URL.') }
  try { return new URL(templateText.split('{query}').join(encodeURIComponent(query))).href }
  catch { throw new Error('The selected search engine is not a safe HTTPS search URL.') }
}

function validPort(port) {
  if (port === undefined) return true
  const number = Number(port)
  return Number.isInteger(number) && number >= 1 && number <= 65535
}

function directWebUrl(raw) {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || (url.port && !validPort(url.port))) return null
    return url.href
  } catch { return null }
}

function schemelessWebUrl(raw) {
  const cut = raw.search(/[/?#]/)
  const authority = cut < 0 ? raw : raw.slice(0, cut)
  const suffix = cut < 0 ? '' : raw.slice(cut)
  if (!authority || authority.includes('@')) return null

  let host
  let port
  const ipv6 = authority.match(/^\[([^\]]+)\](?::(\d+))?$/)
  if (ipv6) {
    if (isIP(ipv6[1]) !== 6) return null
    host = ipv6[1]
    port = ipv6[2]
  } else {
    const hostPort = authority.match(/^([^:]+)(?::(\d+))?$/)
    if (!hostPort) return null
    host = hostPort[1]
    port = hostPort[2]
  }
  if (!validPort(port)) return null

  const normalizedHost = host.toLowerCase().replace(/\.$/, '')
  const ipVersion = isIP(normalizedHost)
  const isLocalhost = normalizedHost === 'localhost' || normalizedHost.endsWith('.localhost')
  const publicDomain = !ipVersion && !isLocalhost && normalizedHost.includes('.') && parse(normalizedHost).isIcann === true
  if (!ipVersion && !isLocalhost && !publicDomain) return null

  const protocol = ipVersion || isLocalhost ? 'http:' : 'https:'
  try {
    const url = new URL(`${protocol}//${authority}${suffix}`)
    if (!url.hostname || url.username || url.password || (url.port && !validPort(url.port))) return null
    return url.href
  } catch { return null }
}

export function resolveAddressWithIntent(input, searchTemplate = DEFAULT_SEARCH) {
  const raw = String(input ?? '').trim()
  if (!raw || raw.length > 8192 || [...raw].some(char => {
    const code = char.codePointAt(0) ?? 0
    return code <= 31 || code === 127
  })) throw new Error('Enter a valid web address or search.')

  if (/^https?:/i.test(raw)) {
    const target = directWebUrl(raw)
    if (target) return { url: target, intent: 'website' }
    throw new Error('Enter a valid HTTP or HTTPS website address without a username or password.')
  }

  const scheme = raw.match(/^([a-z][a-z\d+.-]*):/i)?.[1]?.toLowerCase()
  const numericHostPort = /^[a-z][a-z\d+.-]*:\d+(?:[/?#]|$)/i.test(raw)
  if (scheme && !numericHostPort && (UNSAFE_SCHEMES.has(scheme) || raw.slice(scheme.length + 1).startsWith('//'))) {
    throw new Error('Only HTTP and HTTPS website addresses are allowed.')
  }

  if (!/\s/.test(raw)) {
    const target = schemelessWebUrl(raw)
    if (target) return { url: target, intent: 'website' }
  }
  return { url: searchUrl(raw, searchTemplate), intent: 'search' }
}

export function resolveAddress(input, searchTemplate = DEFAULT_SEARCH) {
  return resolveAddressWithIntent(input, searchTemplate).url
}

export function safeHttpUrl(raw) {
  try {
    const url = new URL(String(raw))
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function hostnameOf(raw) {
  try { return new URL(raw).hostname.toLowerCase() } catch { return '' }
}

// Refused, reset, closed, timed out, empty or not speaking HTTPS at all. Not a bad certificate:
// that site does offer HTTPS, and something is wrong with it.
const noHttps = new Set([-7, -100, -101, -102, -104, -107, -113, -118, -324])
export function canTryHttp(errorCode) { return noHttps.has(Number(errorCode)) }

export function describeNavigationError(errorCode, description, rawUrl) {
  if (/^file:/i.test(rawUrl)) return 'LEVI couldn’t open this file. It may have been moved, renamed or deleted.'
  const host = hostnameOf(rawUrl) || 'the site'
  const detail = String(description ?? '').match(/ERR_[A-Z0-9_]+/)?.[0]
  const code = Number(errorCode)
  let message
  if (code === -105) message = `LEVI couldn't find ${host}. Check the address and your internet or DNS connection.`
  else if (code === -106 || code === -102) message = `LEVI couldn't connect to ${host}. Check your internet connection or try again later.`
  else if (code === -118) message = `The connection to ${host} timed out. Check your connection or try again later.`
  else if (code === -101) message = `The connection to ${host} was interrupted. Check your connection and try again.`
  else if (code <= -200 && code >= -217) message = `LEVI blocked ${host} because its security certificate could not be verified. Check the device date and time or the site's certificate.`
  else if (code === -310) message = `${host} keeps sending LEVI in circles. Clearing this site's cookies in the Privacy Center may help.`
  else if (code === -324) message = `${host} closed the connection without sending a page. Try again later.`
  else if (code === -400) message = 'This page answered a form and LEVI no longer has a copy. Go back and send the form again.'
  else if (code === -3) message = `Navigation to ${host} stopped before the page finished loading.`
  else message = `LEVI couldn't load ${host}. Check your internet connection or try again later.`
  return detail ? `${message} (${detail})` : `${message} (network error ${Number.isFinite(code) ? code : 'unknown'})`
}

export function sameSite(source, target) {
  const a = hostnameOf(source), b = hostnameOf(target)
  if (!a || !b) return false
  return (getDomain(a) || a) === (getDomain(b) || b)
}

/** The registrable site of an address: https://mail.example.co.uk/x -> example.co.uk. */
export function siteOf(raw) {
  const host = hostnameOf(raw)
  return host ? getDomain(host) || host : ''
}

/** Whether a background tab may sleep. Unsaved text and floating videos are checked in the page. */
// Auto retains a recent working set across all windows. Fixed timers bypass this policy.
export function sleepDelay(minutes, rank, freeBytes, totalBytes, excess = false) {
  if (minutes !== -1) return minutes
  // Outside the recent working set in a large Space, release burst tabs promptly.
  if (excess) return 5 / 60
  const low = freeBytes < Math.min(totalBytes * 0.15, 2 * 1024 ** 3)
  if (low && rank >= 8) return 0.25
  if (rank >= 16) return 1
  return 5
}

export function canSleep(tab, { now, minutes, force = false }) {
  if (tab.active || tab.sleeping || tab.loading || tab.error) return false
  // A page that answered a form can't be loaded again without sending the form twice.
  if (!safeHttpUrl(tab.url) || tab.method !== 'GET') return false
  if (tab.audible || tab.usesMedia || tab.keepAwake) return false
  return force || (minutes > 0 && now - tab.lastActiveAt >= minutes * 60_000)
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return fallback }
}

// Work on one file runs one step at a time. Overlapping saves used to lose entries, and on
// Windows two renames onto the same file fail with EPERM.
const fileQueues = new Map()
function queueFile(file, work) {
  const key = resolve(file)
  const run = (fileQueues.get(key) ?? Promise.resolve()).then(work, work)
  const settled = run.catch(() => undefined).then(() => { if (fileQueues.get(key) === settled) fileQueues.delete(key) })
  fileQueues.set(key, settled)
  return run
}

/** Waits until everything being saved is on disk, so quitting can't cut a save short. */
export async function filesSaved(limit = 5000) {
  const end = Date.now() + limit
  while (fileQueues.size && Date.now() < end) await Promise.race([Promise.all(fileQueues.values()), new Promise(done => setTimeout(done, end - Date.now()))])
}
/** Removes half-written copies an earlier crash or power cut left in a folder. */
export async function clearLeftovers(directory) {
  for (const name of await readdir(directory).catch(() => [])) if (/\.json\.\d+\.\d+\.\d+\.tmp$/.test(name)) await rm(join(directory, name), { force: true }).catch(() => undefined)
}

let tempCounter = 0
async function replaceFile(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.${tempCounter++}.tmp`
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  for (let attempt = 0; ; attempt++) {
    try { await rename(temp, file); return }
    catch (error) {
      // Antivirus and indexers hold a new file open for a moment.
      if (attempt >= 6 || !['EPERM', 'EACCES', 'EBUSY', 'UNKNOWN'].includes(error?.code)) { await rm(temp, { force: true }); throw error }
      await new Promise(done => setTimeout(done, 25 * 2 ** attempt))
    }
  }
}

export function writeJsonAtomic(file, value) { return queueFile(file, () => replaceFile(file, value)) }

/** Reads, changes and saves a file as one step. `change` returns the new value, or undefined to leave it. */
export function updateJson(file, fallback, change) {
  return queueFile(file, async () => {
    const next = change(await readJson(file, fallback))
    if (next !== undefined) await replaceFile(file, next)
  })
}

/** Addresses a tab may show: web pages, and documents a web page built itself (blob:). */
export function pageUrl(raw) {
  const web = safeHttpUrl(raw)
  if (web) return web
  const text = String(raw ?? '')
  return text.startsWith('blob:') && safeHttpUrl(text.slice(5)) ? text : null
}

export function inDirectory(file, directory) {
  const target = resolve(file), root = resolve(directory)
  return target === root || target.startsWith(`${root}/`) || target.startsWith(`${root}\\`)
}

// Chromium treats a click or key press as permission to open a pop-up for about five seconds.
export const POPUP_GESTURE_WINDOW_MS = 5000

// Decides what happens to window.open() and target=_blank requests.
// sitePopups is the per-site "Allow pop-ups on this site" choice (true, false, or unset).
// Blocking only stops pop-ups the person did not cause: a click or key press just before
// the request (for example "Continue with Google") still opens, as it does in Chrome.
// Returns 'deny', 'tab' (open in a LEVI tab) or 'window' (a real pop-up that keeps
// window.opener, which sign-in flows need to report back to the page).
export function popupAction({ url, disposition, sitePopups, blockPopups, msSinceGesture }) {
  const blank = url === 'about:blank'
  if (!blank && !pageUrl(url)) return 'deny'
  const allowAll = sitePopups === true || ((sitePopups === undefined || sitePopups === null) && blockPopups === false)
  const userCaused = Number.isFinite(msSinceGesture) && msSinceGesture >= 0 && msSinceGesture <= POPUP_GESTURE_WINDOW_MS
  if (!allowAll && !userCaused) return 'deny'
  return disposition === 'new-window' ? 'window' : 'tab'
}

// The user agent a stock Chrome of the same engine version sends. Electron's default adds
// "Electron/x" and the app name, which makes Google refuse sign-in ("this browser or app
// may not be secure") and show "get Chrome" prompts on its pages.
export function chromeUserAgent(chromeVersion, platform = process.platform) {
  const major = String(chromeVersion ?? '').split('.')[0] || '140'
  const system = platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7'
    : platform === 'linux' ? 'X11; Linux x86_64'
      : 'Windows NT 10.0; Win64; x64'
  return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}
