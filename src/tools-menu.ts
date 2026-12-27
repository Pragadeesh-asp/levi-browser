/* The Tools menu: what used to be a row of unnamed buttons, each now with its name and what it
 * does. The buttons themselves move in here, so everything else that knows them keeps working. */
import { invoke } from './runtime'
import { icon } from './icons'
import { spaceTools } from './space-tools'
import type { BrowserProfile } from './profile-management'

type Host = { root: HTMLElement; profileId: string; privateMode: boolean; setOverlay: (name: string, open: boolean) => void; closePanels: () => void; find: () => void; importBookmarks: () => void; openExtensions: () => void; usageOn: () => boolean; showMessage: (text: string) => void }
type Entry = [id: string, name: string, about: string, keys?: string]
const groups: [string, Entry[]][] = [
  ['Your things', [
    ['prompts-button', 'Prompts and limits', 'Prompts for later, and when Claude is back'],
    ['passwords-button', 'Passwords', 'Saved logins and strong passwords'],
    ['library-button', 'History and bookmarks', 'Pages you visited or saved', 'Ctrl+H'],
    ['import-button', 'Import bookmarks', 'From Chrome, Edge, Brave or a file'],
    ['privacy-button', 'Privacy and blocking', 'Ads, adult sites, permissions'],
  ]],
  ['While you browse', [
    ['split-button', 'Split view', 'Two pages side by side', 'Alt+S'],
    ['panel-button', 'Side panel', 'Keep a chat or music site open', 'Alt+P'],
    ['find-button', 'Find on this page', 'Search the words of this page', 'Ctrl+F'],
    ['google-button', 'Google window', 'Gmail and more, if Google refuses LEVI'],
    ['calm-button', 'Focus and breaks', 'Set distracting sites aside for a while'],
    ['usage-button', 'Memory and storage', 'Show what each tab and Space uses'],
  ]],
  ['Help', [
    ['command-button', 'Search all actions', 'Type what you want to do', 'Ctrl+Shift+K'],
    ['shortcuts-button', 'Shortcuts and gestures', 'Every key and mouse gesture', 'F1'],
  ]],
]
const keys: [string, [string, string][]][] = [
  ['Tabs and windows', [['Ctrl+T', 'New tab'], ['Ctrl+W', 'Close tab'], ['Ctrl+Shift+T', 'Reopen closed tab'], ['Ctrl+Tab', 'Next tab'], ['Ctrl+1 … 8', 'Go to that tab'], ['Ctrl+9', 'Last tab'], ['Ctrl+N', 'Open another Space'], ['Ctrl+Shift+N', 'New private window']]],
  ['This page', [['Alt+← / →', 'Back, forward'], ['Ctrl+R', 'Reload'], ['Ctrl+F', 'Find'], ['Ctrl+D', 'Bookmark'], ['Ctrl+wheel', 'Zoom'], ['Ctrl+0', 'Normal size'], ['Alt+R', 'Reading mode'], ['Ctrl+P', 'Print'], ['F11', 'Full screen']]],
  ['LEVI', [['Ctrl+L', 'Address bar'], ['Alt+I', 'Ask LEVI AI'], ['Alt+S', 'Split view'], ['Alt+P', 'Side panel'], ['Ctrl+H', 'History'], ['Ctrl+J', 'Downloads'], ['Alt+Home', 'Start page'], ['Ctrl+Shift+K', 'Search all actions']]],
]
const gestures: [string, string][] = [['←', 'Back'], ['→', 'Forward'], ['↑', 'Reload'], ['↓', 'New tab'], ['↓ →', 'Close tab'], ['↓ ←', 'Reopen closed tab']]

