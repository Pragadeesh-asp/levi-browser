import { bookmarkIcon } from './bookmark-icons'
import { mountTide } from './tide'
import { invoke, listen } from './runtime'
import { createProfileDialog, type BrowserProfile } from './profile-management'
import { installBrowserTools } from './browser-panels'
import { installImport } from './import-ui'
import { applySpaceColour, backdrop, edgeResize, reducedMotion as motionReduced, spaceFill, swatchPicker, themeSettings, toaster, windowControls } from './appearance'
import { icon } from './icons'
import { mountChat } from './ai-chat'
import { installPageViews, type Layout, type PanelState, type Peek } from './page-views'
import { createAddressDialog } from './address-dialog'
import { installCommandBar, type Row } from './command-bar'
import { installCalm } from './calm-ui'
import { installToolsMenu } from './tools-menu'
import { installExtensionsUI } from './extensions-ui'
import { installUsage } from './usage'
import { installPrompts } from './prompts-ui'
import './page-browser.css'

type NavigationState = {
  currentUrl: string | null
  pendingUrl?: string | null
  failedUrl: string | null
  entries: string[]
  index: number | null
  isLoading: boolean
  error: string | null
  page: 'home' | 'ai' | null
  scam: { host: string; imitates: string | null; adult: boolean } | null
}

type Tab = {
  id: string
  title: string | null
  faviconUri: string | null
  currentUrl: string | null
  lifecycle: 'empty' | 'creating' | 'ready' | 'closing'
  loading: boolean
  error: string | null
  sleeping?: boolean
  video?: boolean
  page?: 'home' | 'ai' | null
  side: 'left' | 'right' | null
  shown: boolean
  audible: boolean
  muted: boolean
  pinned: boolean
  group: string | null
  readable: boolean
  reader: boolean
  covered: boolean
}
type TabGroup = { id: string; name: string; colour: string; collapsed: boolean }

type TabsState = { profileId: string; activeTabId: string; tabs: Tab[]; peek: Peek | null; groups: TabGroup[]; vertical: boolean; look: string | null }
type NavigationEvent = { profileId: string; state: NavigationState }

const profileId = document.documentElement.dataset.profile || new URLSearchParams(location.search).get('profile') || ''
if (!/^[a-z0-9-]{1,80}$/.test(profileId)) throw new Error('Invalid browser profile identifier.')
const privateMode = new URLSearchParams(location.search).get('private') === '1'
const searchKey = 'levi-browser-search-template'
const defaultSearch = 'https://www.google.com/search?q={query}'
const root = document.querySelector<HTMLDivElement>('#browser')!

root.innerHTML = `
  <nav class="tab-strip" aria-label="Browser tabs" data-drag-region>
    <button class="space-chip lift" id="profile-menu-button" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="profile-menu" title="Spaces and Space colour"><span class="av" id="space-avatar" aria-hidden="true">L</span><span class="label" id="profile-chip-label">Space</span><span class="caret" aria-hidden="true">▾</span></button>
    <div id="tabs" class="tabs" data-drag-region></div>
    <button id="new-tab" class="new-tab lift" type="button" title="New tab (Ctrl+T)" aria-label="New tab">+</button>
    <strong class="side-title" id="side-tabs-title" data-drag-region hidden></strong>
    <div class="drag-space" data-drag-region></div>
  </nav>
  <header class="browser-toolbar">
    <div class="nav-controls" aria-label="Navigation controls">
      <button class="icon-button lift" id="back" aria-label="Back" title="Back" disabled>${icon('back')}</button>
      <button class="icon-button lift" id="forward" aria-label="Forward" title="Forward" disabled>${icon('forward')}</button>
      <button class="icon-button lift" id="reload" aria-label="Reload" title="Reload" disabled>${icon('reload')}</button>
      <button class="icon-button lift stop-button" id="stop" aria-label="Stop loading" title="Stop loading" hidden>${icon('stop')}</button>
      <button class="icon-button lift" id="home" aria-label="Home" title="Home: LEVI start page (Alt+Home)">${icon('home')}</button>
    </div>
    <div class="address-form" id="address-form">
      <span class="site-pill" id="site-pill" aria-hidden="true">⌕ Search</span>
      <input id="address" type="text" autocomplete="off" spellcheck="false" placeholder="Search or enter a website address" aria-label="Search or enter a website address" />
      <button class="engine-button" id="engine-button" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="engine-menu" title="Search engine for typed searches"><span class="engine-mark" id="engine-mark" aria-hidden="true"></span><span id="engine-name"></span>${icon('chevron')}</button>
      <button class="bookmark-button" id="bookmark" type="button" aria-label="Bookmark this page" aria-pressed="false" title="Bookmark this page" disabled>☆</button>
      <button class="go-button lift" type="button" aria-label="Go" title="Go (Enter)">Go →</button>
      <div class="suggest-panel" id="suggest-panel" hidden>
        <ul class="suggest-list" id="suggest-list" role="listbox" aria-label="Address suggestions"></ul>
        <footer class="suggest-foot"><span id="suggest-note"></span><button type="button" id="suggest-toggle"></button></footer>
      </div>
    </div>
    <div class="toolbar-tools">
      <button class="icon-button lift named-button" id="ai-page-button" type="button" aria-label="LEVI AI" title="Open the LEVI AI page">${icon('ai')}<span>AI</span></button>
      <button class="icon-button lift" id="float-video" type="button" aria-label="Float video" title="Float this video above your other windows" hidden>${icon('float')}</button>
      <button class="icon-button lift" id="panel-button" type="button" aria-label="Side panel" aria-expanded="false" title="Side panel: keep a site open beside your pages (Alt+P)">${icon('panel')}</button>
      <button class="icon-button lift" id="split-button" type="button" aria-label="Split view" title="Split view: two pages side by side (Alt+S)">${icon('split')}</button>
      <button class="icon-button lift" id="command-button" type="button" aria-label="Command bar" title="Command bar: actions, open tabs and settings (Ctrl+Shift+K)">${icon('command')}</button>
      <button class="icon-button lift" id="library-button" type="button" aria-label="History and bookmarks" title="History and bookmarks (Ctrl+H)">${icon('library')}</button>
      <button class="icon-button lift theme-button" id="theme-button" type="button" aria-label="Theme" aria-haspopup="true" aria-expanded="false" aria-controls="theme-panel" title="Theme and motion">${icon('theme')}</button>
    </div>
  </header>
  <nav id="marks-bar" aria-label="Bookmarks bar">
    <button id="marks-toggle" type="button" aria-expanded="false" aria-controls="marks-list" aria-label="Expand bookmarks" title="Expand bookmarks">▾</button>
    <div id="marks-list"></div>
    <button id="marks-mode" type="button"></button>
    <button id="marks-library" type="button">All bookmarks</button>
  </nav>
  <form class="find-bar" id="find-bar" role="search" aria-label="Find on this page" hidden>
    <input id="find-input" type="text" autocomplete="off" spellcheck="false" placeholder="Find on this page" aria-label="Find on this page" />
    <span id="find-count" aria-live="polite"></span>
    <button type="button" class="icon-button lift" id="find-previous" aria-label="Previous match" title="Previous match (Shift+Enter)">${icon('up')}</button>
    <button type="submit" class="icon-button lift" id="find-next" aria-label="Next match" title="Next match (Enter)">${icon('chevron')}</button>
    <button type="button" class="icon-button lift" id="find-close" aria-label="Close find" title="Close (Esc)">${icon('stop')}</button>
  </form>
  <aside class="tab-column" id="tab-column" aria-label="Browser tabs" hidden></aside>
  <div class="load-bar" id="load-bar" aria-hidden="true"><i></i></div>
  <div class="space-frame" aria-hidden="true"></div>
  <section class="overlay-panel library-panel" id="library-panel" hidden aria-label="History and bookmarks">
    <header class="overlay-head">
      <div class="library-tabs" role="tablist">
        <button type="button" role="tab" id="library-tab-history" aria-selected="true">History</button>
        <button type="button" role="tab" id="library-tab-bookmarks" aria-selected="false">Bookmarks</button>
        <button type="button" role="tab" id="library-tab-tidied" aria-selected="false">Tidied</button>
      </div>
      <input id="library-filter" type="search" autocomplete="off" spellcheck="false" placeholder="Filter by title or address" aria-label="Filter" />
      <button type="button" class="neo-btn lift" id="library-import" hidden>Import or export</button>
      <button type="button" class="neo-btn danger lift subtle-button" id="library-clear">Clear history</button>
      <button type="button" class="icon-button lift" id="library-close" aria-label="Close">×</button>
    </header>
    <div class="import-box" id="import-box" hidden></div>
    <ul class="overlay-list" id="library-list"></ul>
  </section>
  <section class="overlay-panel command-bar" id="command-bar" hidden aria-label="Command bar">
    <header class="overlay-head"><span class="overlay-mark" aria-hidden="true">⌕</span><input id="command-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Run an action, find a tab or change a setting" aria-label="Run an action, find a tab or change a setting" aria-controls="command-list" /><kbd>Esc</kbd></header>
    <ul class="overlay-list" id="command-list" role="listbox" aria-label="Results"></ul>
  </section>
  <section class="pop-panel profile-menu" id="profile-menu" hidden aria-label="Spaces">
    <h3>Spaces</h3>
    <div id="profile-menu-list"></div>
    <h3 style="margin-top:14px">Colour for <span id="profile-current-name"></span></h3>
    <div id="space-colour"></div>
    <div class="menu-actions"><button id="profile-add" type="button" class="neo-btn yellow lift">＋ Add Space</button><button id="profile-manage" type="button" class="neo-btn lift">Manage Spaces</button></div>
  </section>
  <section class="pop-panel engine-menu" id="engine-menu" hidden aria-label="Search engine">
    <h3>Search with</h3>
    <div id="engine-list" role="listbox" aria-label="Search engine"></div>
    <p>Used for anything you type that isn't an address.</p>
  </section>
  <section class="pop-panel theme-panel" id="theme-panel" hidden aria-label="Theme">
    <h3>Theme</h3>
  </section>
  <div class="page-slot" id="page-slot">
  <main class="browser-empty" id="empty-state">
    <div class="nt-main">
      <section class="glass sheen nt-hero">
        <span class="eyebrow"><span class="live-dot" aria-hidden="true"></span><span id="empty-space">Space · signed in separately</span></span>
        <h1>Where to,<br /><em id="hero-name">friend</em>?</h1>
        <p class="empty-copy">Every tab in this Space keeps its own sign-ins, cookies and history, apart from your other Spaces.</p>
        <form class="big-search" id="big-search"><span aria-hidden="true">⌕</span><input id="big-search-input" type="text" autocomplete="off" spellcheck="false" placeholder="Search or type an address" aria-label="Search or type an address" /><button class="neo-btn primary lift" type="submit">Search</button></form>
        <div class="tiles" id="tiles" aria-label="Bookmarks in this Space"></div>
      </section>
    </div>
    <aside class="nt-side">
      <section class="glass nt-card"><h2>Open Spaces <span class="eyebrow"><span class="live-dot" aria-hidden="true"></span>live</span></h2><div id="running"></div></section>
      <section class="glass nt-card"><h2>Pick up</h2>
        <button type="button" class="neo-btn teal lift restore-session" id="restore-session" hidden></button>
        <div class="empty-shortcut"><kbd>Ctrl</kbd><kbd>L</kbd><span>Address bar</span></div>
        <div class="empty-shortcut"><kbd>Ctrl</kbd><kbd>T</kbd><span>New tab</span></div>
        <div class="empty-shortcut"><kbd>Ctrl</kbd><kbd>⇧</kbd><kbd>K</kbd><span>Command bar</span></div>
        <div class="empty-shortcut"><kbd>Alt</kbd><kbd>S</kbd><span>Split view</span></div>
        <div class="empty-shortcut"><kbd>Alt</kbd><kbd>P</kbd><span>Side panel</span></div>
        <div class="empty-shortcut"><kbd>Ctrl</kbd><kbd>H</kbd><span>History</span></div>
      </section>
    </aside>
  </main>
  <main class="ai-host" id="ai-host" aria-label="LEVI AI" hidden></main>
  <section class="navigation-error" id="navigation-error" aria-live="polite" aria-labelledby="navigation-error-title" hidden>
    <article class="navigation-error-card">
      <span class="eyebrow"><span class="live-dot" aria-hidden="true"></span><span id="navigation-error-kind">Navigation problem</span></span>
      <h1 id="navigation-error-title">This page couldn’t load</h1>
      <p id="navigation-error-message"></p>
      <code id="navigation-error-url"></code>
      <div class="navigation-error-actions">
        <button class="neo-btn primary lift" id="navigation-error-retry" type="button">Try again</button>
        <button class="tide-home" type="button">Home</button>
        <button class="neo-btn primary lift" id="scam-back" type="button">Go back to safety</button>
        <button class="neo-btn danger lift" id="scam-open" type="button">Open it anyway</button>
      </div>
    </article>
  </section>
  </div>
`
root.before(backdrop())
root.querySelector('.tab-strip')!.append(windowControls())
const usage = installUsage({ strip: root.querySelector('.tab-strip')!, tabs: root.querySelector('#tabs')!, profileId })
root.querySelector('#theme-panel')!.append(themeSettings())
edgeResize()

