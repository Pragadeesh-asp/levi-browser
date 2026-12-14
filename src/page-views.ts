/* Everything LEVI draws around pages: the two halves of split view, the side panel and the frame
 * of a link preview. The pages themselves are native views; the main process says where they are. */
import { invoke } from './runtime'
import { icon } from './icons'
import { plainError, type AddressDialog } from './address-dialog'

type Rect = { x: number; y: number; width: number; height: number }
export type Layout = {
  tabs: number; area: Rect; slots: Rect[]; pages: Rect[]; divider: Rect | null
  panel: { width: number; page: Rect; grip: Rect } | null
  peek: Rect | null; peekPage: Rect | null
}
export type Peek = { title: string; url: string | null; loading: boolean; error: string | null }
type Site = { id: string; url: string; name: string; icon: string | null; awake: boolean; audible: boolean }
export type PanelState = {
  open: boolean; current: string | null; sites: Site[]
  page: { title: string; url: string | null; loading: boolean; error: string | null; canGoBack: boolean } | null
}
type ShownTab = { id: string; title: string | null; currentUrl: string | null; loading: boolean; error: string | null; page?: 'home' | 'ai' | null; side: 'left' | 'right' | null; shown: boolean; covered: boolean; reader: boolean }

const hostOf = (url: string | null) => { try { return url ? new URL(url).hostname.replace(/^www\./, '') : '' } catch { return '' } }
const siteColours = ['var(--c1)', 'var(--c3)', 'var(--c2)', 'var(--c4)', 'var(--c6)', 'var(--c5)']

