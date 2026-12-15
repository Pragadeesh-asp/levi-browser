/* The card that shows what one tab, or the whole Space, uses. The main process places it. */
import { applySpaceColour } from './appearance'
import { invoke, listen } from './runtime'
import { sizeText } from './usage'
import './page-usage.css'

type Card =
  | { kind: 'tab'; title: string; url: string; sleeping: boolean; private: boolean; memory: number; shared: number; stored: number | null }
  | { kind: 'space'; private: boolean; space: number; all: number; stored: number | null; tabs: number; asleep: number; top: { title: string; bytes: number }[] }

const profileId = new URLSearchParams(location.search).get('profile') ?? ''
const root = document.querySelector<HTMLElement>('#usage')!
let name = 'This Space', showing = false

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const element = document.createElement(tag)
  element.className = className; element.textContent = text
  return element
}
const fit = () => { if (showing) void invoke('browser_usage', { profileId, action: 'height', height: Math.ceil(root.offsetHeight) + 8 }).catch(() => undefined) }
new ResizeObserver(fit).observe(root)

function head(title: string, detail: string) {
  const box = make('div', 'usage-head')
  box.append(make('strong', '', title))
  if (detail) box.append(make('small', '', detail))
  return box
}
function figures(rows: [string, string][]) {
  const list = make('dl', 'usage-figures')
  for (const [label, value] of rows) { const row = make('div'); row.append(make('dt', '', label), make('dd', '', value)); list.append(row) }
  return list
}
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

function paint(card: Card) {
  if (card.kind === 'tab') {
    const site = hostOf(card.url), rows: [string, string][] = [['Memory', card.sleeping ? 'None' : sizeText(card.memory)]]
    if (card.stored !== null) rows.push(['Site storage', sizeText(card.stored)])
    root.replaceChildren(head(card.title, site), figures(rows))
    const note = card.sleeping ? 'Asleep. Click it to wake it.' : card.shared ? `Shares a process with ${card.shared} other page${card.shared === 1 ? '' : 's'}, so this is its part.` : ''
    if (note) root.append(make('p', 'usage-note', note))
    return
  }
  const rows: [string, string][] = [['Memory', sizeText(card.space)]]
  if (!card.private) rows.push(['Stored', card.stored === null ? 'Counting…' : sizeText(card.stored)])
  root.replaceChildren(head(card.private ? 'Private window' : name, `${card.tabs} tab${card.tabs === 1 ? '' : 's'}${card.asleep ? `, ${card.asleep} asleep` : ''}`), figures(rows))
  if (card.top.length) {
    const list = make('ul', 'usage-top')
    for (const item of card.top) { const row = make('li'); row.append(make('span', '', item.title), make('b', '', sizeText(item.bytes))); list.append(row) }
    root.append(list)
  }
  root.append(make('p', 'usage-note', `All of LEVI: ${sizeText(card.all)}`))
}
void listen<Card | null>('browser:usage-card', event => {
  showing = Boolean(event.payload)
  if (event.payload) { paint(event.payload); fit() }
  void root.offsetHeight; root.classList.toggle('is-shown', showing)
})

async function look() {
  const own = (await invoke<{ id: string; name: string; accent: string }[]>('list_profiles', { currentProfileId: profileId }).catch(() => [])).find(profile => profile.id === profileId)
  if (own) { applySpaceColour(own.accent); name = own.name }
}
void look()
void listen('browser:profiles-changed', () => void look())