const address = root.querySelector<HTMLInputElement>('#address')!
const engines = [
  { name: 'Google', template: defaultSearch, mark: 'G', colour: '#8EC5FF' },
  { name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={query}', mark: 'D', colour: '#FFB067' },
  { name: 'Bing', template: 'https://www.bing.com/search?q={query}', mark: 'B', colour: '#6ED3C5' },
]
const searchEngine = { value: defaultSearch }
const emptyState = root.querySelector<HTMLElement>('#empty-state')!
const navigationError = root.querySelector<HTMLElement>('#navigation-error')!
let tideKey = ''
let clearTide: (() => void) | undefined
navigationError.querySelector('.tide-home')!.addEventListener('click', () => root.querySelector<HTMLButtonElement>('#home')!.click())
const navigationErrorMessage = root.querySelector<HTMLParagraphElement>('#navigation-error-message')!
const navigationErrorUrl = root.querySelector<HTMLElement>('#navigation-error-url')!
const navigationRetry = root.querySelector<HTMLButtonElement>('#navigation-error-retry')!
const scamBack = root.querySelector<HTMLButtonElement>('#scam-back')!
const scamOpen = root.querySelector<HTMLButtonElement>('#scam-open')!
const aiHost = root.querySelector<HTMLElement>('#ai-host')!
const aiChat = mountChat(aiHost, profileId, 'page')
const tabsElement = root.querySelector<HTMLDivElement>('#tabs')!
const profileMenu = root.querySelector<HTMLElement>('#profile-menu')!
const profileMenuButton = root.querySelector<HTMLButtonElement>('#profile-menu-button')!
const suggestPanel = root.querySelector<HTMLDivElement>('#suggest-panel')!
const suggestList = root.querySelector<HTMLUListElement>('#suggest-list')!
const suggestNote = root.querySelector<HTMLSpanElement>('#suggest-note')!
const suggestToggle = root.querySelector<HTMLButtonElement>('#suggest-toggle')!
let tabsState: TabsState | null = null
let renderedTabIds: Set<string> | null = null
let browserTools: ReturnType<typeof installBrowserTools> | null = null
let toolsMenu: ReturnType<typeof installToolsMenu> | null = null
let extensionsUi: ReturnType<typeof installExtensionsUI> | null = null
const restoreButton = root.querySelector<HTMLButtonElement>('#restore-session')!
const suggestKey = 'levi-browser-suggest-remote'
const suggestIcons: Record<SuggestRow['kind'], string> = { site: '↗', search: '⌕', bookmark: '★', history: '↺', suggestion: '⌕', ai: '✦' }
let suggestOnline = !privateMode && localStorage.getItem(suggestKey) !== 'off'
let suggestOpen = false
let localRows: SuggestRow[] = []
let remoteRows: SuggestRow[] = []
let suggestSelected = 0
let suggestTyped = ''
let suggestFor = ''
let suggestRun = 0
let localReadyRun = 0
let suggestTimer = 0
if (privateMode) {
  root.classList.add('private-window')
  root.querySelector('.tab-strip')!.insertAdjacentHTML('beforeend', '<span class="private-badge" title="This window uses a temporary, isolated session">Private</span>')
  root.querySelector<HTMLElement>('.empty-copy')!.textContent = 'This private window uses a temporary session. Pages, cookies and history are discarded when it closes.'
}

/* ---------- Panels drawn over the page ----------
 * Pages are native views above this toolbar, so while any panel is open the
 * active page is hidden and shown again when the last one closes. */
const openOverlays = new Set<string>()
function setOverlay(name: string, open: boolean) {
  const before = openOverlays.size
  if (open) openOverlays.add(name); else openOverlays.delete(name)
  if ((before === 0) !== (openOverlays.size === 0)) {
    void invoke('browser_set_overlay', { profileId, open: openOverlays.size > 0 }).catch(error => showMessage(String(error)))
  }
}

function closeTabAnimated(tabId: string) {
  const run = () => void invoke('browser_close_tab', { profileId, tabId }).catch((error) => showMessage(String(error)))
  const item = tabsElement.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(tabId)}"]`)
  if (!item || motionReduced()) { run(); return }
  item.classList.add('tab-leaving')
  window.setTimeout(run, 150)
}

/* ---------- Search engine picker ---------- */
const engineButton = root.querySelector<HTMLButtonElement>('#engine-button')!
const engineMenu = root.querySelector<HTMLElement>('#engine-menu')!
const engineList = root.querySelector<HTMLElement>('#engine-list')!
const currentEngine = () => engines.find(engine => engine.template === searchEngine.value) ?? engines[0]
const engineName = () => currentEngine().name
function paintEngine() {
  const current = currentEngine()
  const mark = root.querySelector<HTMLElement>('#engine-mark')!
  mark.textContent = current.mark; mark.style.background = current.colour
  root.querySelector('#engine-name')!.textContent = current.name
  engineButton.setAttribute('aria-label', `Search engine: ${current.name}`)
  engineList.replaceChildren(...engines.map(engine => {
    const row = document.createElement('button')
    row.type = 'button'; row.className = 'space-row engine-row'
    row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(engine === current))
    row.innerHTML = `<span class="engine-mark" aria-hidden="true"></span><span class="engine-label"></span>${engine === current ? icon('check') : ''}`
    const rowMark = row.querySelector<HTMLElement>('.engine-mark')!
    rowMark.textContent = engine.mark; rowMark.style.background = engine.colour
    row.querySelector('.engine-label')!.textContent = engine.name
    row.addEventListener('click', () => {
      searchEngine.value = engine.template
      localStorage.setItem(searchKey, engine.template)
      paintEngine(); setEngineMenu(false)
      showMessage(`${engine.name} is now your search engine.`)
    })
    return row
  }))
}
function setEngineMenu(open: boolean) {
  if (engineMenu.hidden === !open) return
  if (open) {
    setLibrary(false); setCommandBar(false); setProfileMenu(false); setThemePanel(false); setSuggest(false); browserTools?.closeAll()
    const box = engineButton.getBoundingClientRect()
    engineMenu.style.right = `${Math.max(12, window.innerWidth - box.right - 8)}px`
  }
  engineMenu.hidden = !open
  engineButton.setAttribute('aria-expanded', String(open))
  setOverlay('engine', open)
  if (open) engineList.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
}
const savedSearch = localStorage.getItem(searchKey)
searchEngine.value = engines.some(engine => engine.template === savedSearch) ? savedSearch! : defaultSearch
paintEngine()
engineButton.addEventListener('click', () => setEngineMenu(engineMenu.hidden !== false))
engineMenu.addEventListener('keydown', event => {
  const rows = [...engineList.querySelectorAll<HTMLButtonElement>('button')]
  const at = rows.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); rows[(at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus() }
  else if (event.key === 'Escape') { event.preventDefault(); setEngineMenu(false); engineButton.focus() }
})
document.addEventListener('pointerdown', event => { if (!engineMenu.contains(event.target as Node) && !engineButton.contains(event.target as Node)) setEngineMenu(false) })
// Another Space window changed the engine: all windows share one choice.
window.addEventListener('storage', event => {
  if (event.key !== searchKey || !engines.some(engine => engine.template === event.newValue)) return
  searchEngine.value = event.newValue!; paintEngine()
})

const showMessage = toaster()
browserTools = installBrowserTools(
  root, profileId, setOverlay, showMessage,
  () => tabsState?.tabs.find(tab => tab.id === tabsState?.activeTabId)?.currentUrl ?? null,
  () => { setLibrary(false); setCommandBar(false); setProfileMenu(false); setThemePanel(false); setEngineMenu(false); calmUi.close(); promptsUi.close() },
)