export function installPageViews(root: HTMLElement, profileId: string, showMessage: (text: string) => void, dialog: AddressDialog, closePanels: () => void) {
  root.insertAdjacentHTML('beforeend', `
    <div class="slot-ring" id="ring-0" aria-hidden="true" hidden></div>
    <div class="slot-ring" id="ring-1" aria-hidden="true" hidden></div>
    <button type="button" class="pane-rest" id="pane-rest" hidden><strong></strong><span></span></button>
    <div class="view-grip" id="split-grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the left page" aria-valuemin="20" aria-valuemax="80" title="Drag to resize. Double-click for equal halves." hidden><i></i></div>
    <aside class="side-panel" id="side-panel" aria-label="Side panel" hidden>
      <nav class="side-rail" aria-label="Side panel sites"><div id="side-sites"></div><button type="button" class="side-site side-add lift" id="side-add" title="Add a site" aria-label="Add a site">${icon('plus')}</button></nav>
      <header class="side-head"><strong id="side-title">Side panel</strong>
        <button type="button" class="icon-button lift" id="side-back" aria-label="Back" title="Back">${icon('back')}</button>
        <button type="button" class="icon-button lift" id="side-reload" aria-label="Reload" title="Reload">${icon('reload')}</button>
        <button type="button" class="icon-button lift" id="side-open" aria-label="Open in a tab" title="Open in a tab">${icon('expand')}</button>
        <button type="button" class="icon-button lift" id="side-close" aria-label="Close side panel" title="Close (Alt+P). The site keeps running.">${icon('stop')}</button>
      </header>
      <div class="side-body">
        <section id="side-new">
          <h2>Add a site</h2>
          <p>Keep chat, music or a translator open beside any page. It uses this Space’s sign-ins.</p>
          <button type="button" class="neo-btn primary lift" id="side-this">Add this page</button>
          <form id="side-form"><label>Or type an address<input id="side-address" autocomplete="off" spellcheck="false" placeholder="example.com" /></label><button type="submit" class="neo-btn lift">Add</button></form>
          <p class="side-problem" id="side-problem" role="alert"></p>
          <div id="side-marks"></div>
        </section>
        <section id="side-failed" hidden><h2>This page couldn’t load</h2><p></p><button type="button" class="neo-btn primary lift">Try again</button></section>
      </div>
    </aside>
    <div class="view-grip" id="side-grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Side panel width" title="Drag to resize" hidden><i></i></div>
    <div class="peek-shade" id="peek-shade" hidden></div>
    <section class="peek-card" id="peek-card" aria-label="Link preview" hidden>
      <header><span class="peek-mark">Preview</span><span class="peek-text"><strong></strong><small></small></span>
        <button type="button" class="neo-btn primary lift" data-peek="keep">Keep as tab</button>
        <button type="button" class="neo-btn lift" data-peek="beside">Beside</button>
        <button type="button" class="icon-button lift" data-peek="close" aria-label="Close preview" title="Close (Esc)">${icon('stop')}</button></header>
      <div class="peek-load" aria-hidden="true"></div>
      <p class="peek-problem"></p>
    </section>
    <div id="stills" aria-hidden="true"></div>`)
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const slot = $('#page-slot'), rest = $<HTMLButtonElement>('#pane-rest'), splitGrip = $('#split-grip'), sideGrip = $('#side-grip')
  const panelElement = $('#side-panel'), panelButton = $<HTMLButtonElement>('#panel-button'), splitButton = $<HTMLButtonElement>('#split-button')
  const card = $('#peek-card'), shade = $('#peek-shade'), stillsElement = $('#stills')
  let layout: Layout | null = null
  let shown: ShownTab[] = []
  let activeId = ''
  let peek: Peek | null = null
  let side: PanelState = { open: false, current: null, sites: [], page: null }
  let pictures: Record<string, string> = {}

  const fail = (error: unknown) => showMessage(plainError(error))
  const split = (action: string, values: Record<string, unknown> = {}) => invoke('browser_split', { profileId, action, ...values }).catch(fail)
  const panelDo = (action: string, values: Record<string, unknown> = {}) => invoke<PanelState>('browser_panel', { profileId, action, ...values })
  const put = (element: HTMLElement, rect: Rect) => Object.assign(element.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` })

  function paint() {
    if (!layout) return
    const at = Math.max(0, shown.findIndex(tab => tab.id === activeId)), two = layout.slots.length > 1
    // LEVI's own pages fill the half that is in use; the other half shows what is there.
    put(slot, two ? layout.pages[at] ?? layout.pages[0] : layout.area)
    root.style.setProperty('--area-left', `${layout.area.x}px`)
    root.classList.toggle('is-split', two)
    const column = $('#tab-column')
    column.hidden = !layout.tabs
    if (layout.tabs) put(column, { x: 0, y: layout.area.y, width: layout.tabs, height: layout.area.height })
    for (const index of [0, 1]) {
      const ring = $(`#ring-${index}`)
      ring.hidden = !two
      if (two) { put(ring, layout.slots[index]); ring.classList.toggle('in-use', index === at) }
    }
    const other = two ? shown[1 - at] : undefined
    rest.hidden = !other || (!other.error && !other.covered && !other.reader && Boolean(other.currentUrl || other.loading))
    if (other && !rest.hidden) {
      put(rest, layout.pages[1 - at])
      rest.querySelector('strong')!.textContent = other.error ? 'This page couldn’t load' : other.covered ? 'Set aside while you focus' : other.reader ? 'Reading mode' : other.page === 'ai' ? 'LEVI AI' : 'Start page'
      rest.querySelector('span')!.textContent = other.error ?? 'Click to use this side.'
    }
    splitGrip.hidden = !layout.divider
    if (layout.divider) {
      put(splitGrip, layout.divider)
      splitGrip.setAttribute('aria-valuenow', String(Math.round(layout.slots[0].width / (layout.area.width - layout.divider.width) * 100)))
    }
    splitButton.setAttribute('aria-expanded', String(two))
    splitButton.title = two ? 'Split view: swap, resize or separate' : 'Split view: two pages side by side (Alt+S)'
    panelElement.hidden = sideGrip.hidden = !layout.panel
    panelButton.setAttribute('aria-expanded', String(Boolean(layout.panel)))
    if (layout.panel) {
      put(panelElement, { x: layout.tabs, y: layout.area.y, width: layout.panel.width, height: layout.area.height })
      put(sideGrip, layout.panel.grip)
      sideGrip.setAttribute('aria-valuenow', String(layout.panel.page.width))
    }
    shade.hidden = card.hidden = !layout.peek || !peek
    if (layout.peek && peek) {
      put(shade, layout.area); put(card, layout.peek)
      card.querySelector('strong')!.textContent = peek.title || hostOf(peek.url) || 'Loading…'
      card.querySelector('small')!.textContent = hostOf(peek.url)
      card.classList.toggle('is-loading', peek.loading)
      card.querySelector('.peek-problem')!.textContent = peek.error ?? ''
    }
    const rects: Record<string, Rect | null | undefined> = { 'page-0': layout.pages[0], 'page-1': layout.pages[1], panel: layout.panel?.page, peek: layout.peekPage }
    for (const still of stillsElement.children as HTMLCollectionOf<HTMLElement>) {
      const rect = rects[still.dataset.key ?? '']
      still.hidden = !rect
      if (rect) put(still, rect)
    }
  }

  function paintPanel() {
    const current = side.sites.find(site => site.id === side.current) ?? null
    $('#side-sites').replaceChildren(...side.sites.map((site, i) => {
      const button = document.createElement('button')
      button.type = 'button'; button.className = `side-site lift${site.awake ? ' is-awake' : ''}`
      button.title = `${site.name}\nRight-click to change it`; button.setAttribute('aria-label', site.name)
      button.setAttribute('aria-pressed', String(site.id === side.current))
      if (site.icon) { const image = document.createElement('img'); image.src = site.icon; image.alt = ''; button.append(image) }
      else { button.textContent = (site.name[0] ?? '·').toUpperCase(); button.style.background = siteColours[i % siteColours.length]; button.classList.add('is-letter') }
      button.addEventListener('click', () => { if (site.id !== side.current) void panelDo('show', { id: site.id }).catch(fail) })
      button.addEventListener('contextmenu', event => { event.preventDefault(); void panelDo('menu', { id: site.id }).catch(fail) })
      return button
    }))
    $('#side-add').setAttribute('aria-pressed', String(!current))
    $('#side-title').textContent = current?.name ?? 'Side panel'
    const { page } = side
    $<HTMLButtonElement>('#side-back').hidden = $('#side-reload').hidden = $('#side-open').hidden = !current
    $<HTMLButtonElement>('#side-back').disabled = !page?.canGoBack
    panelElement.classList.toggle('is-loading', Boolean(page?.loading))
    $('#side-new').hidden = Boolean(current)
    $('#side-failed').hidden = !page?.error
    $('#side-failed p').textContent = page?.error ?? ''
    if (!current && side.open) void paintAdd()
  }
  let addUrl: string | null = null
  async function paintAdd() {
    const front = shown.find(tab => tab.id === activeId), taken = new Set(side.sites.map(site => site.url))
    addUrl = front?.currentUrl && !front.error && !taken.has(front.currentUrl) ? front.currentUrl : null
    const button = $<HTMLButtonElement>('#side-this')
    button.hidden = !addUrl
    button.textContent = `Add ${hostOf(addUrl)}`; button.title = addUrl ?? ''
    const marks = (await invoke<{ url: string; title: string }[]>('browser_bookmarks', { profileId }).catch(() => [])).filter(mark => !taken.has(mark.url)).slice(0, 8)
    const list = $('#side-marks')
    if (!marks.length) { list.replaceChildren(); return }
    const heading = document.createElement('h3'); heading.textContent = 'From your bookmarks'
    list.replaceChildren(heading, ...marks.map(mark => {
      const button = document.createElement('button')
      button.type = 'button'; button.className = 'neo-btn lift'; button.textContent = mark.title || hostOf(mark.url); button.title = mark.url
      button.addEventListener('click', () => void add(mark.url, mark.title))
      return button
    }))
  }
  async function add(url: string, name = '') {
    const problem = $('#side-problem')
    problem.textContent = ''
    try { await panelDo('add', { url, name }); $<HTMLInputElement>('#side-address').value = '' } catch (error) { problem.textContent = plainError(error) }
  }

  /** Dragging a divider: pointer capture keeps the moves here while the pointer is over a page. */
  function dragging(grip: HTMLElement, move: (x: number, done: boolean) => void) {
    let frame = 0, last = 0
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      event.preventDefault(); grip.setPointerCapture(event.pointerId); grip.classList.add('is-dragging'); last = event.clientX
    })
    grip.addEventListener('pointermove', event => {
      if (!grip.hasPointerCapture(event.pointerId)) return
      last = event.clientX
      frame ||= requestAnimationFrame(() => { frame = 0; move(last, false) })
    })
    const end = () => { if (!grip.classList.contains('is-dragging')) return; cancelAnimationFrame(frame); frame = 0; grip.classList.remove('is-dragging'); move(last, true) }
    grip.addEventListener('pointerup', end); grip.addEventListener('lostpointercapture', end)
  }
  dragging(splitGrip, x => void split('ratio', { x }))
  splitGrip.addEventListener('dblclick', () => void split('ratio', { value: 0.5 }))
  splitGrip.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -5 : event.key === 'ArrowRight' ? 5 : 0
    if (step) { event.preventDefault(); void split('ratio', { value: (Number(splitGrip.getAttribute('aria-valuenow')) + step) / 100 }) }
  })
  dragging(sideGrip, (x, done) => void panelDo('width', { width: x - 61 - (layout?.tabs ?? 0), done }).catch(fail))
  sideGrip.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -24 : event.key === 'ArrowRight' ? 24 : 0
    if (step && layout?.panel) { event.preventDefault(); void panelDo('width', { width: Number(sideGrip.getAttribute('aria-valuenow')) + 3 + step, done: true }).catch(fail) }
  })

  splitButton.addEventListener('click', () => { closePanels(); void split(layout?.divider ? 'menu' : 'open') })
  panelButton.addEventListener('click', () => { closePanels(); void panelDo('toggle').catch(fail) })
  rest.addEventListener('click', () => { const other = shown.find(tab => tab.id !== activeId); if (other) void invoke('browser_select_tab', { profileId, tabId: other.id }).catch(fail) })
  for (const [id, action] of [['#side-back', 'back'], ['#side-reload', 'reload'], ['#side-open', 'open-tab'], ['#side-close', 'close'], ['#side-failed button', 'reload']] as const) $(id).addEventListener('click', () => void panelDo(action).catch(fail))
  $('#side-add').addEventListener('click', () => void panelDo('show').then(() => $<HTMLInputElement>('#side-address').focus()).catch(fail))
  $('#side-this').addEventListener('click', () => { if (addUrl) void add(addUrl, shown.find(tab => tab.id === activeId)?.title ?? '') })
  $<HTMLFormElement>('#side-form').addEventListener('submit', event => { event.preventDefault(); const { value } = $<HTMLInputElement>('#side-address'); if (value.trim()) void add(value) })
  const peekDo = (action: string) => void invoke('browser_peek', { profileId, action }).catch(fail)
  shade.addEventListener('click', () => peekDo('close'))
  for (const button of card.querySelectorAll<HTMLButtonElement>('[data-peek]')) button.addEventListener('click', () => peekDo(button.dataset.peek!))

  return {
    place(next: Layout) { layout = next; paint() },
    paint(tabs: ShownTab[], active: string, preview: Peek | null) {
      const changed = active !== activeId
      shown = tabs.filter(tab => tab.shown); activeId = active; peek = preview
      paint()
      if (changed && side.open && !side.current) void paintAdd()
    },
    panel(next: PanelState) { side = next; paintPanel() },
    stills(next: Record<string, string>) {
      pictures = next
      stillsElement.replaceChildren(...Object.entries(pictures).map(([key, image]) => {
        const still = document.createElement('div'); still.className = `page-still still-${key}`; still.dataset.key = key
        still.style.backgroundImage = `url("${image}")`
        return still
      }))
      paint()
    },
    editSite(site: { id: string; url: string; name: string }) {
      closePanels()
      dialog.open({
        heading: 'Edit site', eyebrow: 'Side panel', name: site.name, url: site.url, nameHint: hostOf(site.url),
        save: (name, url) => panelDo('edit', { id: site.id, name, url }), remove: () => panelDo('remove', { id: site.id }),
      })
    },
    /** Closes an open preview; false when there is none. */
    closePeek() { if (!peek) return false; peekDo('close'); return true },
    async start() { side = await panelDo('state'); paintPanel() },
  }
}
