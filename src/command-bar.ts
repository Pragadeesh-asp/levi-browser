/* One box for everything: run an action, jump to a tab in any Space, open a bookmark or change a
 * setting. Words that match nothing can still be searched for or opened as an address. */
import { invoke } from './runtime'
import { currentTheme, motionOn, setMotion, setTheme, spaceFill, themes } from './appearance'
import { icon } from './icons'
import { plainError } from './address-dialog'
import { score } from './command-search'
import type { BrowserProfile } from './profile-management'

type Front = { id: string; title: string | null; currentUrl: string | null; error: string | null; video?: boolean; side: 'left' | 'right' | null; page?: 'home' | 'ai' | null }
type OpenTab = { profileId: string; profileName: string; accent: string; tabId: string; title: string; url: string; active: boolean }
type Settings = { settings: Record<string, boolean>; sleepMinutes: number; floatOnSwitch: boolean; blockScams: boolean; showUsage: boolean }
export type Row = { group: string; title: string; detail?: string; words?: string; keys?: string; state?: string; mark?: string; fill?: string; first?: boolean; run: () => unknown }
type Host = {
  root: HTMLElement; profileId: string; privateMode: boolean
  setOverlay: (name: string, open: boolean) => void; showMessage: (text: string) => void
  navigate: (text: string) => Promise<void>; newTab: () => unknown; openLibrary: (view: 'history' | 'bookmarks') => void
  closeOthers: () => void; click: (selector: string) => void; front: () => Front | null; tabs: () => Front[]
  profiles: () => BrowserProfile[]; bookmarkUrl: () => string | null; find: () => void; closeTab: () => void
  engines: { name: string; template: string }[]; engine: () => string; setEngine: (template: string) => void
  suggestions: () => boolean; setSuggestions: (on: boolean) => void
  more?: () => Row[]
}
const onOff = (on: boolean) => on ? 'On' : 'Off'
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

