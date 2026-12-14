import { getDomain } from 'tldts'
import { resolveAddressWithIntent, safeHttpUrl, searchUrl } from './core.mjs'

export const LOCAL_SUGGESTION_LIMIT = 4
export const REMOTE_SUGGESTION_LIMIT = 6
export const SUGGESTION_TIMEOUT_MS = 2500
export const SUGGESTION_BODY_LIMIT = 64 * 1024
export const MAX_SUGGESTION_QUERY_CHARS = 100

const ENGINE_HOSTS = new Map([
  ['duckduckgo.com', 'DuckDuckGo'],
  ['www.duckduckgo.com', 'DuckDuckGo'],
  ['google.com', 'Google'],
  ['www.google.com', 'Google'],
  ['bing.com', 'Bing'],
  ['www.bing.com', 'Bing'],
])
const SECRET_LIKE = /\b(?:sk-[a-z\d_-]{12,}|gh[pousr]_[a-z\d_]{16,}|xox[baprs]-[a-z\d-]{16,}|AIza[a-z\d_-]{20,}|Bearer\s+\S+)/i

function hasControlCharacters(text) {
  return [...text].some(char => {
    const code = char.codePointAt(0) ?? 0
    return code < 32 || code === 127
  })
}

function pageUrlKey(raw) {
  const safe = safeHttpUrl(raw)
  if (!safe) return null
  try {
    const url = new URL(safe)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    const path = url.pathname.replace(/\/+$/, '')
    return `${host}${url.port ? `:${url.port}` : ''}${path}${url.search}`
  } catch { return null }
}

function hostOf(raw) {
  try { return new URL(raw).hostname.toLowerCase().replace(/^www\./, '') }
  catch { return '' }
}

function registeredName(host) {
  const domain = getDomain(host)
  return domain?.split('.')[0]?.toLowerCase() ?? null
}

function displayUrl(raw) {
  try {
    const url = new URL(raw)
    const host = url.hostname.replace(/^www\./i, '')
    return `${host}${url.port ? `:${url.port}` : ''}${url.pathname === '/' ? '' : url.pathname}${url.search}`
  } catch { return raw }
}

function makePageRow(kind, title, url) {
  return { kind, title: title.trim() || hostOf(url) || url, detail: url, url, fill: url }
}

function searchRow(text, template) {
  try {
    const url = searchUrl(text, template)
    return { kind: 'search', title: text, detail: '', url, fill: text }
  } catch { return null }
}

function candidateScore(needle, host, key, title) {
  if (!/\s/.test(needle)) {
    if (registeredName(host) === needle) return 0
    if (host.startsWith(needle)) return 1
    if (key.startsWith(needle)) return 2
  }
  if ([...needle].length < 3) return null
  const haystack = `${String(title ?? '').toLowerCase()} ${key}`
  return needle.split(/\s+/).every(word => haystack.includes(word)) ? 3 : null
}

