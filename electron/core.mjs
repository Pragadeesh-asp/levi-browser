import { getDomain } from 'tldts'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

export function validProfileId(id) { return typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id) }

export function resolveAddress(input, searchTemplate = 'https://www.google.com/search?q={query}') {
  const raw = String(input ?? '').trim()
  if (!raw || raw.length > 8192 || [...raw].some(char => {
    const code = char.codePointAt(0) ?? 0
    return code <= 31 || code === 127
  })) throw new Error('Enter a valid web address or search.')
  let template
  try {
    template = new URL(searchTemplate.replace('{query}', 'levi'))
    if (template.protocol !== 'https:' || !searchTemplate.includes('{query}') || template.username || template.password) throw new Error()
  } catch { throw new Error('The selected search engine is not a safe HTTPS search URL.') }

  const explicitScheme = /^[a-z][a-z\d+.-]*:/i.test(raw)
  const hostAndPort = /^[^/?#\s]+:\d{1,5}(?:[/?#]|$)/.test(raw)
  const bareWord = /^[^.\s/?#:]+$/.test(raw) && raw.toLowerCase() !== 'localhost'
  if (bareWord) return new URL(searchTemplate.replace('{query}', encodeURIComponent(raw))).href
  const candidate = explicitScheme && !hostAndPort ? raw : `https://${raw}`
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) throw new Error()
    return url.href
  } catch {
    if (explicitScheme && !hostAndPort) throw new Error('Only HTTP and HTTPS website addresses are allowed.')
    const search = new URL(searchTemplate.replace('{query}', encodeURIComponent(raw)))
    return search.href
  }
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

export function describeNavigationError(errorCode, description, rawUrl) {
  const host = hostnameOf(rawUrl) || 'the site'
  const detail = String(description ?? '').match(/ERR_[A-Z0-9_]+/)?.[0]
  const code = Number(errorCode)
  let message
  if (code === -105) message = `LEVI couldn't find ${host}. Check the address and your internet or DNS connection.`
  else if (code === -106 || code === -102) message = `LEVI couldn't connect to ${host}. Check your internet connection or try again later.`
  else if (code === -118) message = `The connection to ${host} timed out. Check your connection or try again later.`
  else if (code === -101) message = `The connection to ${host} was interrupted. Check your connection and try again.`
  else if (code <= -200 && code >= -217) message = `LEVI blocked ${host} because its security certificate could not be verified. Check the device date and time or the site's certificate.`
  else if (code === -3) message = `Navigation to ${host} stopped before the page finished loading.`
  else message = `LEVI couldn't load ${host}. Check your internet connection or try again later.`
  return detail ? `${message} (${detail})` : `${message} (network error ${Number.isFinite(code) ? code : 'unknown'})`
}

export function sameSite(source, target) {
  const a = hostnameOf(source), b = hostnameOf(target)
  if (!a || !b) return false
  return (getDomain(a) || a) === (getDomain(b) || b)
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return fallback }
}

export async function writeJsonAtomic(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temp, file)
}

export function inDirectory(file, directory) {
  const target = resolve(file), root = resolve(directory)
  return target === root || target.startsWith(`${root}/`) || target.startsWith(`${root}\\`)
}