/* ---------- Names and addresses of bookmarks and side panel sites ---------- */
const addressDialog = createAddressDialog(open => setOverlay('address-dialog', open))
function editBookmark(mark: { url: string; title: string }) {
  closePanels()
  addressDialog.open({
    heading: 'Edit bookmark', eyebrow: 'Bookmark', name: mark.title, url: mark.url, nameHint: hostOf(mark.url),
    save: (name, url) => invoke('browser_edit_bookmark', { profileId, url: mark.url, title: name, newUrl: url }),
    remove: async () => { await invoke('browser_toggle_bookmark', { profileId, url: mark.url, title: mark.title }); showMessage('Bookmark removed.') },
  })
}
async function bookmarksChanged() {
  if (!marksBar.hidden) void renderMarks()
  if (!emptyState.hidden) void paintNewTab()
  if (!libraryPanel.hidden && libraryView === 'bookmarks') void loadLibrary()
  await refreshBookmark(bookmarkUrl)
}
const pageViews = installPageViews(root, profileId, showMessage, addressDialog, closePanels)
const calmUi = installCalm({ root, profileId, showMessage, setOverlay, closePanels, front: () => frontTab() ?? null })
extensionsUi = installExtensionsUI({ root, profileId, privateMode, setOverlay, showMessage, closePanels })
toolsMenu = installToolsMenu({ root, profileId, privateMode, setOverlay, showMessage, closePanels, find: () => void openFind(), openExtensions: extensionsUi.open, usageOn: usage.on, importBookmarks: () => { setLibrary(true, 'bookmarks'); bookmarkImport.open() } })
const promptsUi = installPrompts({ root, profileId, privateMode, showMessage, setOverlay, closePanels })

/* ---------- Load bar in the Space colour ----------
 * WebView2 reports only "loading" and "done", so the bar creeps towards 90% while a page
 * loads and runs to the end when it finishes. */
const loadBar = root.querySelector<HTMLDivElement>('#load-bar')!
const loadFill = loadBar.querySelector('i')!
let loadTimer = 0
let loadWidth = 0
function setLoading(loading: boolean) {
  if (loading) {
    if (loadBar.classList.contains('active')) return
    loadBar.classList.add('active'); loadWidth = 6; loadFill.style.width = `${loadWidth}%`
    window.clearInterval(loadTimer)
    loadTimer = window.setInterval(() => { loadWidth += (90 - loadWidth) * 0.08; loadFill.style.width = `${loadWidth}%` }, 160)
  } else if (loadBar.classList.contains('active')) {
    window.clearInterval(loadTimer)
    loadFill.style.width = '100%'
    window.setTimeout(() => { loadBar.classList.remove('active'); loadFill.style.width = '0' }, 320)
  }
}

/* ---------- Site pill: where the address bar points ---------- */
const sitePill = root.querySelector<HTMLSpanElement>('#site-pill')!
function paintSitePill(url: string | null, opening = false) {
  let text = '⌕ Search', insecure = false
  if (url && /^https?:\/\//.test(url)) {
    try { const parsed = new URL(url); insecure = parsed.protocol === 'http:'; text = `${insecure ? '⚠' : '🔒'} ${parsed.hostname.replace(/^www\./, '')}` } catch { /* keep Search */ }
  }
  if (url?.startsWith('file:')) text = '📄 File'
  if (opening) { text = '… Opening'; insecure = false }
  const [mark, ...name] = text.split(' '), label = document.createElement('span')
  label.textContent = name.join(' ')
  sitePill.replaceChildren(mark, label)
  sitePill.classList.toggle('insecure', insecure)
  sitePill.title = insecure ? 'Not secure: this page is not encrypted' : ''
}

function fileName(url: string) { const name = url.split(/[?#]/)[0].split('/').pop() ?? ''; try { return decodeURIComponent(name) } catch { return name } }
function initial(text: string) { return (text.trim().replace(/^www\./i, '')[0] ?? '·').toUpperCase() }

function activeTabId() { return tabsState?.activeTabId ?? '' }

// What the bar last showed, and the tab whose address is being typed over right now.
let shownPlace = '', typingIn: string | null = null
function updateNavigation(state: NavigationState) {
  const currentUrl = state.currentUrl && state.currentUrl !== 'about:blank' ? state.currentUrl : null
  const failedUrl = state.failedUrl ?? (state.error ? currentUrl : null)
  // An address that was just opened shows at once, before its page answers. Text being typed stays.
  const pending = state.pendingUrl ?? null, shown = pending ?? currentUrl ?? '', place = `${activeTabId()} ${shown}`
  const focused = document.activeElement === address
  if (!suggestOpen && !(focused && typingIn === activeTabId()) && (place !== shownPlace || !focused)) { address.value = shown; typingIn = null }
  shownPlace = place
  navigationError.hidden = !(state.error && failedUrl)
  navigationErrorMessage.textContent = state.error ?? ''
  navigationErrorUrl.textContent = failedUrl ?? ''
  const { scam } = state
  navigationError.classList.toggle('is-scam', Boolean(scam))
  const issue = state.error ?? ''
  const water = !navigationError.hidden && !scam && !/certificat|ERR_CERT|blocked|SSL|security|dangerous|unsafe/i.test(issue)
    && /network error|ERR_|couldn.t find|couldn.t connect|timed out|connection|404 not found/i.test(issue)
  const word = !water ? '' : /ERR_NAME|DNS|couldn.t find/i.test(issue) ? 'DNS'
    : /ERR_INTERNET_DISCONNECTED|network error -106/i.test(issue) ? 'OFF'
    : /timed out|ERR_TIMED_OUT/i.test(issue) ? '408' : /404 not found/i.test(issue) ? '404' : 'SOS'
  if (word !== tideKey) {
    clearTide?.()
    clearTide = word ? mountTide(navigationError,word,motionReduced) : undefined
    tideKey = word
  }
  if (!word) root.querySelector('#navigation-error-kind')!.textContent = scam?.adult ? 'Blocked' : scam ? 'Scam warning' : 'Navigation problem'
  if (!word) root.querySelector('#navigation-error-title')!.textContent = scam?.adult ? 'LEVI blocks adult sites' : scam ? 'This site may be a scam' : 'This page couldn’t load'
  navigationRetry.hidden = Boolean(scam); scamBack.hidden = !scam; scamOpen.hidden = !scam || scam.adult
  scamBack.textContent = scam?.adult ? 'Go back' : 'Go back to safety'
  const wasEmpty = !emptyState.hidden, hadAi = !aiHost.hidden
  aiHost.hidden = state.page !== 'ai'
  emptyState.hidden = Boolean(currentUrl) || !aiHost.hidden
  document.documentElement.classList.toggle('reading-page', Boolean(currentUrl || pending))
  if (!aiHost.hidden && !hadAi) void aiChat.start()
  if (!emptyState.hidden && !wasEmpty) void paintNewTab()
  setLoading(state.isLoading)
  paintSitePill(state.error ? null : currentUrl, Boolean(pending))
  if (state.error) sitePill.replaceChildren('⚠ Load failed')
  sitePill.classList.toggle('failed', Boolean(state.error))
  if (state.error) sitePill.title = state.error
  root.querySelector<HTMLButtonElement>('#back')!.disabled = state.index === null || state.index <= 0
  root.querySelector<HTMLButtonElement>('#forward')!.disabled = state.index === null || state.index + 1 >= state.entries.length
  root.querySelector<HTMLButtonElement>('#reload')!.disabled = !currentUrl
  root.querySelector<HTMLButtonElement>('#stop')!.hidden = !state.isLoading
  if (state.error && !failedUrl) showMessage(state.error)
  void refreshBookmark(state.error ? null : currentUrl)
}

navigationRetry.addEventListener('click', () => {
  const failedUrl = navigationErrorUrl.textContent?.trim()
  if (failedUrl) void navigate(failedUrl)
})

for (const [choice, open] of [[scamBack, false], [scamOpen, true]] as const) choice.addEventListener('click', () => {
  void invoke('browser_scam_choice', { profileId, open }).catch(error => showMessage(String(error)))
})

/* ---------- Bookmark star ---------- */
const bookmarkButton = root.querySelector<HTMLButtonElement>('#bookmark')!
const marksBar = root.querySelector<HTMLElement>('#marks-bar')!
const marksToggle = root.querySelector<HTMLButtonElement>('#marks-toggle')!
const marksList = root.querySelector<HTMLElement>('#marks-list')!
const marksMode = root.querySelector<HTMLButtonElement>('#marks-mode')!
const marksKey = 'levi.marks.icons.' + profileId
let iconsOnly = localStorage.getItem(marksKey) === '1'
let expanded = false
let lastBarHeight = 0
function updateMarkHeight() {
  const height = marksBar.offsetHeight
  if (height === lastBarHeight || !height) return
  lastBarHeight = height
  document.documentElement.style.setProperty('--marks-height', height+'px')
  void invoke('browser_bookmark_bar',{profileId,height}).catch(error=>showMessage(String(error)))
}
function setMarksExpanded(open:boolean) {
  expanded=open
  marksBar.classList.toggle('expanded',open)
  marksToggle.setAttribute('aria-expanded',String(open))
  marksToggle.title=open?'Collapse bookmarks':'Expand bookmarks'
  marksToggle.setAttribute('aria-label',marksToggle.title)
  marksToggle.textContent=open?'▴':'▾'
  if(!open) marksList.scrollTop=0
  updateMarkHeight()
}
function updateMarkMode() {
  marksBar.classList.toggle('icons-only', iconsOnly)
  marksMode.setAttribute('aria-pressed',String(iconsOnly))
  marksMode.title=iconsOnly?'Show icons and names':'Show icons only'
  marksMode.setAttribute('aria-label',marksMode.title)
  marksMode.innerHTML=iconsOnly?'Aa':icon('tools')
  updateMarkHeight()
}
function markIcon(el:HTMLElement, mark:Bookmark) {
  const src = bookmarkIcon(mark.url,mark.favicon)
  if(!src) return
  const image = document.createElement('img')
  image.alt=''
  image.addEventListener('error',()=>{el.textContent=initial(mark.title || hostOf(mark.url))})
  image.src=src
  el.replaceChildren(image)
}
async function renderMarks() {
  try {
    const marks = await invoke<Bookmark[]>('browser_bookmarks', { profileId })
    const row = document.createDocumentFragment()
    for (const mark of marks) {
      const button = document.createElement('button')
      const label = mark.title || hostOf(mark.url)
      button.className='mark-link'
      button.type='button'
      button.title = label + ' · ' + mark.url
      button.setAttribute('aria-label',label)
      const picture=document.createElement('span')
      picture.className='mark-icon'
      picture.textContent=initial(label)
      picture.setAttribute('aria-hidden','true')
      markIcon(picture,mark)
      const name=document.createElement('span')
      name.className='mark-name'
      name.textContent=label
      button.append(picture,name)
      button.onclick=()=>{setMarksExpanded(false);void navigate(mark.url)}
      button.oncontextmenu=event=>{ event.preventDefault(); setMarksExpanded(false); editBookmark(mark) }
      row.append(button)
    }
    if(!marks.length) {
      const hint=document.createElement('span')
      hint.textContent='Bookmarks   ·   Use the star to save a page'
      row.append(hint)
    }
    marksList.replaceChildren(row)
    updateMarkHeight()
  } catch (error) { showMessage(String(error)) }
}
marksBar.onclick = event=>{
  if (!(event.target as Element).closest('button')) setMarksExpanded(!expanded)
}
marksToggle.onclick=()=>setMarksExpanded(!expanded)
marksMode.onclick=()=>{
  iconsOnly=!iconsOnly
  localStorage.setItem(marksKey,iconsOnly?'1':'0')
  updateMarkMode()
}
root.querySelector<HTMLButtonElement>('#marks-library')!.onclick=()=>{
  setMarksExpanded(false)
  setLibrary(true,'bookmarks')
}
document.addEventListener('pointerdown',event=>{
  if(expanded && !marksBar.contains(event.target as Node))setMarksExpanded(false)
})
document.addEventListener('keydown',event=>{
  if(expanded && event.key==='Escape'){ setMarksExpanded(false);marksToggle.focus() }
})
marksList.addEventListener('wheel',event=>{
  if(!expanded && event.deltaY && marksList.scrollWidth>marksList.clientWidth) {
    event.preventDefault()
    marksList.scrollLeft+=event.deltaY
  }
},{passive:false})
new ResizeObserver(updateMarkHeight).observe(marksBar)
updateMarkMode()
void renderMarks()
function offerTranslation(url: string, lang = '') {
  if (!/^https?:/.test(url) || document.querySelector('dialog[open]')) return
  const page = new URL(url)
  if (page.username || page.password || /(^|\.)translate\.goog$/.test(page.hostname) || page.hostname === 'translate.google.com') return
  page.hash = ''
  const dialog = document.createElement('dialog')
  dialog.className = 'space-tools bookmark-scope'
  dialog.innerHTML = '<header><strong>Translate to English?</strong></header><p></p><form method="dialog"><button class="neo-btn" value="cancel" autofocus>Cancel</button> <button class="neo-btn primary" value="translate">Translate</button></form>'
  dialog.querySelector('p')!.textContent = (lang ? 'Page language: ' + lang + '. ' : '') + 'Google Translate will receive the full address of this page on ' + page.hostname + ', including any query parameters. Only translate public pages. Opens in another tab.'
  document.body.append(dialog)
  setOverlay('translate', true)
  dialog.onclose = () => {
    dialog.remove()
    setOverlay('translate', false)
    if (dialog.returnValue === 'translate' && frontTab()?.currentUrl === url) {
      void openLaunchUrl('https://translate.google.com/translate?sl=auto&tl=en&u=' + encodeURIComponent(page.href)).catch(error => showMessage(String(error)))
    }
  }
  dialog.showModal()
}
root.querySelector('#translate-page')?.addEventListener('click', () => {
  const url = frontTab()?.currentUrl
  if (url) offerTranslation(url)
  else showMessage('Open a website first.')
})
let bookmarkUrl: string | null = null
function paintBookmark(on: boolean) {
  bookmarkButton.textContent = on ? '★' : '☆'
  bookmarkButton.classList.toggle('is-on', on)
  bookmarkButton.setAttribute('aria-pressed', String(on))
  bookmarkButton.title = on ? 'Edit or remove this bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)'
}
async function refreshBookmark(url: string | null) {
  const web = url && /^https?:\/\//.test(url) ? url : null
  bookmarkUrl = web
  bookmarkButton.disabled = !web
  if (!web) { paintBookmark(false); return }
  try {
    const on = await invoke<boolean>('browser_is_bookmarked', { profileId, url: web })
    if (bookmarkUrl === web) paintBookmark(on)
  } catch { paintBookmark(false) }
}
function bookmarkScope(url: string): Promise<'one' | 'all' | ''> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'space-tools bookmark-scope'
    dialog.setAttribute('aria-labelledby', 'bookmark-heading')
    dialog.innerHTML = `<header><strong id="bookmark-heading">Save bookmark</strong></header>
      <b></b><p>All Spaces saves a separate copy in each current Space. You can import into new Spaces later from Tools.</p>
      <form method="dialog"><button class="neo-btn primary lift" value="one" autofocus>This Space only</button>
      <button class="neo-btn lift" value="all">All Spaces</button><button class="neo-btn lift" value="">Cancel</button></form>`
    dialog.querySelector('b')!.textContent = hostOf(url)
    document.body.append(dialog)
    setOverlay('bookmark-scope', true)
    dialog.onclose = () => {
      dialog.remove()
      setOverlay('bookmark-scope', false)
      resolve(dialog.returnValue === 'all' ? 'all' : dialog.returnValue === 'one' ? 'one' : '')
    }
    dialog.showModal()
  })
}
bookmarkButton.addEventListener('click', async () => {
  if (!bookmarkUrl || document.querySelector('dialog[open]')) return
  const url = bookmarkUrl
  const tab = tabsState?.tabs.find(item => item.id === tabsState?.activeTabId)
  try {
    const mark = (await invoke<Bookmark[]>('browser_bookmarks', { profileId })).find(item => item.url === url)
    if (mark) { editBookmark(mark); return }
    const scope = privateMode ? 'one' : await bookmarkScope(url)
    if (!scope) return
    if (privateMode) await invoke('browser_toggle_bookmark', { profileId, url, title: tab?.title ?? '' })
    else await invoke('space_tools', { profileId, action: 'save-bookmark', url, title: tab?.title ?? '', all: scope === 'all' })
    if (bookmarkUrl === url) paintBookmark(true)
    bookmarkButton.classList.remove('pop'); void bookmarkButton.offsetWidth; bookmarkButton.classList.add('pop')
    showMessage(scope === 'all' ? 'Bookmarked in all current Spaces.' : 'Bookmarked in this Space.')
  } catch (error) { showMessage(String(error)) }
})

