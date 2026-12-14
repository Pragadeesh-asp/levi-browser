// Finds the article on a page and hands it to LEVI as plain pieces: text, links, pictures. No HTML
// leaves the page, so nothing a website wrote can run in LEVI's own window.
import { Readability } from '@mozilla/readability'

const inline = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR'])
const web = raw => { try { const url = new URL(raw, document.baseURI); return /^https?:$/.test(url.protocol) ? url.href : null } catch { return null } }

function pieces(root) {
  const blocks = []
  let runs = [], size = 0
  const flush = type => {
    const text = runs.map(run => run.text).join('')
    if (text.trim()) blocks.push({ type, runs })
    runs = []
  }
  const addText = (text, style) => {
    const clean = style.keep ? text : text.replace(/\s+/g, ' ')
    if (!clean || size > 400_000) return
    size += clean.length
    const { keep: _keep, ...marks } = style
    runs.push({ text: clean, ...marks })
  }
  const walk = (node, type, style) => {
    for (const child of node.childNodes) {
      if (blocks.length > 4000) return
      if (child.nodeType === 3) { addText(child.data, style); continue }
      if (child.nodeType !== 1) continue
      const tag = child.tagName.toUpperCase()
      if (tag === 'BR') { runs.push({ text: '\n' }); continue }
      if (tag === 'IMG') {
        const src = web(child.getAttribute('src') || child.currentSrc || '')
        if (src) { flush(type); blocks.push({ type: 'image', src, alt: (child.getAttribute('alt') ?? '').slice(0, 300) }) }
        continue
      }
      if (inline.has(tag)) {
        const href = tag === 'A' ? web(child.getAttribute('href') ?? '') : null
        walk(child, type, { ...style, ...(href ? { href } : {}), ...(['B', 'STRONG'].includes(tag) ? { bold: true } : {}), ...(['I', 'EM', 'CITE'].includes(tag) ? { italic: true } : {}), ...(['CODE', 'KBD', 'SAMP'].includes(tag) ? { code: true } : {}) })
        continue
      }
      const own = /^H[1-6]$/.test(tag) ? (Number(tag[1]) < 3 ? 'h2' : 'h3') : { LI: 'li', BLOCKQUOTE: 'quote', PRE: 'pre', FIGCAPTION: 'caption' }[tag]
      flush(type)
      const next = own ?? (type === 'quote' || type === 'li' ? type : 'p')
      walk(child, next, tag === 'PRE' ? { ...style, keep: true } : style)
      flush(next)
      if (tag === 'TR') blocks.push({ type: 'gap' })
    }
  }
  walk(root, 'p', {})
  flush('p')
  return blocks
}

globalThis.__leviArticle = () => {
  const found = new Readability(document.cloneNode(true), { charThreshold: 250, serializer: element => element }).parse()
  if (!found?.content) return null
  const blocks = pieces(found.content)
  const words = blocks.reduce((sum, block) => sum + (block.runs ? block.runs.map(run => run.text).join('').split(/\s+/).filter(Boolean).length : 0), 0)
  if (words < 60) return null
  // "The harbour wall | Coast News": the headline on the page is the cleaner title.
  const title = String(found.title || document.title), headline = [...document.querySelectorAll('h1')].map(item => item.textContent.replace(/\s+/g, ' ').trim()).find(text => text.length > 3 && title.includes(text))
  return { title: (headline ?? title).slice(0, 400), byline: String(found.byline ?? '').slice(0, 200), site: String(found.siteName || location.hostname).slice(0, 100), language: String(found.lang ?? '').slice(0, 20), direction: found.dir === 'rtl' ? 'rtl' : 'ltr', words, blocks }
}
