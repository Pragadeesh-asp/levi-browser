// Bringing bookmarks over from another browser on this PC, or from the file every browser can save.
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

const browsers = [
  ['Microsoft Edge', ['Microsoft', 'Edge', 'User Data']],
  ['Google Chrome', ['Google', 'Chrome', 'User Data']],
  ['Brave', ['BraveSoftware', 'Brave-Browser', 'User Data']],
  ['Vivaldi', ['Vivaldi', 'User Data']],
  ['Chromium', ['Chromium', 'User Data']],
]
const limit = 20_000
const clean = (url, title, addedAt) => {
  if (!/^https?:\/\//i.test(url ?? '') || url.length > 4096) return null
  try { return { url: new URL(url).href, title: String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 300), addedAt: Number.isFinite(addedAt) && addedAt > 0 ? Math.floor(addedAt) : 0 } } catch { return null }
}

/** Chrome, Edge and the others keep bookmarks as a tree in one JSON file. */
export function readChromium(text) {
  const found = [], roots = JSON.parse(text).roots ?? {}
  const walk = node => {
    if (found.length >= limit || !node || typeof node !== 'object') return
    // Their clock starts in 1601 and counts microseconds.
    if (node.type === 'url') { const mark = clean(node.url, node.name, Number(node.date_added) / 1e6 - 11_644_473_600); if (mark) found.push(mark) }
    else for (const child of Array.isArray(node.children) ? node.children : []) walk(child)
  }
  for (const root of Object.values(roots)) walk(root)
  return found
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' }
const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name) => {
  if (name[0] !== '#') return entities[name.toLowerCase()] ?? whole
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole
})
/** The "Export bookmarks" file that every browser writes. */
export function readBookmarkFile(text) {
  const found = []
  for (const [, attributes, title] of text.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (found.length >= limit) break
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes), added = /\badd_date\s*=\s*"?(\d+)/i.exec(attributes)
    const mark = clean(decode(href?.[1] ?? href?.[2] ?? ''), decode(title.replace(/<[^>]*>/g, '')), Number(added?.[1]))
    if (mark) found.push(mark)
  }
  return found
}
const escape = text => text.replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign])
export function writeBookmarkFile(marks) {
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${marks.map(mark => `    <DT><A HREF="${escape(mark.url)}" ADD_DATE="${mark.addedAt || 0}">${escape(mark.title || mark.url)}</A>`).join('\n')}\n</DL><p>\n`
}

/** Adds what isn't there yet. Imported ones go before the person's own, so those stay on top. */
export function mergeBookmarks(own, incoming, now) {
  const known = new Set(own.map(mark => mark.url)), fresh = []
  for (const mark of incoming) { if (known.has(mark.url)) continue; known.add(mark.url); fresh.push({ ...mark, addedAt: mark.addedAt || now }) }
  return { list: [...fresh.sort((a, b) => a.addedAt - b.addedAt), ...own], added: fresh.length }
}

/** Every browser profile on this PC that has bookmarks. Only its own bookmark file is read. */
export async function bookmarkSources(localData) {
  const sources = []
  for (const [browser, path] of browsers) {
    const root = join(localData, ...path), names = await readFile(join(root, 'Local State'), 'utf8').then(text => JSON.parse(text).profile?.info_cache ?? {}).catch(() => ({}))
    for (const folder of await readdir(root).catch(() => [])) {
      if (!/^(Default|Profile \d+)$/.test(folder)) continue
      const file = join(root, folder, 'Bookmarks')
      try {
        if ((await stat(file)).size > 50_000_000) continue
        const marks = readChromium(await readFile(file, 'utf8'))
        if (marks.length) sources.push({ id: `${browser}/${folder}`, name: browser, person: String(names[folder]?.name ?? folder).slice(0, 60), marks })
      } catch { /* This profile has none. */ }
    }
  }
  return sources
}