export function installToolsMenu({ root, profileId, privateMode, setOverlay, closePanels, find, importBookmarks, openExtensions, usageOn, showMessage }: Host) {
  const menuGroups = groups.map(([title, entries]) => [title, [...entries]] as [string, Entry[]])
  if (!privateMode) menuGroups[0][1].unshift(
    ['space-settings', 'Space tools', 'Pulse, Focus, Lock, Snapshots, Tab Islands, QR & transfer'],
    ['space-import', 'Import from another Space', 'Copy bookmarks or saved logins'],
  )
  menuGroups[0][1].push(['translate-page','Translate to English','Open with Google Translate after confirmation'],
    ['tor-browser','Tor Browser','Separate browser • choose its launcher on Windows or get Tor elsewhere'],
    ['page-devtools','Developer tools','Inspect the current website','F12'])
  if (!privateMode) menuGroups[0][1].push(['extensions-button', 'Extensions', 'Add compatible extensions to this Space'])
  root.querySelector('.toolbar-tools')!.insertAdjacentHTML('beforeend', `<button class="icon-button lift named-button" id="tools-button" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="tools-menu" title="Passwords, history, split view and more">${icon('tools')}<span>Tools</span></button>`)
  root.insertAdjacentHTML('beforeend', `<section class="pop-panel tools-menu" id="tools-menu" aria-label="Tools" hidden></section>
    <section class="overlay-panel tools-panel keys-panel" id="keys-panel" aria-label="Shortcuts and gestures" hidden>
      <header class="tools-head"><h2>Shortcuts and gestures</h2><button type="button" class="icon-button lift" id="keys-close" aria-label="Close">×</button></header>
      <div class="tools-scroll"></div></section>`)
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const menu = $('#tools-menu'), button = $<HTMLButtonElement>('#tools-button'), keysPanel = $('#keys-panel')

  for (const [title, entries] of menuGroups) {
    const heading = document.createElement('h3')
    heading.textContent = title; menu.append(heading)
    for (const [id, name, about, key] of entries) {
      let row = root.querySelector<HTMLButtonElement>(`#${id}`)
      if (!row) { row = document.createElement('button'); row.type = 'button'; row.id = id; row.innerHTML = icon(({ 'find-button': 'find', 'import-button': 'download', 'google-button': 'window', 'usage-button': 'meter', 'prompts-button': 'list',  'space-settings': 'tools', 'space-import': 'download', 'extensions-button': 'extensions' } as const)[id] ?? 'keyboard') }
      row.className = 'tool-row'; row.removeAttribute('aria-label')
      const words = document.createElement('span'), strong = document.createElement('strong'), small = document.createElement('small')
      strong.textContent = name; small.textContent = about; words.append(strong, small); row.append(words)
      if (key) { const hint = document.createElement('kbd'); hint.textContent = key; row.append(hint) }
      menu.append(row)
    }
  }

  // The one row that is a switch: it says whether the figures are on.
  const usageButton = $<HTMLButtonElement>('#usage-button'), usageState = document.createElement('span')
  usageState.className = 'tool-switch'; usageState.setAttribute('aria-hidden', 'true'); usageButton.append(usageState)
  usageButton.setAttribute('role', 'switch')
  usageButton.addEventListener('click', () => {
    const on = !usageOn()
    void invoke('browser_set_preference', { profileId, key: 'showUsage', value: on })
      .then(() => showMessage(on ? 'Memory is shown at the top. Rest the mouse on a tab for its details.' : 'Memory and storage are hidden.')).catch(error => showMessage(String(error)))
  })

  function set(open: boolean) {
    if (menu.hidden === !open) return
    if (open) closePanels()
    if (open) usageButton.setAttribute('aria-checked', String(usageOn()))
    menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); setOverlay('tools', open)
    if (open) menu.querySelector<HTMLButtonElement>('.tool-row')!.focus()
  }
  button.addEventListener('click', () => set(menu.hidden !== false))
  menu.addEventListener('click', event => { if ((event.target as Element).closest('.tool-row')) set(false) })
  document.addEventListener('pointerdown', event => { const at = event.target as Node; if (!menu.contains(at) && !button.contains(at)) set(false) })
  menu.addEventListener('keydown', event => {
    const rows = [...menu.querySelectorAll<HTMLButtonElement>('.tool-row')], at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? -1 : null
    if (next === null) return
    event.preventDefault(); rows.at(next % rows.length)!.focus()
  })

  async function paintKeys() {
    const section = (title: string, rows: [string, string][], about = '') => {
      const element = document.createElement('section'), heading = document.createElement('h3'), list = document.createElement('dl')
      heading.textContent = title; element.append(heading)
      if (about) { const text = document.createElement('p'); text.textContent = about; element.append(text) }
      for (const [key, name] of rows) {
        const term = document.createElement('dt'), what = document.createElement('dd'), cap = document.createElement('kbd')
        cap.textContent = key; what.textContent = name; term.append(cap); list.append(term, what)
      }
      element.append(list)
      return element
    }
    const mouse = section('Mouse gestures', gestures, 'Hold the right mouse button on a page, draw, then let go.')
    keysPanel.querySelector('.tools-scroll')!.replaceChildren(mouse, ...keys.map(([title, rows]) => section(title, rows)))
    const { gestures: on } = await invoke<{ gestures: boolean }>('privacy_snapshot', { profileId, url: null })
    const label = document.createElement('label'), input = document.createElement('input')
    label.className = 'privacy-toggle'; input.type = 'checkbox'; input.checked = on; label.append('Use mouse gestures', input)
    input.addEventListener('change', () => void invoke('browser_set_preference', { profileId, key: 'gestures', value: input.checked }).catch(error => { input.checked = !input.checked; showMessage(String(error)) }))
    mouse.append(label)
  }
  function showKeys(open: boolean) {
    if (keysPanel.hidden === !open) return
    if (open) { closePanels(); void paintKeys().catch(error => showMessage(String(error))) }
    keysPanel.hidden = !open; setOverlay('keys', open)
    if (open) $('#keys-close').focus()
  }
  $('#shortcuts-button').addEventListener('click', () => showKeys(true))
  $('#keys-close').addEventListener('click', () => showKeys(false))
  $('#find-button').addEventListener('click', () => { set(false); find() })
  for (const id of ['space-settings', 'space-import']) {
    root.querySelector('#' + id)?.addEventListener('click', async () => {
      setOverlay('space-tools', true)
      set(false)
      const done = () => { setOverlay('space-tools', false); button.focus() }
      try {
        const profiles = await invoke<BrowserProfile[]>('list_profiles', { currentProfileId: profileId })
        const current = profiles.find(p => p.id === profileId)
        if (!current) throw new Error('Space unavailable.')
        spaceTools(current, profiles, done, id === 'space-import')
      } catch (error) { done(); showMessage(String(error)) }
    })
  }
  $('#translate-page').addEventListener('click', () => set(false))
  $('#tor-browser').addEventListener('click', () => {
    set(false)
    void invoke('browser_tor', { profileId }).catch(error => showMessage(String(error)))
  })
  $('#page-devtools').addEventListener('click', () => {
    set(false)
    void invoke('browser_devtools', { profileId }).catch(error => showMessage(String(error)))
  })
  $('#import-button').addEventListener('click', () => { set(false); importBookmarks() })
  root.querySelector<HTMLButtonElement>('#extensions-button')?.addEventListener('click', () => { set(false); openExtensions() })
  $('#google-button').addEventListener('click', () => void invoke('browser_google', { profileId }).catch(error => showMessage(String(error))))
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    if (!menu.hidden) { set(false); button.focus() }
    if (!keysPanel.hidden) { showKeys(false); button.focus() }
  })
  return { close: () => { set(false); showKeys(false) }, toggleKeys: () => showKeys(keysPanel.hidden !== false) }
}