const sleepingItems = new Map<string, { key: string; item: HTMLDivElement }>()
function renderTabs(state: TabsState) {
  if (state.profileId !== profileId) {
    console.warn('[LEVI_DIAG] ignored cross-profile tab state event')
    return
  }
  const activeChanged = tabsState?.activeTabId !== state.activeTabId
  tabsState = state
  floatButton.hidden = !frontTab()?.video
  pageViews.paint(state.tabs, state.activeTabId, state.peek)
  calmUi.paint(state.look)
  placeTabs(state)
  if (activeChanged || state.peek || pageOf(frontTab()?.currentUrl) !== findPage) closeFind()
  const scrolled = tabsElement.scrollTop, naming = document.activeElement === groupName
  // Keep unchanged sleeping tabs connected, including their loaded favicons.
  let position = 0
  keepName = true
  function place(node: HTMLElement) {
    const current = tabsElement.children.item(position++)
    if (!current) tabsElement.append(node)
    else if (current !== node) tabsElement.replaceChild(node, current)
  }
  let activeItem: HTMLDivElement | null = null, lastGroup: string | null = null
  const firstRender = renderedTabIds === null
  const known = renderedTabIds ?? new Set<string>()
  renderedTabIds = new Set(state.tabs.map(tab => tab.id))
  for (const id of sleepingItems.keys()) if (!renderedTabIds.has(id)) sleepingItems.delete(id)
  // Switching tabs shows that tab's page again; keep it hidden while a panel is open.
  if (activeChanged && openOverlays.size) void invoke('browser_set_overlay', { profileId, open: true }).catch(() => undefined)
  for (const tab of state.tabs) {
    const group = state.groups.find(entry => entry.id === tab.group) ?? null
    if (group && group.id !== lastGroup) place(groupChip(group, state.tabs.filter(entry => entry.group === group.id).length))
    lastGroup = group?.id ?? null
    if (group?.collapsed && !tab.shown) continue
    const key = tab.sleeping && !tab.shown ? JSON.stringify([tab, group?.colour, usage.on()]) : ''
    const cached = sleepingItems.get(tab.id)
    if (key && cached?.key === key && !cached.item.classList.contains('is-closing')) {
      place(cached.item)
      continue
    }
    sleepingItems.delete(tab.id)
    const item = document.createElement('div')
    const loading = tab.loading || tab.lifecycle === 'creating'
    item.className = `tab-item${tab.id === state.activeTabId ? ' active' : ''}${loading ? ' is-loading' : ''}${tab.sleeping ? ' is-sleeping' : ''}${tab.side ? ` side-${tab.side}` : ''}${tab.shown && tab.id !== state.activeTabId ? ' is-beside' : ''}${tab.pinned ? ' is-pinned' : ''}${group ? ' in-group' : ''}${!firstRender && !known.has(tab.id) ? ' tab-enter' : ''}`
    if (group) item.style.setProperty('--group', group.colour)
    if (tab.id === state.activeTabId) activeItem = item
    item.dataset.tabId = tab.id
    if (!usage.on()) item.title = tab.pinned && tab.title ? `${tab.title}\n${tab.currentUrl ?? ''}` : tab.sleeping ? `Sleeping to save memory. Click to wake it.\n${tab.currentUrl}` : tab.currentUrl ?? (tab.page === 'ai' ? 'LEVI AI' : 'New tab')
    item.addEventListener('contextmenu', event => {
      event.preventDefault()
      void invoke('browser_tab_menu', { profileId, tabId: tab.id }).catch(error => showMessage(String(error)))
    })
    const select = document.createElement('button')
    select.className = 'tab-select'
    select.type = 'button'
    select.textContent = tab.title?.trim() || (tab.currentUrl ? new URL(tab.currentUrl).hostname || fileName(tab.currentUrl) : tab.page === 'ai' ? 'LEVI AI' : 'New tab')
    select.addEventListener('click', () => void invoke('browser_select_tab', { profileId, tabId: tab.id }).catch((error) => showMessage(String(error))))
    const close = document.createElement('button')
    close.className = 'tab-close'
    close.type = 'button'
    close.setAttribute('aria-label', `Close ${select.textContent}`)
    close.textContent = '×'
    close.addEventListener('click', (event) => {
      event.stopPropagation()
      closeTabAnimated(tab.id)
    })
    const favicon = document.createElement('span')
    favicon.className = 'tab-favicon'
    favicon.setAttribute('aria-hidden', 'true')
    if (tab.faviconUri) {
      const image = document.createElement('img')
      image.src = tab.faviconUri
      image.alt = ''
      image.addEventListener('error', () => { image.remove(); favicon.classList.remove('has-image'); favicon.textContent = initial(select.textContent ?? '') })
      favicon.classList.add('has-image')
      favicon.append(image)
    } else {
      favicon.textContent = tab.currentUrl ? initial(select.textContent ?? '') : tab.page === 'ai' ? '✦' : '+'
    }
    item.append(favicon, select, close)
    if (tab.audible || tab.muted) {
      const sound = document.createElement('button')
      sound.type = 'button'; sound.className = 'tab-sound'; sound.innerHTML = icon(tab.muted ? 'muted' : 'sound')
      sound.title = tab.muted ? 'Unmute this tab' : 'Mute this tab'; sound.setAttribute('aria-label', sound.title)
      sound.addEventListener('click', () => void invoke('browser_mute_tab', { profileId, tabId: tab.id }).catch(error => showMessage(String(error))))
      close.before(sound)
    }
    if (tab.sleeping) {
      const nap = document.createElement('span')
      nap.className = 'tab-nap'; nap.textContent = 'zz'
      nap.setAttribute('role', 'img'); nap.setAttribute('aria-label', 'Sleeping')
      close.before(nap)
      if (key) sleepingItems.set(tab.id, { key, item })
    }
    place(item)
  }
  while (tabsElement.children.length > position) tabsElement.lastElementChild!.remove()
  keepName = false
  tabsElement.scrollTop = scrolled
  usage.tabsPainted()
  if (naming && groupName.isConnected) groupName.focus()
  activeItem?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/* ---------- Tab groups, and tabs down the side ---------- */
const groupName = document.createElement('input')
groupName.className = 'tab-group-name'; groupName.maxLength = 40; groupName.spellcheck = false
groupName.setAttribute('aria-label', 'Name of this tab group')
let editingGroup: string | null = null, keepName = false
const groupDo = (action: string, values: Record<string, unknown> = {}) => void invoke('browser_group', { profileId, action, ...values }).catch(error => showMessage(String(error)))
function groupChip(group: TabGroup, count: number): HTMLElement {
  if (editingGroup === group.id) return groupName
  const chip = document.createElement('button')
  chip.type = 'button'; chip.className = 'tab-group'; chip.style.setProperty('--group', group.colour)
  chip.setAttribute('aria-expanded', String(!group.collapsed))
  chip.title = `${group.name}: ${count} tab${count === 1 ? '' : 's'}. Click to ${group.collapsed ? 'open' : 'fold'}, right-click for its name and colour.`
  const name = document.createElement('span'); name.textContent = group.name; chip.append(name)
  if (group.collapsed) { const number = document.createElement('b'); number.textContent = String(count); chip.append(number) }
  chip.addEventListener('click', () => groupDo('toggle', { id: group.id }))
  chip.addEventListener('contextmenu', event => { event.preventDefault(); groupDo('menu', { id: group.id }) })
  return chip
}
/** The group's label turns into a text box in place. */
function nameGroup(group: { id: string; name: string }) {
  editingGroup = group.id; groupName.value = group.name
  if (tabsState) renderTabs(tabsState)
  groupName.focus(); groupName.select()
}
function endNaming(save: boolean) {
  const id = editingGroup
  if (!id) return
  editingGroup = null
  if (save && groupName.value.trim()) groupDo('rename', { id, name: groupName.value })
  if (tabsState) renderTabs(tabsState)
}
groupName.addEventListener('blur', () => { if (!keepName) endNaming(true) })
groupName.addEventListener('keydown', event => {
  event.stopPropagation()
  if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); endNaming(event.key === 'Enter') }
})

