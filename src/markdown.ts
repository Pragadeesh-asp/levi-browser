/** Turns an AI answer into page elements. Everything goes in as text, never as HTML, and
 *  pictures are left out: an answer can't load anything or run anything by itself. */
type Actions = { openLink: (url: string) => void; copy: (text: string) => void }

function inline(parent: Node, text: string, actions: Actions) {
  const pattern = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^\s*](?:[^*\n]*[^\s*])?)\*|!?\[([^\]\n]*)\]\((\S+?)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}])/g
  let at = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) parent.appendChild(document.createTextNode(text.slice(at, match.index)))
    at = match.index + match[0].length
    const [, , code, bold, bold2, italic, label, target, bare] = match
    if (code !== undefined) parent.appendChild(Object.assign(document.createElement('code'), { textContent: code.trim() }))
    else if (bold !== undefined || bold2 !== undefined) inline(parent.appendChild(document.createElement('strong')), bold ?? bold2, actions)
    else if (italic !== undefined) inline(parent.appendChild(document.createElement('em')), italic, actions)
    else {
      const url = bare ?? target
      if (!/^https?:\/\//i.test(url)) { parent.appendChild(document.createTextNode(label || url)); continue }
      const link = document.createElement('button')
      link.type = 'button'; link.className = 'ai-link'; link.textContent = label || url; link.title = url
      link.addEventListener('click', () => actions.openLink(url))
      parent.appendChild(link)
    }
  }
  if (at < text.length) parent.appendChild(document.createTextNode(text.slice(at)))
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'))
const listItem = /^(\s*)([-*+•]|\d{1,3}[.)])\s+/
const tableRule = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const startsTable = (line: string, next = '') => line.includes('|') && tableRule.test(next)

export function renderMarkdown(source: string, actions: Actions) {
  const out = document.createDocumentFragment()
  const lines = source.replace(/\r/g, '').split('\n')
  let i = 0
  const block = (name: string, text: string) => { const element = document.createElement(name); inline(element, text, actions); return element }
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const fence = /^\s*(```+|~~~+)(.*)$/.exec(line)
    if (fence) {
      const body: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i])
      i++
      const wrap = document.createElement('div'); wrap.className = 'ai-code'
      const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = 'Copy'
      copy.addEventListener('click', () => actions.copy(body.join('\n')))
      const pre = document.createElement('pre'); pre.textContent = body.join('\n'); pre.tabIndex = 0
      wrap.append(copy, pre); out.append(wrap); continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) { out.append(block(heading[1].length < 3 ? 'h3' : 'h4', heading[2].replace(/\s#+$/, ''))); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.append(document.createElement('hr')); i++; continue }
    if (startsTable(line, lines[i + 1])) {
      const table = document.createElement('table'), head = table.createTHead().insertRow(), body = table.createTBody()
      for (const text of cells(line)) head.append(block('th', text))
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) { const row = body.insertRow(); for (const text of cells(lines[i])) row.append(block('td', text)) }
      const wrap = document.createElement('div'); wrap.className = 'ai-table'; wrap.tabIndex = 0; wrap.append(table); out.append(wrap); continue
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''))
      const quote = document.createElement('blockquote'); quote.append(renderMarkdown(body.join('\n'), actions)); out.append(quote); continue
    }
    if (listItem.test(line)) {
      // Lists nest by how far each marker is indented.
      const stack: { indent: number; list: HTMLElement }[] = []
      for (; i < lines.length; i++) {
        const match = listItem.exec(lines[i])
        if (!match) {
          if (!lines[i].trim()) { if (listItem.test(lines[i + 1] ?? '')) continue; break }
          const last = stack.at(-1)?.list.lastElementChild
          if (!last || !/^\s/.test(lines[i])) break
          last.append(' '); inline(last, lines[i].trim(), actions); continue
        }
        const indent = match[1].replace(/\t/g, '    ').length
        while (stack.length > 1 && indent < stack.at(-1)!.indent) stack.pop()
        if (!stack.length || indent > stack.at(-1)!.indent + 1) {
          const list = document.createElement(/\d/.test(match[2]) ? 'ol' : 'ul')
          if (list instanceof HTMLOListElement) list.start = parseInt(match[2], 10)
          const parent: Node = stack.at(-1)?.list.lastElementChild ?? out
          parent.appendChild(list)
          stack.push({ indent, list })
        }
        const li = document.createElement('li')
        inline(li, lines[i].slice(match[0].length).replace(/^\[([ xX])\]\s/, (_all, mark: string) => mark === ' ' ? '☐ ' : '☑ '), actions)
        stack.at(-1)!.list.append(li)
      }
      continue
    }
    const text: string[] = []
    do text.push(lines[i++].trim())
    while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|>|#{1,6}\s)/.test(lines[i]) && !listItem.test(lines[i]) && !startsTable(lines[i], lines[i + 1]))
    out.append(block('p', text.join('\n')))
  }
  return out
}