export function installCommandBar(host: Host) {
  const { root, profileId } = host
  const panel = root.querySelector<HTMLElement>('#command-bar')!
  const input = root.querySelector<HTMLInputElement>('#command-input')!
  const list = root.querySelector<HTMLUListElement>('#command-list')!
  let openTabs: OpenTab[] = [], marks: { url: string; title: string }[] = []
  let settings: Settings | null = null, ai: { button: boolean } | null = null
  let rows: Row[] = [], shown: Row[] = [], at = 0, turn = 0

  const send = (command: string, values: Record<string, unknown> = {}) => invoke(command, { profileId, ...values })
  const run = (action: string) => () => send('browser_run', { action })
  const say = async (work: Promise<unknown>, text: string) => { await work; host.showMessage(text) }

  function actions(): Row[] {
    const front = host.front(), live = Boolean(front?.currentUrl) && !front?.error, group = 'Actions'
    const row = (title: string, work: () => unknown, extra: Partial<Row> = {}): Row => ({ group, title, run: work, ...extra })
    const when = (ok: boolean, ...items: Row[]) => ok ? items : []
    return [
      row('New tab', host.newTab, { keys: 'Ctrl+T', first: true }),
      ...when(!front?.side, row('Split view', () => send('browser_split', { action: 'open' }), { keys: 'Alt+S', words: 'side by side two pages beside', first: true })),
      ...when(Boolean(front?.side),
        row('Swap the two pages', () => send('browser_split', { action: 'swap' }), { words: 'split view sides', first: true }),
        row('Separate split view', () => send('browser_split', { action: 'separate' }), { keys: 'Alt+S', words: 'close end two tabs', first: true })),
      row('Side panel', () => send('browser_panel', { action: 'toggle' }), { keys: 'Alt+P', words: 'show hide favourite sites chat music translator', first: true }),
      ...when(live, row('Add this page to the side panel', run('side-panel-add'), { words: 'favourite pin' })),
      ...when(live,
        row('Find on this page', host.find, { keys: 'Ctrl+F', words: 'search text', first: true }),
        row(host.bookmarkUrl() && marks.some(mark => mark.url === host.bookmarkUrl()) ? 'Edit this bookmark' : 'Bookmark this page', () => host.click('#bookmark'), { keys: 'Ctrl+D', words: 'save star favourite rename' }),
        row('Copy page address', run('copy-address'), { words: 'url link share' }),
        row('Reload', () => host.click('#reload'), { keys: 'Ctrl+R', words: 'refresh' }),
        row('Print', run('print'), { keys: 'Ctrl+P', words: 'pdf paper' }),
        row('Duplicate tab', run('duplicate-tab'), { words: 'copy' }),
        row('Zoom in', run('zoom-in'), { keys: 'Ctrl++', words: 'bigger larger text' }),
        row('Zoom out', run('zoom-out'), { keys: 'Ctrl+−', words: 'smaller text' }),
        row('Actual size', run('zoom-reset'), { keys: 'Ctrl+0', words: 'reset zoom 100' }),
        row('Summarise this page', run('ai-summary'), { words: 'ai summary short tldr' })),
      ...when(Boolean(front?.video), row('Float video', () => host.click('#float-video'), { words: 'picture in picture pip' })),
      row('Close tab', host.closeTab, { keys: 'Ctrl+W' }),
      row('Reopen closed tab', run('reopen-tab'), { keys: 'Ctrl+Shift+T', words: 'undo restore' }),
      row('Put other tabs to sleep', run('sleep-others'), { words: 'memory free' }),
      row('Full screen', run('full-screen'), { keys: 'F11' }),
      row('Start page', () => host.click('#home'), { keys: 'Alt+Home', words: 'home' }),
      row('Ask LEVI AI', run('ai-chat'), { keys: 'Alt+I', words: 'chat assistant' }),
      row('LEVI AI page', () => host.click('#ai-page-button'), { words: 'chat assistant settings' }),
      row('History', () => host.openLibrary('history'), { keys: 'Ctrl+H', words: 'visited pages' }),
      row('Bookmarks', () => host.openLibrary('bookmarks'), { keys: 'Ctrl+Shift+O', words: 'favourites saved edit rename' }),
      row('Downloads', () => host.click('#downloads-button'), { keys: 'Ctrl+J', words: 'files saved' }),
      row('Passwords', () => host.click('#passwords-button'), { words: 'logins saved password manager generate strong import export' }),
      row('Privacy Center', () => host.click('#privacy-button'), { words: 'cookies trackers permissions clear data settings' }),
      row('Shortcuts and gestures', () => host.click('#shortcuts-button'), { keys: 'F1', words: 'keyboard mouse help keys' }),
      row('New private window', () => host.click('#private-button'), { keys: 'Ctrl+Shift+N', words: 'incognito' }),
      row('Add a Space', () => host.click('#profile-add'), { words: 'profile new account' }),
      row('Manage Spaces', () => host.click('#profile-manage'), { words: 'profile rename delete' }),
      ...host.profiles().filter(profile => profile.id !== profileId).map(profile => row(`Open ${profile.name}`, () => invoke('open_profile', { profileId: profile.id, currentProfileId: profileId }), { detail: 'Space', words: 'switch profile window', mark: profile.avatar, fill: spaceFill(profile.accent) })),
    ]
  }

  function settingRows(): Row[] {
    const group = 'Settings'
    const result: Row[] = themes.map(theme => ({ group, title: `Theme: ${theme.name}`, words: `${theme.detail} look dark light colour appearance`, state: currentTheme() === theme.id ? 'In use' : '', run: () => setTheme(theme.id) }))
    result.push(
      { group, title: 'Motion effects', words: 'animation', state: onOff(motionOn()), run: () => setMotion(!motionOn()) },
      ...host.engines.map(engine => ({ group, title: `Search with ${engine.name}`, words: 'search engine default', state: host.engine() === engine.template ? 'In use' : '', run: () => { host.setEngine(engine.template); host.showMessage(`${engine.name} is now your search engine.`) } })),
    )
    if (!host.privateMode) result.push({ group, title: 'Search suggestions while typing', words: 'address bar autocomplete', state: onOff(host.suggestions()), run: () => { const on = !host.suggestions(); host.setSuggestions(on); host.showMessage(`Search suggestions are ${on ? 'on' : 'off'}.`) } })
    if (settings) {
      const { settings: privacy, sleepMinutes, floatOnSwitch, blockScams, showUsage } = settings
      const toggles: [string, string, string][] = [
        ['blockTrackers', 'Block ads and trackers', 'privacy'], ['blockThirdPartyCookies', 'Block third-party cookies', 'privacy'],
        ['blockPopups', 'Block pop-up windows', 'privacy popups'], ['answerBanners', 'Decline cookie banners', 'privacy consent'],
        ['javascriptEnabled', 'Allow JavaScript', 'privacy scripts'],
      ]
      for (const [key, title, words] of toggles) {
        const on = privacy[key] !== false
        result.push({ group, title, words, state: onOff(on), run: () => say(send('privacy_set_setting', { key, value: !on }), `${title}: ${onOff(!on).toLowerCase()}.`) })
      }
      const preference = (key: string, value: unknown, text: string) => () => say(send('browser_set_preference', { key, value }), text)
      result.push(
        { group, title: 'Show memory and storage', words: 'ram usage performance task manager disk', state: onOff(showUsage), run: preference('showUsage', !showUsage, `Memory and storage: ${onOff(!showUsage).toLowerCase()}.`) },
        { group, title: 'Warn before scam sites', words: 'security phishing', state: onOff(blockScams), run: preference('blockScams', !blockScams, `Scam warnings: ${onOff(!blockScams).toLowerCase()}.`) },
        { group, title: 'Float videos when I switch tabs', words: 'picture in picture', state: onOff(floatOnSwitch), run: preference('floatOnSwitch', !floatOnSwitch, `Floating videos: ${onOff(!floatOnSwitch).toLowerCase()}.`) },
        ...[-1, 0, 5, 15, 30, 60, 120].map(minutes => ({
          group, title: minutes === -1 ? 'Sleep tabs automatically' : minutes ? `Sleep tabs after ${minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : '2 hours'}` : 'Never sleep tabs', words: 'memory idle unused', state: sleepMinutes === minutes ? 'In use' : '',
          run: preference('sleepMinutes', minutes, minutes ? 'Sleep time changed.' : 'Tabs stay awake.'),
        })),
      )
    }
    const button = ai?.button !== false
    if (ai) result.push({ group, title: 'Floating AI button', words: 'chat assistant', state: onOff(button), run: () => say(send('ai_button', { on: !button }), `The AI button is ${button ? 'hidden' : 'shown'}.`) })
    return result
  }

  function collect() {
    const here = host.front()
    rows = [
      ...actions(), ...(host.more?.() ?? []),
      ...openTabs.map(tab => ({
        group: 'Open tabs', title: tab.title || (tab.url ? hostOf(tab.url) : 'New tab'), detail: tab.url ? hostOf(tab.url) : 'Empty tab', words: `${tab.url} ${tab.profileName}`,
        state: tab.profileId === profileId ? tab.tabId === here?.id ? 'This tab' : '' : tab.profileName, mark: (tab.title || hostOf(tab.url) || '+')[0]?.toUpperCase(), fill: spaceFill(tab.accent),
        run: () => tab.profileId === profileId ? send('browser_select_tab', { tabId: tab.tabId }) : send('browser_focus_tab', { targetProfileId: tab.profileId, tabId: tab.tabId }),
      })),
      ...marks.map(mark => ({ group: 'Bookmarks', title: mark.title || hostOf(mark.url), detail: hostOf(mark.url), words: mark.url, mark: '★', run: () => host.navigate(mark.url) })),
      ...settingRows(),
    ]
  }

  function paint() {
    const query = input.value.trim()
    let found: Row[]
    if (!query) found = [...rows.filter(row => row.group === 'Open tabs').slice(0, 12), ...rows.filter(row => row.first)]
    else {
      const ranked = rows.map((row, order) => ({ row, order, points: score(query, row.title, `${row.detail ?? ''} ${row.words ?? ''} ${row.group}`) })).filter(item => item.points).sort((a, b) => b.points - a.points || a.order - b.order).slice(0, 40)
      // The best match decides which group comes first; rows keep their order inside a group.
      const groups = [...new Set(ranked.map(item => item.row.group))]
      found = groups.flatMap(group => ranked.filter(item => item.row.group === group).slice(0, 8).map(item => item.row))
      const engine = host.engines.find(item => item.template === host.engine())?.name ?? 'the web'
      found.push({ group: 'Web', title: query, detail: `Open the address, or search ${engine}`, mark: '⌕', run: () => host.navigate(query) })
    }
    shown = found
    at = Math.max(0, Math.min(at, shown.length - 1))
    let group = ''
    list.replaceChildren(...shown.flatMap((row, i) => {
      const li = document.createElement('li'); li.setAttribute('role', 'presentation')
      const button = document.createElement('button')
      button.type = 'button'; button.id = `command-${i}`; button.className = `overlay-row${i === at ? ' is-active' : ''}`; button.tabIndex = -1
      button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(i === at))
      const mark = document.createElement('span'); mark.className = 'command-icon'; mark.setAttribute('aria-hidden', 'true')
      if (row.mark) mark.textContent = row.mark; else mark.innerHTML = icon(row.group === 'Settings' ? 'settings' : 'command')
      if (row.fill) mark.style.setProperty('--row-fill', row.fill)
      const strong = document.createElement('strong'); strong.textContent = row.title
      button.append(mark, strong)
      if (row.detail) { const small = document.createElement('small'); small.textContent = row.detail; button.append(small) }
      const state = document.createElement('span'); state.className = 'command-state'
      if (row.keys) state.append(...row.keys.split(/(?<=.)\+(?=.)/).map(key => { const kbd = document.createElement('kbd'); kbd.textContent = key; return kbd }))
      else state.textContent = row.state ?? ''
      button.append(state)
      button.addEventListener('mousemove', () => mark_(i))
      button.addEventListener('click', () => void choose(row))
      li.append(button)
      if (row.group === group) return [li]
      group = row.group
      const heading = document.createElement('li'); heading.className = 'command-group'; heading.setAttribute('role', 'presentation'); heading.textContent = group
      return [heading, li]
    }))
    mark_(at, true)
  }
  function mark_(index: number, scroll = false) {
    at = index
    for (const [i, row] of [...list.querySelectorAll('.overlay-row')].entries()) { row.classList.toggle('is-active', i === at); row.setAttribute('aria-selected', String(i === at)) }
    input.setAttribute('aria-activedescendant', shown.length ? `command-${at}` : '')
    if (scroll) list.querySelector('.is-active')?.scrollIntoView({ block: at ? 'nearest' : 'end' })
  }
  async function choose(row: Row) {
    set(false)
    try { await row.run() } catch (error) { host.showMessage(plainError(error)) }
  }

  function set(open: boolean) {
    if (open) host.closeOthers()
    if (panel.hidden === !open) return
    panel.hidden = !open
    host.setOverlay('command-bar', open)
    if (!open) return
    const now = ++turn
    input.value = ''; at = 0; openTabs = []; collect(); paint()
    requestAnimationFrame(() => input.focus())
    // Each part shows as soon as it is there; a missing one only leaves its rows out.
    const part = <T>(work: Promise<T>, keep: (value: T) => void) => void work.then(value => { if (now === turn && !panel.hidden) { keep(value); collect(); paint() } }).catch(() => undefined)
    part(invoke<OpenTab[]>('browser_all_tabs', { profileId }), found => {
      // This Space first, then the others; the tab in front goes last within its Space.
      openTabs = found.sort((a, b) => Number(b.profileId === profileId) - Number(a.profileId === profileId) || Number(a.active) - Number(b.active))
    })
    part(invoke<{ url: string; title: string }[]>('browser_bookmarks', { profileId }), found => { marks = found })
    part(invoke<Settings>('privacy_snapshot', { profileId }), found => { settings = found })
    part(invoke<{ button: boolean }>('ai_status', { profileId }), found => { ai = found })
  }
  input.addEventListener('input', () => { at = 0; paint() })
  input.addEventListener('keydown', event => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step && shown.length) { event.preventDefault(); mark_((at + step + shown.length) % shown.length, true) }
    else if (event.key === 'Enter') { event.preventDefault(); const row = shown[at]; if (row) void choose(row) }
  })
  document.addEventListener('pointerdown', event => { if (!panel.hidden && !panel.contains(event.target as Node) && !(event.target as Element).closest?.('#command-button')) set(false) })

  return { set, isOpen: () => !panel.hidden }
}