const tabColumn = root.querySelector<HTMLElement>('#tab-column')!
const sideTitle = root.querySelector<HTMLElement>('#side-tabs-title')!
function placeTabs(state: TabsState) {
  sideTitle.hidden = !state.vertical
  sideTitle.textContent = state.tabs.find(tab => tab.id === state.activeTabId)?.title?.trim() ?? ''
  if ((tabsElement.parentElement === tabColumn) === state.vertical) return
  const add = root.querySelector('#new-tab')!
  if (state.vertical) tabColumn.append(tabsElement, add)
  else sideTitle.before(tabsElement, add)
}

async function refresh() {
  try {
    renderTabs(await invoke<TabsState>('browser_tabs_state', { profileId }))
    updateNavigation(await invoke<NavigationState>('browser_state', { profileId }))
  } catch (error) { showMessage(`Could not refresh browser state: ${String(error)}`) }
}

/** A page is drawn above the toolbar's panels, so starting one closes them. */
function closePanels() { setLibrary(false); setCommandBar(false); setProfileMenu(false); setThemePanel(false); setEngineMenu(false); setSuggest(false); calmUi.close(); promptsUi.close(); extensionsUi?.close(); toolsMenu?.close(); browserTools?.closeAll() }
async function newTab() {
  closePanels()
  try { await invoke('browser_new_tab', { profileId }) } catch (error) { showMessage(String(error)) }
}

async function navigate(value: string) {
  closePanels()
  const tabId = activeTabId()
  if (!tabId) { showMessage('The active tab is not ready yet.'); return }
  try {
    typingIn = null; shownPlace = '' // What was typed becomes the full address.
    const target = await invoke<string>('browser_navigate', { profileId, tabId, input: value, searchTemplate: searchEngine.value })
    try {
      const expected = new URL(searchEngine.value.split('{query}').join(encodeURIComponent(value.trim())))
      if (expected.href === new URL(target).href) {
        showMessage(`Searching with ${engineName()}…`)
      }
    } catch { /* Direct navigation or an invalid search URL is reported by the main process. */ }
  } catch (error) { showMessage(String(error)) }
}

type SuggestRow = { kind: 'site' | 'search' | 'bookmark' | 'history' | 'suggestion' | 'ai'; title: string; detail: string; url: string; fill: string }

address.setAttribute('role', 'combobox')
address.setAttribute('aria-autocomplete', 'list')
address.setAttribute('aria-controls', 'suggest-list')
address.setAttribute('aria-expanded', 'false')

// Words can also go to the AI; an address can't. It stays last, so Enter still searches.
const suggestRows = () => {
  const rows = localRows.concat(remoteRows)
  if (rows.length && rows[0].kind !== 'site') rows.push({ kind: 'ai', title: suggestTyped.trim(), detail: 'Ask LEVI AI', url: '', fill: suggestTyped })
  return rows
}
function openSuggestion(row: SuggestRow) {
  setSuggest(false)
  if (row.kind !== 'ai') { void navigate(row.url); return }
  address.value = frontTab()?.currentUrl ?? ''
  address.blur()
  void invoke('ai_ask_mini', { profileId, text: row.title }).catch(error => showMessage(String(error)))
}

function setSuggest(open: boolean, invalidate = true) {
  if (!open && invalidate) {
    window.clearTimeout(suggestTimer)
    suggestRun++
    localReadyRun = 0
    localRows = []
    remoteRows = []
    suggestFor = ''
    address.removeAttribute('aria-activedescendant')
  }
  if (suggestOpen === open) return
  suggestOpen = open
  suggestPanel.hidden = !open
  address.setAttribute('aria-expanded', String(open))
  setOverlay('suggest', open)
}

function paintSuggestFooter() {
  if (privateMode) {
    suggestNote.textContent = 'Search engine suggestions are off in Private windows.'
    suggestToggle.hidden = true
    return
  }
  suggestToggle.hidden = false
  suggestNote.textContent = suggestOnline
    ? `Typed searches are sent to ${engineName()} for suggestions.`
    : 'Suggestions from your search engine are off.'
  suggestToggle.textContent = suggestOnline ? 'Turn off' : 'Turn on'
}

function removeRemoteDuplicates() {
  const known = new Set(localRows.map(row => row.title.toLowerCase()))
  remoteRows = remoteRows.filter(row => !known.has(row.title.toLowerCase()))
}

function paintSuggest() {
  const rows = suggestRows()
  if (!rows.length) {
    suggestList.replaceChildren()
    setSuggest(false, false)
    return
  }
  suggestSelected = Math.max(0, Math.min(suggestSelected, rows.length - 1))
  const items = rows.map((row, index) => {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.id = `suggest-option-${index}`
    button.className = `suggest-row${index === suggestSelected ? ' is-active' : ''}`
    button.dataset.kind = row.kind
    button.setAttribute('role', 'option')
    button.setAttribute('aria-selected', String(index === suggestSelected))

    const icon = document.createElement('span')
    icon.className = 'suggest-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = suggestIcons[row.kind]
    const text = document.createElement('span')
    text.className = 'suggest-text'
    const title = document.createElement('span')
    title.className = 'suggest-title'
    title.textContent = row.title
    const detail = document.createElement('span')
    detail.className = 'suggest-detail'
    detail.textContent = row.kind === 'search'
      ? `Search ${engineName()}`
      : row.kind === 'site' ? 'Open website' : row.detail
    text.append(title, detail)
    const hint = document.createElement('span')
    hint.className = 'suggest-hint'
    hint.textContent = index === suggestSelected ? '↵' : ''
    button.append(icon, text, hint)
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', () => openSuggestion(row))
    item.append(button)
    return item
  })
  suggestList.replaceChildren(...items)
  address.setAttribute('aria-activedescendant', `suggest-option-${suggestSelected}`)
  paintSuggestFooter()
  suggestList.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
  setSuggest(true)
}

function onTyping() {
  suggestTyped = address.value
  suggestSelected = 0
  const text = suggestTyped.trim()
  if (!text || document.activeElement !== address) { setSuggest(false); return }

  const run = ++suggestRun
  window.clearTimeout(suggestTimer)
  // The old rows stay up until the new ones arrive; closing between keys made the page flash.
  localReadyRun = 0
  void invoke<SuggestRow[]>('browser_suggest_local', { profileId, input: text, searchTemplate: searchEngine.value })
    .then(rows => {
      if (run !== suggestRun) return
      localRows = Array.isArray(rows) ? rows : []
      remoteRows = []
      localReadyRun = run
      suggestFor = suggestTyped
      removeRemoteDuplicates()
      paintSuggest()
    })
    .catch(() => { if (run === suggestRun) { localRows = []; paintSuggest() } })

  if (!suggestOnline) return
  suggestTimer = window.setTimeout(() => {
    void invoke<SuggestRow[]>('browser_suggest_remote', { profileId, input: text, searchTemplate: searchEngine.value })
      .then(rows => {
        if (run !== suggestRun) return
        if (localReadyRun !== run) return
        remoteRows = Array.isArray(rows) ? rows : []
        removeRemoteDuplicates(); paintSuggest()
      })
      .catch(() => undefined)
  }, 180)
}

function moveSuggest(step: number) {
  const rows = suggestRows()
  if (!suggestOpen || !rows.length) return
  suggestSelected = (suggestSelected + step + rows.length) % rows.length
  address.value = rows[suggestSelected].fill
  paintSuggest()
}

