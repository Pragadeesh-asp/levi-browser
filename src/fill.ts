/* The small box above a page: picks a saved login for a field, or offers to save a new one. */
import { applySpaceColour } from './appearance'
import { plainError } from './address-dialog'
import { icon } from './icons'
import { invoke, listen } from './runtime'
import './page-fill.css'

type Box =
  | { kind: 'pick'; site: string; made: string | null; insecure: boolean; logins: { id: string; username: string }[] }
  | { kind: 'save'; site: string; username: string; update: boolean; weak: boolean }

const profileId = new URLSearchParams(location.search).get('profile') ?? ''
const root = document.querySelector<HTMLElement>('#fill')!
const send = (action: string, values: Record<string, unknown> = {}) => void invoke('passwords', { profileId, action, ...values }).catch(error => {
  const problem = root.querySelector<HTMLElement>('.fill-error')
  if (problem) { problem.textContent = plainError(error); fit() }
})
const fit = () => send('size', { height: Math.ceil(root.getBoundingClientRect().height) + 8 })

// Fonts and messages change the height too.
new ResizeObserver(() => { if (root.childElementCount) fit() }).observe(root)

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const element = document.createElement(tag)
  element.className = className; element.textContent = text
  return element
}
function row(title: string, detail: string, mark: string, run: () => void, className = '') {
  const button = make('button', `fill-row ${className}`), badge = make('span', 'fill-mark'), text = make('span', 'fill-text')
  button.type = 'button'; badge.innerHTML = mark; badge.setAttribute('aria-hidden', 'true')
  text.append(make('strong', '', title), make('small', '', detail)); button.append(badge, text)
  button.addEventListener('click', run)
  return button
}

function pick(box: Extract<Box, { kind: 'pick' }>) {
  root.setAttribute('aria-label', `Passwords for ${box.site}`)
  return [
    ...(box.insecure ? [make('p', 'fill-warning', 'This page isn’t encrypted. Others on the network could read what you enter.')] : []),
    ...(box.made ? [row('Use a strong password', box.made, icon('key'), () => send('fill', { made: true }), 'is-made')] : []),
    ...box.logins.map(login => row(login.username || 'No user name', box.site, icon('key'), () => send('fill', { id: login.id }))),
    Object.assign(make('button', 'fill-more', 'Open Passwords'), { type: 'button', onclick: () => send('open', { here: true }) }),
  ]
}

function save(box: Extract<Box, { kind: 'save' }>) {
  root.setAttribute('aria-label', 'Save password')
  const form = make('form', 'fill-save'), head = make('div', 'fill-head'), mark = make('span', 'fill-mark'), close = make('button', 'fill-close', '×'), name = make('input'), label = make('label', '', 'User name'), buttons = make('div', 'fill-buttons')
  mark.innerHTML = icon('key'); close.type = 'button'; close.setAttribute('aria-label', 'Not now'); close.addEventListener('click', () => send('hide'))
  head.append(mark, make('strong', '', box.update ? `Update your password for ${box.site}?` : `Save your password for ${box.site}?`), close)
  name.value = box.username; name.type = 'text'; name.autocomplete = 'off'; name.spellcheck = false; label.append(name)
  const never = make('button', 'neo-btn lift', 'Never here'), yes = make('button', 'neo-btn primary lift', box.update ? 'Update' : 'Save')
  never.type = 'button'; never.addEventListener('click', () => send('keep', { never: true })); yes.type = 'submit'
  form.addEventListener('submit', event => { event.preventDefault(); send('keep', { username: name.value }) })
  buttons.append(...(box.update ? [] : [never]), yes)
  form.append(head, label, ...(box.weak ? [make('p', 'fill-note', 'This password is easy to guess. LEVI can make a strong one when you change it.')] : []), make('p', 'fill-error'), buttons)
  return [form]
}

void listen<Box>('passwords:box', event => {
  root.replaceChildren(...(event.payload.kind === 'pick' ? pick(event.payload) : save(event.payload)))
  fit()
})
window.addEventListener('focus', () => { if (!root.contains(document.activeElement)) root.querySelector<HTMLElement>('.fill-row')?.focus() })
window.addEventListener('keydown', event => {
  const rows = [...root.querySelectorAll<HTMLElement>('.fill-row, .fill-more')], step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (!step || !rows.length) return
  event.preventDefault()
  rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length].focus()
})

async function colour() {
  const own = (await invoke<{ id: string; accent: string }[]>('list_profiles', { currentProfileId: profileId }).catch(() => [])).find(profile => profile.id === profileId)
  if (own) applySpaceColour(own.accent)
}
void listen('browser:profiles-changed', () => void colour())
void colour()
