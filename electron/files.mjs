// Files from this computer, opened by a double-click or a typed path. A website can never open one.
//
// Documents that can't run scripts (PDF, MHTML, WebP) load as plain file:// addresses. HTML and SVG can
// run scripts, and Electron lets file:// pages read other files, so those get a private address
// instead: levi-file://<key>/name.html. Each file has its own key, so it has its own storage and
// can read nothing but itself. Pictures, styles and scripts beside it come from a second key, which
// makes them usable but, like another website's, not readable.
import { createHmac, randomBytes } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const fileScheme = 'levi-file'
const scripted = new Map([['.htm', 'text/html'], ['.html', 'text/html'], ['.shtml', 'text/html'], ['.xht', 'application/xhtml+xml'], ['.xhtml', 'application/xhtml+xml'], ['.svg', 'image/svg+xml']])
const plain = new Set(['.pdf', '.mht', '.mhtml', '.webp'])
// What a saved page may use from its own folder.
const parts = new Map([...scripted, ['.css', 'text/css'], ['.js', 'text/javascript'], ['.mjs', 'text/javascript'], ['.json', 'application/json'], ['.wasm', 'application/wasm'],
  ['.png', 'image/png'], ['.apng', 'image/apng'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.jfif', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.avif', 'image/avif'], ['.ico', 'image/x-icon'], ['.bmp', 'image/bmp'],
  ['.woff', 'font/woff'], ['.woff2', 'font/woff2'], ['.ttf', 'font/ttf'], ['.otf', 'font/otf'],
  ['.mp4', 'video/mp4'], ['.webm', 'video/webm'], ['.mp3', 'audio/mpeg'], ['.ogg', 'audio/ogg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4']])

/** A path or file address LEVI can show, as a file:// address; null for everything else. */
export function localFile(raw) {
  const text = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1')
  try {
    const url = /^file:/i.test(text) ? new URL(text) : /^([a-z]:[\\/]|\\\\)/i.test(text) || (process.platform !== 'win32' && text.startsWith('/')) ? pathToFileURL(text) : null
    if (!url) return null
    const path = fileURLToPath(url), type = extname(path).toLowerCase()
    return isAbsolute(path) && !path.includes('\0') && (scripted.has(type) || plain.has(type)) ? url.href : null
  } catch { return null }
}

export function createFiles(secret = randomBytes(32).toString('hex')) {
  const documents = new Map(), folders = new Map()
  const keyOf = (kind, path) => createHmac('sha256', secret).update(`${kind}:${process.platform === 'win32' ? path.toLowerCase() : path}`).digest('hex').slice(0, 40)
  const parse = raw => { try { const url = new URL(raw); return url.protocol === `${fileScheme}:` ? url : null } catch { return null } }
  /** The path below a key's folder, or null when it points anywhere else. */
  const below = (folder, url) => {
    let names
    try { names = url.pathname.split('/').filter(Boolean).map(decodeURIComponent) } catch { return null }
    // A name with a separator, a drive or a stream ("a.txt:b") in it could lead out of the folder.
    return names.length && !names.some(name => name === '..' || name === '.' || /[\\/:\0]/.test(name)) ? join(folder, ...names) : null
  }
  const isSelf = (path, url) => below(dirname(path), url) === path

  /** The address a view loads for a file:// address. */
  function address(fileUrl) {
    const url = new URL(fileUrl), path = fileURLToPath(url)
    if (!scripted.has(extname(path).toLowerCase())) return url.href
    const key = keyOf('document', path)
    documents.set(key, path)
    return `${fileScheme}://${key}/${encodeURIComponent(basename(path))}${url.search}${url.hash}`
  }
  /** The file:// address behind what a view loaded. */
  function shown(raw) {
    const url = parse(raw)
    if (!url) return /^file:/i.test(String(raw)) ? localFile(raw) : null
    const path = documents.get(url.hostname)
    if (!path) return null
    const result = pathToFileURL(path)
    result.search = url.search; result.hash = url.hash
    return result.href
  }
  /** A link from one opened file to another in its folder: that file's own address. */
  function sibling(raw) {
    const url = parse(raw), path = url && documents.get(url.hostname), target = path && below(dirname(path), url)
    if (!target || target === path) return null
    const result = pathToFileURL(target)
    result.hash = url.hash
    return localFile(result.href)
  }

  /** opened: the file:// addresses open in this Space right now; only those, and what is beside them, are served. */
  async function serve(request, opened) {
    const paths = opened.map(fileUrl => fileURLToPath(fileUrl))
    const url = parse(request.url), missing = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    if (!url || request.method !== 'GET') return missing()
    const known = documents.get(url.hostname), path = known && paths.includes(known) ? known : null
    if (path && isSelf(path, url)) {
      try { return new Response(await readFile(path), { headers: { 'content-type': scripted.get(extname(path).toLowerCase()), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) }
      catch { return Response.error() }
    }
    if (path) {
      if (!below(dirname(path), url)) return missing()
      const key = keyOf('folder', dirname(path))
      folders.set(key, dirname(path))
      return new Response(null, { status: 302, headers: { location: `${fileScheme}://${key}${url.pathname}` } })
    }
    const held = folders.get(url.hostname), folder = held && paths.some(item => dirname(item) === held) ? held : null, part = folder && below(folder, url), type = part && parts.get(extname(part).toLowerCase())
    if (!type) return missing()
    try {
      const { size } = await stat(part)
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
      // A page framed from the folder runs without an origin, so it can't read its neighbours either.
      const headers = { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', 'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups', ...(type.startsWith('font/') ? { 'access-control-allow-origin': '*' } : {}) }
      const bytes = await readFile(part)
      if (!range || Number(range[1]) >= size) return new Response(bytes, { headers })
      const start = Number(range[1]), end = Math.min(size - 1, range[2] ? Number(range[2]) : size - 1)
      return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}` } })
    } catch { return missing() }
  }
  return { address, shown, sibling, serve }
}