address.addEventListener('input', () => { typingIn = activeTabId() })
address.addEventListener('blur', () => { typingIn = null })
address.addEventListener('input', onTyping)
address.addEventListener('blur', () => setSuggest(false))
suggestToggle.addEventListener('mousedown', event => event.preventDefault())
suggestToggle.addEventListener('click', () => {
  if (privateMode) return
  suggestOnline = !suggestOnline
  localStorage.setItem(suggestKey, suggestOnline ? 'on' : 'off')
  window.clearTimeout(suggestTimer)
  suggestRun++
  localReadyRun = suggestRun
  remoteRows = []
  if (suggestOnline) { address.value = suggestTyped; onTyping() }
  else paintSuggest()
})

address.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (suggestOpen) moveSuggest(event.key === 'ArrowDown' ? 1 : -1)
    else if (address.value.trim()) onTyping()
  } else if (event.key === 'Escape' && suggestOpen) {
    event.preventDefault()
    event.stopPropagation()
    address.value = suggestTyped
    setSuggest(false)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const rows = suggestRows()
    const row = suggestOpen && rows.length && (suggestSelected > 0 || suggestFor === address.value)
      ? rows[suggestSelected]
      : undefined
    if (row) { openSuggestion(row); return }
    setSuggest(false)
    void navigate(address.value)
  }
})
root.querySelector<HTMLButtonElement>('.go-button')!.addEventListener('click', () => void navigate(address.value))
for (const [id, command] of [['back', 'browser_back'], ['forward', 'browser_forward'], ['reload', 'browser_reload'], ['stop', 'browser_stop']] as const) {
  root.querySelector<HTMLButtonElement>(`#${id}`)!.addEventListener('click', () => {
    const tabId = activeTabId()
    if (tabId) void invoke(command, { profileId, tabId }).catch((error) => showMessage(String(error)))
  })
}
// Home is LEVI's own start page, with its search box and bookmarks.
root.querySelector<HTMLButtonElement>('#home')!.addEventListener('click', () => {
  closePanels()
  const tabId = activeTabId()
  if (tabId) void invoke('browser_home', { profileId, tabId }).catch(error => showMessage(String(error)))
})
root.querySelector<HTMLButtonElement>('#ai-page-button')!.addEventListener('click', () => {
  closePanels()
  void invoke('ai_page', { profileId }).catch(error => showMessage(String(error)))
})
const floatButton = root.querySelector<HTMLButtonElement>('#float-video')!
floatButton.addEventListener('click', () => void invoke('browser_float_video', { profileId }).catch(error => showMessage(String(error))))

/* ---------- Find on page ----------
 * The bar takes a strip above the page, which moves down: pages cover anything lower. */
const findBar = root.querySelector<HTMLFormElement>('#find-bar')!
const findInput = root.querySelector<HTMLInputElement>('#find-input')!
const findCount = root.querySelector<HTMLSpanElement>('#find-count')!
let findPage = ''
let findText = ''
const pageOf = (url?: string | null) => (url ?? '').split('#')[0]
const frontTab = () => tabsState?.tabs.find(tab => tab.id === activeTabId())
function find(forward: boolean) {
  const text = findInput.value, fresh = text !== findText
  if (!text) findCount.textContent = ''
  findText = text
  void invoke('browser_find', { profileId, text, forward, fresh }).catch(error => showMessage(String(error)))
}
async function openFind() {
  closePanels()
  try { if (!await invoke<boolean>('browser_find_bar', { profileId, open: true })) return } catch (error) { showMessage(String(error)); return }
  findBar.hidden = false
  root.classList.add('finding')
  findPage = pageOf(frontTab()?.currentUrl)
  findInput.focus(); findInput.select()
  if (findInput.value) { findText = ''; find(true) }
}
function closeFind(focusPage = false) {
  if (findBar.hidden) return
  findBar.hidden = true; findText = ''; findCount.textContent = ''
  root.classList.remove('finding')
  void invoke('browser_find_bar', { profileId, open: false, focusPage }).catch(() => undefined)
}
findInput.addEventListener('input', () => find(true))
findBar.addEventListener('submit', event => { event.preventDefault(); find(true) })
findBar.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); closeFind(true) }
  else if (event.key === 'Enter' && event.shiftKey && event.target === findInput) { event.preventDefault(); find(false) }
})
root.querySelector('#find-previous')!.addEventListener('click', () => find(false))
root.querySelector('#find-close')!.addEventListener('click', () => closeFind(true))
root.querySelector<HTMLButtonElement>('#new-tab')!.addEventListener('click', () => void newTab())

function setProfileMenu(open: boolean) {
  if (profileMenu.hidden === !open) return
  if (open) { setThemePanel(false); setEngineMenu(false); browserTools?.closeAll(); colourPicker.refresh() }
  profileMenu.hidden = !open
  profileMenuButton.setAttribute('aria-expanded', String(open))
  setOverlay('profile-menu', open)
}

let profilesCache: BrowserProfile[] = []
let currentProfile: BrowserProfile | null = null
const colourPicker = swatchPicker(() => currentProfile?.accent ?? '#8CC4FF', accent => void recolourSpace(accent))
root.querySelector('#space-colour')!.append(colourPicker.element)

/** Saves a new colour for this Space; every open window repaints from the change event. */
async function recolourSpace(accent: string) {
  if (!currentProfile) return
  applySpaceColour(accent)
  try {
    await invoke('update_profile', { currentProfileId: profileId, profileId, name: currentProfile.name, avatar: currentProfile.avatar, accent })
    currentProfile = { ...currentProfile, accent }
    window.dispatchEvent(new CustomEvent('levi:profiles-changed'))
  } catch (error) { showMessage(`Could not save the colour: ${String(error)}`); applySpaceColour(currentProfile.accent) }
}

async function refreshProfiles() {
  try {
    const profiles = await invoke<BrowserProfile[]>('list_profiles', { currentProfileId: profileId })
    profilesCache = profiles
    const current = profiles.find(profile => profile.id === profileId)
    if (!current) { showMessage('This Space is no longer in the saved list.'); return }
    currentProfile = current
    // The Space's colour runs through the chip, active tab, load bar, frame and backdrop.
    applySpaceColour(current.accent)
    document.title = `${current.name} · LEVI Browser`
    root.querySelector<HTMLElement>('#profile-chip-label')!.textContent = current.name
    root.querySelector<HTMLElement>('#space-avatar')!.textContent = current.avatar
    root.querySelector<HTMLElement>('#profile-current-name')!.textContent = current.name
    root.querySelector<HTMLElement>('#empty-space')!.textContent = `${current.name} Space · signed in separately`
    root.querySelector<HTMLElement>('#hero-name')!.textContent = current.name
    colourPicker.refresh()
    const list = root.querySelector<HTMLElement>('#profile-menu-list')!
    list.replaceChildren()
    for (const profile of [current, ...profiles.filter(profile => profile.id !== profileId)]) {
      const here = profile.id === profileId
      const row = document.createElement('button')
      row.type = 'button'; row.className = 'space-row'; row.setAttribute('aria-current', String(here))
      const avatar = document.createElement('span'); avatar.className = 'av'; avatar.textContent = profile.avatar; avatar.style.background = spaceFill(profile.accent)
      const copy = document.createElement('span'); copy.textContent = profile.name
      const detail = document.createElement('small'); detail.textContent = here ? 'This window' : 'Open in its own window'
      copy.append(detail)
      row.append(avatar, copy)
      if (here) { const tag = document.createElement('span'); tag.className = 'here'; tag.textContent = 'Here'; row.append(tag) }
      else row.addEventListener('click', async () => {
        setProfileMenu(false)
        try { await invoke('open_profile', { profileId: profile.id, currentProfileId: profileId }) }
        catch (error) { showMessage(`Could not open ${profile.name}: ${String(error)}`) }
      })
      list.append(row)
    }
    if (!emptyState.hidden) void paintNewTab()
  } catch (error) { showMessage(`Could not load Spaces: ${String(error)}`) }
}

/* ---------- Theme panel ---------- */
const themePanel = root.querySelector<HTMLElement>('#theme-panel')!
const themeButton = root.querySelector<HTMLButtonElement>('#theme-button')!
function setThemePanel(open: boolean) {
  if (themePanel.hidden === !open) return
  if (open) { setLibrary(false); setCommandBar(false); setProfileMenu(false); browserTools?.closeAll() }
  themePanel.hidden = !open
  themeButton.setAttribute('aria-expanded', String(open))
  setOverlay('theme', open)
}
themeButton.addEventListener('click', () => setThemePanel(themePanel.hidden !== false))
document.addEventListener('pointerdown', event => { if (!themePanel.contains(event.target as Node) && !themeButton.contains(event.target as Node)) setThemePanel(false) })
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !themePanel.hidden) { setThemePanel(false); themeButton.focus() } })