/** Build suggestions solely from the current Space's supplied history and bookmarks. */
export function localSuggestionRows(input, searchTemplate, history = [], bookmarks = []) {
  const text = String(input ?? '').trim()
  if (!text) return []

  let resolved
  try { resolved = resolveAddressWithIntent(text, searchTemplate) }
  catch { return [] }

  const currentKey = resolved.intent === 'website' ? pageUrlKey(resolved.url) : null
  const needle = text.replace(/^https?:\/\//i, '').replace(/^www\./i, '').toLowerCase()
  const seen = new Set()
  const candidates = []
  const pages = [
    ...(Array.isArray(bookmarks) ? [...bookmarks].reverse().map(row => ({ ...row, kind: 'bookmark' })) : []),
    ...(Array.isArray(history) ? history.map(row => ({ ...row, kind: 'history' })) : []),
  ]

  for (const row of pages) {
    const key = pageUrlKey(row?.url)
    if (!key || key === currentKey || seen.has(key)) continue
    seen.add(key)
    const host = hostOf(row.url)
    const score = candidateScore(needle, host, key, row.title)
    if (score === null) continue
    candidates.push({ ...row, kind: row.kind, key, host, score })
  }
  candidates.sort((a, b) => a.score - b.score)

  const primary = []
  if (resolved.intent === 'website') {
    primary.push({ kind: 'site', title: displayUrl(resolved.url), detail: '', url: resolved.url, fill: resolved.url })
    const alternative = searchRow(text, searchTemplate)
    if (alternative) primary.push(alternative)
  } else {
    const exact = !/\s/.test(text) && [...text].length >= 2
      ? candidates.findIndex(row => row.score === 0)
      : -1
    if (exact >= 0) {
      const site = candidates.splice(exact, 1)[0]
      let origin = site.url
      try { origin = `${new URL(site.url).origin}/` } catch { /* safe URLs are already parsed */ }
      primary.push({ kind: 'site', title: hostOf(site.url), detail: '', url: origin, fill: origin })
    }
    primary.push(searchRow(text, searchTemplate))
  }

  return [...primary.filter(Boolean), ...candidates.slice(0, LOCAL_SUGGESTION_LIMIT).map(row => makePageRow(row.kind, row.title, row.url))]
}

/** Do not send text that resembles a URL, address, path, email, identifier, or secret. */
export function isRemoteSuggestionQuery(input) {
  const text = String(input ?? '').trim()
  const length = [...text].length
  if (length < 2 || length > MAX_SUGGESTION_QUERY_CHARS || hasControlCharacters(text)) return false
  if (text.includes('@') || text.includes('\\') || text.includes('/') || text.includes('://')) return false
  if (SECRET_LIKE.test(text) || [...text.matchAll(/\d/g)].length >= 9) return false
  const words = text.split(/\s+/)
  if (words.some(word => [...word].length > 32)) return false
  // A dotted token is usually a domain, file name, decimal, or other private address-like input.
  if (words.some(word => /[^.]+\.[^.]+/.test(word))) return false
  if (!/\s/.test(text) && /[:?#]/.test(text)) return false
  try { return resolveAddressWithIntent(text).intent === 'search' }
  catch { return false }
}

function engineForTemplate(template) {
  if (typeof template !== 'string' || !template.includes('{query}')) return null
  try {
    const parsed = new URL(template.split('{query}').join('x'))
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null
    return ENGINE_HOSTS.get(parsed.hostname.toLowerCase()) ?? null
  } catch { return null }
}

export function searchSuggestionEndpoint(engine, query) {
  const endpoints = {
    DuckDuckGo: ['https://ac.duckduckgo.com/ac/', { q: query, type: 'list' }],
    Google: ['https://suggestqueries.google.com/complete/search', { client: 'firefox', q: query }],
    Bing: ['https://api.bing.com/osjson.aspx', { query }],
  }
  const definition = endpoints[engine]
  if (!definition) return null
  const url = new URL(definition[0])
  for (const [key, value] of Object.entries(definition[1])) url.searchParams.set(key, value)
  return url.href
}

export function parseSearchSuggestions(body, query) {
  let data
  try { data = JSON.parse(body) } catch { return [] }
  if (!Array.isArray(data)) return []
  const items = Array.isArray(data[1]) ? data[1] : data
  const needle = String(query ?? '').trim().toLowerCase()
  const seen = new Set()
  const results = []
  for (const item of items) {
    const value = typeof item === 'string' ? item : item && typeof item === 'object' && typeof item.phrase === 'string' ? item.phrase : ''
    const phrase = value.trim()
    const normalized = phrase.toLowerCase()
    if (!phrase || [...phrase].length > 120 || hasControlCharacters(phrase) || normalized === needle || seen.has(normalized)) continue
    seen.add(normalized)
    results.push(phrase)
    if (results.length === REMOTE_SUGGESTION_LIMIT) break
  }
  return results
}

async function readBoundedBody(response) {
  const declaredLength = Number(response.headers?.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > SUGGESTION_BODY_LIMIT) return null
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > SUGGESTION_BODY_LIMIT) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return new TextDecoder().decode(bytes)
}

/** Query a built-in engine without cookies, redirects, storage, or unbounded responses. */
export async function remoteSuggestionRows(input, searchTemplate, fetcher = globalThis.fetch) {
  const text = String(input ?? '').trim()
  if (!isRemoteSuggestionQuery(text) || typeof fetcher !== 'function') return []
  const engine = engineForTemplate(searchTemplate)
  const endpoint = engine && searchSuggestionEndpoint(engine, text)
  if (!endpoint) return []
  try {
    const response = await fetcher(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(SUGGESTION_TIMEOUT_MS),
    })
    if (!response.ok || (response.headers?.get('content-type') && !/json|javascript/i.test(response.headers.get('content-type')))) return []
    const body = await readBoundedBody(response)
    if (body === null) return []
    return parseSearchSuggestions(body, text).flatMap(phrase => {
      try {
        const url = searchUrl(phrase, searchTemplate)
        return [{ kind: 'suggestion', title: phrase, detail: '', url, fill: phrase }]
      } catch { return [] }
    })
  } catch { return [] }
}