/* ---------- New-tab page: bookmarks as tiles, open Spaces, last session ---------- */
const tileColours = ['var(--c1)', 'var(--c3)', 'var(--c2)', 'var(--c4)', 'var(--c6)', 'var(--c5)']
const tilesElement = root.querySelector<HTMLElement>('#tiles')!
const runningElement = root.querySelector<HTMLElement>('#running')!
const lastCounts = new Map<string, number>()
let newTabTimer = 0
function paintTiles(marks: Bookmark[]) {
  const tiles = marks.map((mark, i) => {
    const wrap = document.createElement('div'); wrap.className = 'tile-wrap'
    const tile = document.createElement('button')
    tile.type = 'button'; tile.className = 'tile lift'; tile.title = `${mark.title || hostOf(mark.url)}\n${mark.url}`
    const picture = document.createElement('span'); picture.className = 'ic'; picture.style.background = tileColours[i % tileColours.length]
    const label = document.createElement('span'); label.textContent = mark.title || hostOf(mark.url)
    picture.textContent = initial(label.textContent)
    markIcon(picture,mark)
    tile.append(picture, label)
    tile.addEventListener('click', () => void navigate(mark.url))
    const edit = document.createElement('button')
    edit.type = 'button'; edit.className = 'tile-edit'; edit.innerHTML = icon('edit')
    edit.title = 'Edit name or address'; edit.setAttribute('aria-label', `Edit bookmark ${label.textContent}`)
    edit.addEventListener('click', () => editBookmark(mark))
    wrap.addEventListener('contextmenu', event => { event.preventDefault(); void invoke('browser_bookmark_menu', { profileId, url: mark.url }).catch(error => showMessage(String(error))) })
    wrap.append(tile, edit)
    return wrap
  })
  if (!tiles.length) {
    const hint = document.createElement('p'); hint.className = 'tiles-hint'
    hint.textContent = 'Bookmarks you make in this Space with ☆ appear here as tiles.'
    tilesElement.replaceChildren(hint)
  } else tilesElement.replaceChildren(...tiles)
}
let paintedTiles = ''
async function paintNewTab() {
  window.clearTimeout(newTabTimer)
  if (emptyState.hidden) return
  try {
    const marks = (await invoke<Bookmark[]>('browser_bookmarks', { profileId })).slice(0, 6)
    const key = JSON.stringify(marks)
    // Unchanged tiles stay, so the pointer and keyboard focus keep their place.
    if (key !== paintedTiles) { paintedTiles = key; paintTiles(marks) }
  } catch { paintedTiles = ''; tilesElement.replaceChildren() }
  try {
    const open = await invoke<{ profileId: string }[]>('browser_all_tabs', { profileId })
    const counts = new Map<string, number>()
    for (const tab of open) counts.set(tab.profileId, (counts.get(tab.profileId) ?? 0) + 1)
    const lines = profilesCache.map(profile => {
      const count = counts.get(profile.id) ?? 0
      const line = document.createElement('button')
      line.type = 'button'; line.className = 'space-line'
      if (lastCounts.has(profile.id) && lastCounts.get(profile.id) !== count && !motionReduced()) line.classList.add('count-bump')
      lastCounts.set(profile.id, count)
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = count ? spaceFill(profile.accent) : 'transparent'
      const name = document.createElement('span'); name.textContent = profile.id === profileId ? `${profile.name} (here)` : profile.name
      const n = document.createElement('span'); n.className = 'n'; n.textContent = count ? `${count} tab${count === 1 ? '' : 's'}` : 'closed'
      line.append(dot, name, n)
      line.title = profile.id === profileId ? 'This Space' : count ? `Bring ${profile.name} forward` : `Open ${profile.name}`
      line.addEventListener('click', () => { if (profile.id !== profileId) void invoke('open_profile', { profileId: profile.id, currentProfileId: profileId }).catch(error => showMessage(String(error))) })
      return line
    })
    runningElement.replaceChildren(...lines)
  } catch { /* the list refreshes on the next tick */ }
  newTabTimer = window.setTimeout(() => void paintNewTab(), 5000)
}
root.querySelector<HTMLFormElement>('#big-search')!.addEventListener('submit', event => {
  event.preventDefault()
  const input = root.querySelector<HTMLInputElement>('#big-search-input')!
  if (input.value.trim()) { void navigate(input.value); input.value = '' }
})

const profileDialog = createProfileDialog(profileId, async newProfileId => {
  try { await invoke('open_profile', { profileId: newProfileId, currentProfileId: profileId }) }
  catch (error) { showMessage(`The Space was saved, but its window could not open: ${String(error)}`) }
}, open => setOverlay('dialog', open))
// `hidden` can also be the string "until-found"; any hidden state means "open it".
profileMenuButton.addEventListener('click', () => setProfileMenu(profileMenu.hidden !== false))
root.querySelector<HTMLButtonElement>('#profile-add')!.addEventListener('click', () => { setProfileMenu(false); profileDialog.open(undefined, profilesCache.map(profile => profile.accent)) })
root.querySelector<HTMLButtonElement>('#profile-manage')!.addEventListener('click', () => {
  setProfileMenu(false)
  void invoke('show_profile_manager', { currentProfileId: profileId }).catch(error => showMessage(`Could not open profile manager: ${String(error)}`))
})
document.addEventListener('pointerdown', event => { if (!profileMenu.contains(event.target as Node) && event.target !== profileMenuButton && !profileMenuButton.contains(event.target as Node)) setProfileMenu(false) })
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !profileMenu.hidden) {
    setProfileMenu(false)
    profileMenuButton.focus()
  }
})
window.addEventListener('levi:profiles-changed', () => void refreshProfiles())
void refreshProfiles()

/* ---------- Library: history and bookmarks for this Space ---------- */
type HistoryEntry = { url: string; title: string; visitedAt: number }
type Bookmark = { favicon?:string; url: string; title: string; addedAt: number }
const libraryPanel = root.querySelector<HTMLElement>('#library-panel')!
const libraryList = root.querySelector<HTMLUListElement>('#library-list')!
const libraryFilter = root.querySelector<HTMLInputElement>('#library-filter')!
const libraryClear = root.querySelector<HTMLButtonElement>('#library-clear')!
const bookmarkImport = installImport({ root, profileId, showMessage })
let libraryView: 'history' | 'bookmarks' | 'tidied' = 'history'
let libraryTimer = 0

function when(seconds: number) {
  const date = new Date(seconds * 1000)
  const today = new Date()
  const sameDay = date.toDateString() === today.toDateString()
  return sameDay ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function hostOf(url: string) { try { return new URL(url).hostname } catch { return url } }

function pageRow(url: string, title: string, meta: string, onOpen: () => void, ...extra: HTMLElement[]) {
  const li = document.createElement('li')
  const open = document.createElement('button')
  open.type = 'button'; open.className = 'overlay-row'
  const strong = document.createElement('strong'); strong.textContent = title || hostOf(url)
  const small = document.createElement('small'); small.textContent = url
  const time = document.createElement('span'); time.className = 'overlay-meta'; time.textContent = meta
  open.append(strong, small, time)
  open.addEventListener('click', onOpen)
  li.append(open, ...extra)
  return li
}

async function loadLibrary() {
  const query = libraryFilter.value.trim().toLowerCase()
  libraryClear.hidden = libraryView === 'bookmarks'
  bookmarkImport.show(libraryView === 'bookmarks')
  if (!clearArmed) libraryClear.textContent = clearLabel()
  for (const [id, view] of [['#library-tab-history', 'history'], ['#library-tab-bookmarks', 'bookmarks'], ['#library-tab-tidied', 'tidied']] as const) {
    root.querySelector<HTMLButtonElement>(id)!.setAttribute('aria-selected', String(libraryView === view))
  }
  try {
    const rows: HTMLLIElement[] = []
    const openPage = (url: string) => () => { setLibrary(false); void navigate(url) }
    if (libraryView === 'history') {
      for (const entry of await invoke<HistoryEntry[]>('browser_history', { profileId, query })) rows.push(pageRow(entry.url, entry.title, when(entry.visitedAt), openPage(entry.url)))
    } else if (libraryView === 'tidied') {
      for (const entry of await invoke<{ url: string; title: string; at: number }[]>('browser_tidied', { profileId, action: 'list', query })) {
        const remove = document.createElement('button')
        remove.type = 'button'; remove.className = 'overlay-remove'; remove.textContent = '×'; remove.setAttribute('aria-label', `Forget ${entry.title || entry.url}`)
        remove.addEventListener('click', () => void invoke('browser_tidied', { profileId, action: 'remove', url: entry.url }).then(() => loadLibrary()).catch(error => showMessage(String(error))))
        rows.push(pageRow(entry.url, entry.title, when(entry.at), () => { setLibrary(false); void invoke('browser_tidied', { profileId, action: 'open', url: entry.url }).catch(error => showMessage(String(error))) }, remove))
      }
    } else {
      const marks = (await invoke<Bookmark[]>('browser_bookmarks', { profileId })).filter(mark => !query || mark.url.toLowerCase().includes(query) || mark.title.toLowerCase().includes(query))
      for (const mark of marks) {
        const remove = document.createElement('button')
        remove.type = 'button'; remove.className = 'overlay-remove'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove bookmark ${mark.title || mark.url}`)
        remove.addEventListener('click', async () => {
          try { await invoke('browser_toggle_bookmark', { profileId, url: mark.url, title: mark.title }); void loadLibrary(); void refreshBookmark(bookmarkUrl) } catch (error) { showMessage(String(error)) }
        })
        const edit = document.createElement('button')
        edit.type = 'button'; edit.className = 'overlay-remove overlay-edit'; edit.innerHTML = icon('edit')
        edit.title = 'Edit name or address'; edit.setAttribute('aria-label', `Edit bookmark ${mark.title || mark.url}`)
        edit.addEventListener('click', () => editBookmark(mark))
        rows.push(pageRow(mark.url, mark.title, when(mark.addedAt), openPage(mark.url), edit, remove))
      }
    }
    if (!rows.length) {
      const empty = document.createElement('li'); empty.className = 'overlay-empty'
      empty.textContent = query ? `Nothing matches “${libraryFilter.value.trim()}”.` : libraryView === 'history' ? 'No pages visited in this Space yet.' : libraryView === 'tidied' ? 'Nothing here yet. Tabs you haven’t looked at for a while move here. You choose how long in the Privacy Center, under Tabs.' : 'No bookmarks yet. Use ☆ in the address bar.'
      rows.push(empty)
    }
    libraryList.replaceChildren(...rows)
  } catch (error) { showMessage(`Could not load the library: ${String(error)}`) }
}

function setLibrary(open: boolean, view?: typeof libraryView) {
  if (view) libraryView = view
  if (open) { setCommandBar(false); setProfileMenu(false); setThemePanel(false); setEngineMenu(false); browserTools?.closeAll() }
  if (libraryPanel.hidden === !open) { if (open) void loadLibrary(); return }
  libraryPanel.hidden = !open
  setOverlay('library', open)
  if (open) { libraryFilter.value = ''; void loadLibrary(); requestAnimationFrame(() => libraryFilter.focus()) }
}
root.querySelector<HTMLButtonElement>('#library-button')!.addEventListener('click', () => setLibrary(libraryPanel.hidden !== false))
root.querySelector<HTMLButtonElement>('#library-close')!.addEventListener('click', () => setLibrary(false))
root.querySelector<HTMLButtonElement>('#library-tab-history')!.addEventListener('click', () => { libraryView = 'history'; void loadLibrary() })
root.querySelector<HTMLButtonElement>('#library-tab-bookmarks')!.addEventListener('click', () => { libraryView = 'bookmarks'; void loadLibrary() })
root.querySelector<HTMLButtonElement>('#library-tab-tidied')!.addEventListener('click', () => { libraryView = 'tidied'; void loadLibrary() })
libraryFilter.addEventListener('input', () => { window.clearTimeout(libraryTimer); libraryTimer = window.setTimeout(() => void loadLibrary(), 120) })
let clearArmed = 0
const clearLabel = () => libraryView === 'tidied' ? 'Clear list' : 'Clear history'
libraryClear.addEventListener('click', async () => {
  // Two-step clear instead of a system dialog: the first click arms it for a few seconds.
  if (!clearArmed) {
    libraryClear.textContent = 'Click again to clear'; libraryClear.classList.add('armed')
    clearArmed = window.setTimeout(() => { clearArmed = 0; libraryClear.textContent = clearLabel(); libraryClear.classList.remove('armed') }, 3000)
    return
  }
  window.clearTimeout(clearArmed); clearArmed = 0
  libraryClear.textContent = clearLabel(); libraryClear.classList.remove('armed')
  try {
    if (libraryView === 'tidied') { await invoke('browser_tidied', { profileId, action: 'clear' }); showMessage('The list of tidied tabs is empty.'); void loadLibrary(); return }
    await invoke('browser_clear_history', { profileId }); showMessage('History cleared for this Space.'); void loadLibrary() } catch (error) { showMessage(String(error)) }
})

/* ---------- Command bar: actions, tabs in every Space, bookmarks and settings ---------- */
const commandBar = installCommandBar({
  root, profileId, privateMode, setOverlay, showMessage, navigate, newTab, openLibrary: view => setLibrary(true, view),
  closeOthers: () => { setLibrary(false); setProfileMenu(false); setThemePanel(false); setEngineMenu(false); setSuggest(false); browserTools?.closeAll() },
  click: selector => root.querySelector<HTMLButtonElement>(selector)?.click(),
  front: () => frontTab() ?? null, tabs: () => tabsState?.tabs ?? [], profiles: () => profilesCache, bookmarkUrl: () => bookmarkUrl,
  find: () => void openFind(), closeTab: () => { const tabId = activeTabId(); if (tabId) closeTabAnimated(tabId) },
  engines, engine: () => searchEngine.value, setEngine: template => { searchEngine.value = template; localStorage.setItem(searchKey, template); paintEngine() },
  more: () => [...calmUi.rows(), ...promptsUi.rows(), ...tabActions()],
  suggestions: () => suggestOnline, setSuggestions: on => { suggestOnline = on; localStorage.setItem(suggestKey, on ? 'on' : 'off') },
})
function setCommandBar(open: boolean) { commandBar.set(open) }
function tabActions(): Row[] {
  const group = 'Actions', vertical = Boolean(tabsState?.vertical)
  return [
    { group, title: 'Group tabs by site', words: 'tab groups organise sort', run: () => groupDo('by-site') },
    ...(tabsState?.groups.some(item => item.collapsed) ? [{ group, title: 'Open every tab group', words: 'expand unfold', run: () => groupDo('expand-all') }] : []),
    { group, title: 'Tidied tabs', words: 'old archive closed library', run: () => setLibrary(true, 'tidied') },
    { group, title: 'Sites and their Spaces', words: 'rules always open github work', run: () => invoke('show_profile_manager', { currentProfileId: profileId }) },
    { group, title: 'Make LEVI my default browser', words: 'windows links other apps', run: () => invoke('browser_default', { action: 'open' }) },
    { group: 'Settings', title: 'Tabs down the side', words: 'vertical tabs left column', state: vertical ? 'On' : 'Off', run: () => invoke('browser_set_preference', { profileId, key: 'verticalTabs', value: !vertical }) },
  ]
}
root.querySelector<HTMLButtonElement>('#command-button')!.addEventListener('click', () => setCommandBar(!commandBar.isOpen()))

/* ---------- Restore the last session ---------- */
async function offerRestore() {
  // A Space often opens straight on a link from another app, so the offer waits on the start page.
  try {
    const pages = await invoke<string[]>('browser_last_session', { profileId })
    if (!pages.length) return
    restoreButton.textContent = `↺ Restore ${pages.length} tab${pages.length === 1 ? '' : 's'} from last time`
    restoreButton.title = pages.map(hostOf).join(', ')
    restoreButton.hidden = false
    restoreButton.onclick = async () => {
      restoreButton.hidden = true
      try { await invoke('browser_restore', { profileId }) } catch (error) { showMessage(`Could not restore every tab: ${String(error)}`) }
    }
  } catch { /* nothing saved yet */ }
}

window.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return
  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (event.key === 'Escape' && (!libraryPanel.hidden || commandBar.isOpen())) { event.preventDefault(); setLibrary(false); setCommandBar(false); return }
  if (mod && event.shiftKey && (key === 'k' || key === 'f' || key === 'a')) { event.preventDefault(); setCommandBar(!commandBar.isOpen()); return }
  if (mod && !event.shiftKey && key === 'h') { event.preventDefault(); setLibrary(libraryPanel.hidden !== false, 'history'); return }
  if (mod && event.shiftKey && key === 'o') { event.preventDefault(); setLibrary(true, 'bookmarks'); return }
  if (mod && !event.shiftKey && key === 'd') { event.preventDefault(); bookmarkButton.click(); return }
  if (mod && !event.shiftKey && key === 'r') { event.preventDefault(); const tabId = activeTabId(); if (tabId) void invoke('browser_reload', { profileId, tabId }); return }
  if (mod && !event.shiftKey && key === 'j') { event.preventDefault(); root.querySelector<HTMLButtonElement>('#downloads-button')?.click(); return }
  if (mod && key === 'l') { event.preventDefault(); setLibrary(false); setCommandBar(false); address.focus(); address.select() }
  if (mod && key === 't') { event.preventDefault(); void newTab() }
  if (mod && key === 'w') { event.preventDefault(); if (pageViews.closePeek()) return; const tabId = activeTabId(); if (tabId) closeTabAnimated(tabId) }
})

// Pages sent by other LEVI apps (`--space <id> --open <url>`) wait in Rust until this
// chrome takes them. The empty first tab is reused; otherwise each page gets a new tab.
let drainingLaunches = false
let drainAgain = false
async function openLaunchUrl(url: string) {
  closePanels()
  const active = tabsState?.tabs.find((tab) => tab.id === tabsState?.activeTabId)
  const tabId = active && !active.loading && !active.currentUrl && active.page !== 'ai' ? active.id : await invoke<string>('browser_new_tab', { profileId })
  await invoke<string>('browser_navigate', { profileId, tabId, input: url, searchTemplate: searchEngine.value, here: true })
}
async function drainLaunchQueue() {
  if (drainingLaunches) { drainAgain = true; return }
  drainingLaunches = true
  try {
    do {
      drainAgain = false
      for (const url of await invoke<string[]>('browser_take_launch_urls', { profileId })) await openLaunchUrl(url)
    } while (drainAgain)
  } catch (error) { showMessage(`Could not open the requested page: ${String(error)}`) }
  finally { drainingLaunches = false }
}

void Promise.all([
  listen('browser:profiles-changed', () => void refreshProfiles()),
  listen('browser:open-request', () => void drainLaunchQueue(), { target: { kind: 'Webview', label: `chrome-${profileId}` } }),
  listen<NavigationEvent>('browser:navigation-state', (event) => {
    if (event.payload.profileId !== profileId) {
      console.warn('[LEVI_DIAG] ignored cross-profile navigation state event')
      return
    }
    updateNavigation(event.payload.state)
  }, { target: { kind: 'Webview', label: `chrome-${profileId}` } }),
  listen<TabsState>('browser:tabs-state', (event) => { renderTabs(event.payload); if (event.payload.activeTabId !== activeTabId()) { /* state refresh follows in command response */ } }, { target: { kind: 'Webview', label: `chrome-${profileId}` } }),
  listen<{ matches: number; active: number }>('browser:find-result', event => {
    const { matches, active } = event.payload
    findCount.textContent = !findInput.value ? '' : matches ? `${active} of ${matches}` : 'No matches'
  }),
  listen<{ chatId: string | null }>('ai:page', event => { if (event.payload.chatId) void aiChat.start(event.payload.chatId) }),
  listen<string>('browser:notice', event => showMessage(event.payload)),
  // A still of the page, shown while a panel is open and the live page is hidden.
  listen<Record<string, string> | null>('browser:page-snapshot', event => pageViews.stills(event.payload ?? {})),
  listen<Layout>('browser:layout', event => pageViews.place(event.payload)),
  listen<PanelState>('browser:panel', event => pageViews.panel(event.payload)),
  listen<{ url: string; id: string; lang: string }>('browser:language', ({ payload }) => {
    if (activeTabId() === payload.id && frontTab()?.currentUrl === payload.url) offerTranslation(payload.url, payload.lang)
  }),
  listen<{ url: string; title: string }>('browser:edit-bookmark', event => editBookmark(event.payload)),
  listen<{ id: string; url: string; name: string }>('browser:edit-site', event => pageViews.editSite(event.payload)),
  listen<{ id: string; name: string }>('browser:edit-group', event => nameGroup(event.payload)),
  listen('browser:bookmarks-changed', () => void bookmarksChanged()),
  // A shortcut pressed while a website had focus, forwarded by the main process.
  listen<string>('browser:shortcut', (event) => {
    switch (event.payload) {
      case 'command-bar': setCommandBar(!commandBar.isOpen()); break
      case 'history': setLibrary(libraryPanel.hidden !== false, 'history'); break
      case 'bookmarks': setLibrary(true, 'bookmarks'); break
      case 'bookmark': bookmarkButton.click(); break
      case 'address': closePanels(); address.focus(); address.select(); break
      case 'new-tab': void newTab(); break
      case 'start-page': closePanels(); root.querySelector<HTMLInputElement>('#big-search-input')!.focus(); break
      case 'ai-page': closePanels(); void aiChat.start(); break
      case 'spaces': closePanels(); setProfileMenu(true); profileMenu.querySelector<HTMLButtonElement>('button')?.focus(); break
      case 'private': root.querySelector<HTMLButtonElement>('#private-button')?.click(); break
      case 'keys': toolsMenu?.toggleKeys(); break
      case 'find': void openFind(); break
      case 'find-next': if (findBar.hidden) void openFind(); else find(true); break
      case 'find-previous': if (findBar.hidden) void openFind(); else find(false); break
      case 'close-tab': { const tabId = activeTabId(); if (tabId) closeTabAnimated(tabId); break }
      case 'reload': { const tabId = activeTabId(); if (tabId) void invoke('browser_reload', { profileId, tabId }); break }
      case 'downloads': root.querySelector<HTMLButtonElement>('#downloads-button')?.click(); break
      case 'back': { const tabId = activeTabId(); if (tabId) void invoke('browser_back', { profileId, tabId }); break }
      case 'forward': { const tabId = activeTabId(); if (tabId) void invoke('browser_forward', { profileId, tabId }); break }
    }
  }, { target: { kind: 'Webview', label: `chrome-${profileId}` } }),
  // Tab search in another Space asked this Space to bring one of its tabs forward.
  listen<string>('browser:select-tab', (event) => {
    void invoke('browser_select_tab', { profileId, tabId: event.payload }).catch((error) => showMessage(String(error)))
  }, { target: { kind: 'Webview', label: `chrome-${profileId}` } }),
]).then(async () => { await refresh(); void pageViews.start(); await drainLaunchQueue(); await offerRestore(); void paintNewTab() }).catch((error: unknown) => showMessage(`Could not listen for browser updates: ${String(error)}`))
