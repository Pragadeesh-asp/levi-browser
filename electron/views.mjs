// Two things at once: split view, the link preview and the side panel for favourite sites.
// All three use ordinary tab records. Only the ones in ctx.tabs show in the tab strip; a
// preview sits in ctx.peek and the panel's pages in ctx.panel.pages.
import { Menu } from 'electron'
import { randomUUID } from 'node:crypto'
import { safeHttpUrl, readJson, writeJsonAtomic } from './core.mjs'
import { clampPanel, clampRatio, ratioAt } from './layout.mjs'

const maxSites = 24

export const emptyPanel = () => ({ open: false, width: 380, current: null, sites: [], pages: new Map(), loaded: null })
export function isShown(ctx, tab) {
  const front = ctx.tabs.find(item => item.id === ctx.activeTabId)
  return Boolean(front) && (front === tab || (Boolean(tab.pair) && tab.pair === front.pair))
}
export function shownTabs(ctx) {
  const front = ctx.tabs.find(item => item.id === ctx.activeTabId)
  return !front ? [] : front.pair ? [front.pair.left, front.pair.right] : [front]
}
/** Every page a window holds, in the tab strip or not. */
export function allPages(ctx) { return [...ctx.tabs, ...(ctx.peek ? [ctx.peek] : []), ...ctx.panel.pages.values()] }

export function createViews(host) {
  const { activate, activeTab, areaOf, closeTab, contentOwners, createTab, emitTabs, focusPage, install, keepStills, makeTab, navigateTab, panelFile, sendEvent, tabAddress, updatePageBounds } = host
  const notice = (ctx, text) => sendEvent(ctx, 'browser:notice', text)

  function discard(ctx, tab) {
    contentOwners.delete(tab.wcId)
    if (ctx.fullscreenTab === tab) host.leaveFullscreen(ctx)
    try { ctx.win.contentView.removeChildView(tab.view) } catch { /* Removed with the window. */ }
    try { tab.view.webContents?.destroy() } catch { /* Already gone. */ }
    if (!ctx.closed) void host.clearSitesOnClose(ctx, [tab])
  }

  /* ---------- Split view ---------- */
  function unpair(tab) {
    const { pair } = tab
    if (!pair) return null
    pair.left.pair = null; pair.right.pair = null
    return pair.left === tab ? pair.right : pair.left
  }
  // The two tabs of a pair stay side by side in the tab strip.
  function pairTabs(ctx, left, right, ratio = 0.5) {
    if (left === right) return
    unpair(left); unpair(right)
    ctx.tabs.splice(ctx.tabs.indexOf(right), 1)
    ctx.tabs.splice(ctx.tabs.indexOf(left) + 1, 0, right)
    left.pair = right.pair = { left, right, ratio: clampRatio(ratio) }
  }
  function refresh(ctx, tab) { if (tab) activate(ctx, tab); updatePageBounds(ctx); emitTabs(ctx) }

  /** Opens an address beside a tab. In split view it takes over the other side, where Back returns. */
  async function openBeside(ctx, url, from = activeTab(ctx)) {
    if (!from || !ctx.tabs.includes(from)) { await createTab(ctx, url); return }
    const other = from.pair ? (from.pair.left === from ? from.pair.right : from.pair.left) : null
    if (other) { refresh(ctx, other); await navigateTab(ctx, other, url); focusPage(ctx); return }
    const tab = makeTab(ctx, url)
    ctx.tabs.splice(ctx.tabs.indexOf(from) + 1, 0, tab)
    install(ctx, tab); pairTabs(ctx, from, tab); refresh(ctx, tab)
    await navigateTab(ctx, tab, url); focusPage(ctx)
  }

  function besideCurrent(ctx, tab) {
    const front = activeTab(ctx)
    if (!front || front === tab) return
    const partner = front.pair ? (front.pair.left === front ? front.pair.right : front.pair.left) : null
    // A side that holds nothing yet makes room for the chosen tab.
    if (partner && partner !== tab && front.pair && isEmpty(front)) {
      const { ratio, left } = front.pair
      if (left === front) pairTabs(ctx, tab, partner, ratio); else pairTabs(ctx, partner, tab, ratio)
      front.pair = null
      refresh(ctx, tab); focusPage(ctx)
      if (ctx.tabs.includes(front)) void closeTab(ctx, front.id)
      return
    }
    pairTabs(ctx, front, tab); refresh(ctx, tab); focusPage(ctx)
  }
  const isEmpty = tab => !tabAddress(tab) && !tab.loading && !tab.opened && tab.page !== 'ai'

  function splitRows(ctx) {
    const front = activeTab(ctx), { pair } = front
    if (!pair) {
      const others = ctx.tabs.filter(tab => tab !== front && !isEmpty(tab)).slice(0, 20)
      return [
        { label: 'New page beside this one', click: () => void toggleSplit(ctx) },
        ...(others.length ? [{ type: 'separator' }, ...others.map(tab => ({ label: (tab.title || tabAddress(tab) || 'LEVI AI').slice(0, 60), click: () => { if (ctx.tabs.includes(tab)) besideCurrent(ctx, tab) } }))] : []),
      ]
    }
    const other = pair.left === front ? pair.right : pair.left
    return [
      { label: 'Swap sides', click: () => { if (front.pair === pair) { pairTabs(ctx, pair.right, pair.left, 1 - pair.ratio); refresh(ctx) } } },
      { label: 'Same width', click: () => { pair.ratio = 0.5; updatePageBounds(ctx) } },
      { type: 'separator' },
      { label: 'Separate into two tabs', click: () => { if (front.pair === pair) { unpair(front); refresh(ctx) } } },
      { label: 'Close the other page', click: () => { if (ctx.tabs.includes(other)) void closeTab(ctx, other.id) } },
    ]
  }
  async function toggleSplit(ctx) {
    const front = activeTab(ctx)
    if (!front || front.pair) return
    const tab = makeTab(ctx, null)
    ctx.tabs.splice(ctx.tabs.indexOf(front) + 1, 0, tab)
    install(ctx, tab); pairTabs(ctx, front, tab); refresh(ctx, tab)
    ctx.win.webContents.focus(); sendEvent(ctx, 'browser:shortcut', 'start-page')
  }
  async function split(ctx, args) {
    const front = activeTab(ctx)
    if (!front) return null
    if (args.action === 'open') await toggleSplit(ctx)
    else if (args.action === 'menu') Menu.buildFromTemplate(splitRows(ctx)).popup({ window: ctx.win })
    else if (args.action === 'ratio' && front.pair) { front.pair.ratio = typeof args.x === 'number' ? ratioAt(args.x, areaOf(ctx).area) : clampRatio(args.value); updatePageBounds(ctx) }
    else if (args.action === 'swap' && front.pair) splitRows(ctx)[0].click()
    else if (args.action === 'separate' && front.pair) { unpair(front); refresh(ctx) }
    else if (args.action === 'with') { const tab = ctx.tabs.find(item => item.id === args.tabId); if (tab) besideCurrent(ctx, tab) }
    return null
  }

  /* ---------- Link preview ---------- */
  async function openPeek(ctx, raw) {
    const url = safeHttpUrl(raw)
    if (!url) { notice(ctx, 'Only website links can be previewed.'); return }
    if (ctx.peek) { await navigateTab(ctx, ctx.peek, url); return }
    const tab = makeTab(ctx, url)
    install(ctx, tab)
    const run = ctx.peekRun = (ctx.peekRun ?? 0) + 1
    await keepStills(ctx, () => run === ctx.peekRun)
    if (ctx.closed || ctx.peek || run !== ctx.peekRun) { discard(ctx, tab); return }
    ctx.peek = tab; ctx.findOpen = false
    updatePageBounds(ctx); emitTabs(ctx)
    const done = navigateTab(ctx, tab, url)
    if (!ctx.overlay) tab.view.webContents.focus()
    await done
  }
  /** Takes the preview away from over the page and returns it. */
  function takePeek(ctx) {
    const tab = ctx.peek
    ctx.peekRun = (ctx.peekRun ?? 0) + 1
    ctx.peek = null
    return tab
  }
  function closePeek(ctx, focus = true) {
    if (!ctx.peek) { ctx.peekRun = (ctx.peekRun ?? 0) + 1; return }
    discard(ctx, takePeek(ctx))
    if (ctx.closed) return
    updatePageBounds(ctx); emitTabs(ctx)
    if (focus) focusPage(ctx)
  }
  function keepPeek(ctx, beside) {
    const tab = takePeek(ctx), front = activeTab(ctx)
    if (!tab) return
    if (beside && front?.pair) {
      const { pair } = front, isLeft = pair.left === front, other = isLeft ? pair.right : pair.left, { ratio } = pair
      ctx.tabs.splice(ctx.tabs.indexOf(other) + 1, 0, tab)
      if (isLeft) pairTabs(ctx, front, tab, ratio); else pairTabs(ctx, tab, front, ratio)
    } else {
      ctx.tabs.splice(ctx.tabs.indexOf(front) + 1, 0, tab)
      if (beside && front) pairTabs(ctx, front, tab)
      // A tab that already shows two pages stays together; the new one goes after both.
      else if (front?.pair && front.pair.left === front) { ctx.tabs.splice(ctx.tabs.indexOf(tab), 1); ctx.tabs.splice(ctx.tabs.indexOf(front.pair.right) + 1, 0, tab) }
    }
    refresh(ctx, tab); focusPage(ctx)
  }

  /* ---------- Side panel ---------- */
  async function loadPanel(ctx) {
    const { panel } = ctx
    panel.loaded ??= (ctx.private ? Promise.resolve(null) : readJson(panelFile(ctx.profileId), null)).then(saved => {
      if (!saved || typeof saved !== 'object') return
      panel.width = Number(saved.width) || panel.width
      panel.sites = (Array.isArray(saved.sites) ? saved.sites : []).filter(site => site?.id && safeHttpUrl(site.url)).slice(0, maxSites)
      panel.current = panel.sites.some(site => site.id === saved.current) ? saved.current : null
    })
    await panel.loaded
    return panel
  }
  async function savePanel(ctx) {
    if (ctx.private) return
    const { width, current, sites } = ctx.panel
    await writeJsonAtomic(panelFile(ctx.profileId), { width, current, sites }).catch(error => console.error('[LEVI] side panel not saved:', error?.message))
  }
  const problem = page => page.error ?? (host.covered(page) ? 'Set aside while you focus. It comes back when the focus time ends.' : null)
  const panelPage = ctx => ctx.panel.open && ctx.panel.current ? ctx.panel.pages.get(ctx.panel.current) ?? null : null
  function panelState(ctx) {
    const { open, current, sites, pages } = ctx.panel, page = panelPage(ctx)
    return {
      open, current,
      sites: sites.map(({ id, url, name, icon }) => ({ id, url, name, icon: icon ?? null, awake: pages.has(id), audible: Boolean(pages.get(id)?.view.webContents?.isCurrentlyAudible?.()) })),
      page: page ? { title: page.title ?? '', url: tabAddress(page), loading: page.loading, error: problem(page), canGoBack: page.index > 0 } : null,
    }
  }
  /** Keeps a site's icon for the panel once its page has loaded one. */
  function noteIcon(ctx, tab) {
    const site = ctx.panel.sites.find(item => ctx.panel.pages.get(item.id) === tab)
    if (!site || !tab.favicon || tab.favicon === site.icon || tab.favicon.length > 60_000) return
    site.icon = tab.favicon; void savePanel(ctx)
  }
  function showPanel(ctx, open, id = ctx.panel.current) {
    const { panel } = ctx, before = panelPage(ctx)
    if (before) before.lastActiveAt = Date.now()
    panel.open = open
    const site = panel.sites.find(item => item.id === id) ?? null
    if (open) {
      panel.current = site?.id ?? null
      if (site && !panel.pages.has(site.id)) {
        const tab = makeTab(ctx, site.url)
        panel.pages.set(site.id, tab); install(ctx, tab)
        void navigateTab(ctx, tab, site.url).catch(error => console.error('[LEVI] side panel page:', error?.message))
      }
    }
    updatePageBounds(ctx); emitTabs(ctx)
    const page = panelPage(ctx)
    if (page) { page.lastActiveAt = Date.now(); if (!ctx.overlay) page.view.webContents.focus() }
    else if (!open) focusPage(ctx)
    else ctx.win.webContents.focus()
    void savePanel(ctx)
  }
  function dropPanelPage(ctx, tab) {
    for (const [id, page] of ctx.panel.pages) if (page === tab) {
      ctx.panel.pages.delete(id); discard(ctx, tab)
      if (ctx.panel.current === id) ctx.panel.current = null
      if (!ctx.closed) { updatePageBounds(ctx); emitTabs(ctx) }
    }
  }
  /** Frees side pages nobody has looked at for a while. Music and typed text keep one open. */
  function restPanel(ctx, minutes, keepsAwake) {
    const front = panelPage(ctx)
    if (front) front.lastActiveAt = Date.now()
    if (!minutes) return
    for (const [id, tab] of ctx.panel.pages) {
      if (tab === front || tab.typed || tab.usesMedia || tab.loading || tab.view.webContents.isCurrentlyAudible() || keepsAwake(tab.currentUrl)) continue
      if (Date.now() - tab.lastActiveAt < minutes * 60_000) continue
      ctx.panel.pages.delete(id); discard(ctx, tab); emitTabs(ctx)
    }
  }
  function siteFrom(args) {
    const url = host.websiteAddress(args.url)
    return { url, name: String(args.name ?? '').trim().slice(0, 80) || new URL(url).hostname.replace(/^www\./, '') }
  }
  async function addSite(ctx, args) {
    const panel = await loadPanel(ctx), site = siteFrom(args)
    let found = panel.sites.find(item => item.url === site.url)
    if (!found) {
      if (panel.sites.length >= maxSites) throw new Error(`The side panel holds up to ${maxSites} sites. Remove one first.`)
      found = { id: randomUUID(), ...site, ...(typeof args.icon === 'string' && /^data:image\//.test(args.icon) && args.icon.length < 60_000 ? { icon: args.icon } : {}) }
      panel.sites.push(found)
    }
    showPanel(ctx, true, found.id)
  }
  function removeSite(ctx, id) {
    const { panel } = ctx, page = panel.pages.get(id)
    panel.sites = panel.sites.filter(site => site.id !== id)
    if (panel.current === id) panel.current = null
    if (page) { panel.pages.delete(id); discard(ctx, page) }
    updatePageBounds(ctx); emitTabs(ctx); void savePanel(ctx)
  }
  function moveSite(ctx, id, step) {
    const { sites } = ctx.panel, at = sites.findIndex(site => site.id === id), to = at + step
    if (at < 0 || to < 0 || to >= sites.length) return
    sites.splice(to, 0, ...sites.splice(at, 1)); emitTabs(ctx); void savePanel(ctx)
  }
  async function panelCommand(ctx, args) {
    const panel = await loadPanel(ctx), page = panelPage(ctx)
    const site = panel.sites.find(item => item.id === args.id)
    switch (args.action) {
      case 'state': break
      case 'toggle': showPanel(ctx, !panel.open); break
      case 'close': showPanel(ctx, false); break
      case 'show': if (site && panel.open && panel.current === site.id) showPanel(ctx, false); else showPanel(ctx, true, site?.id ?? null); break
      case 'add': await addSite(ctx, args); break
      case 'edit': {
        if (!site) break
        const next = siteFrom(args), moved = next.url !== site.url
        Object.assign(site, next)
        const open = panel.pages.get(site.id)
        if (moved) { delete site.icon; if (open) void navigateTab(ctx, open, site.url).catch(() => undefined) }
        emitTabs(ctx); await savePanel(ctx); break
      }
      case 'remove': if (site) removeSite(ctx, site.id); break
      case 'width': panel.width = clampPanel(Number(args.width), ctx.win.getContentBounds().width); updatePageBounds(ctx); if (args.done) void savePanel(ctx); break
      case 'back': if (page && page.index > 0) await host.stepTab(ctx, page, -1); break
      case 'reload': if (page) await host.reloadTab(ctx, page); break
      case 'open-tab': if (page && tabAddress(page)) await createTab(ctx, tabAddress(page)); break
      case 'menu': if (site) {
        const at = panel.sites.indexOf(site)
        Menu.buildFromTemplate([
          { label: 'Change name or address…', click: () => sendEvent(ctx, 'browser:edit-site', { id: site.id, url: site.url, name: site.name }) },
          { label: 'Back to its first page', enabled: panel.pages.has(site.id), click: () => { const open = panel.pages.get(site.id); if (open) void navigateTab(ctx, open, site.url).catch(() => undefined) } },
          { label: 'Open in a tab', click: () => void createTab(ctx, site.url) },
          { type: 'separator' },
          { label: 'Move up', enabled: at > 0, click: () => moveSite(ctx, site.id, -1) },
          { label: 'Move down', enabled: at + 1 < panel.sites.length, click: () => moveSite(ctx, site.id, 1) },
          { type: 'separator' },
          { label: `Remove ${site.name}`, click: () => removeSite(ctx, site.id) },
        ]).popup({ window: ctx.win })
      } break
      default: throw new Error('Unknown side panel action.')
    }
    return panelState(ctx)
  }

  async function peekCommand(ctx, args) {
    if (args.action === 'open') await openPeek(ctx, args.url)
    else if (args.action === 'keep') keepPeek(ctx, false)
    else if (args.action === 'beside') keepPeek(ctx, true)
    else if (args.action === 'close') closePeek(ctx)
    return null
  }
  const peekState = ctx => ctx.peek ? { title: ctx.peek.title ?? '', url: tabAddress(ctx.peek) ?? ctx.peek.pendingTarget, loading: ctx.peek.loading, error: problem(ctx.peek) } : null

  /** A page outside the tab strip closed itself, or its shortcut asked to. */
  function closeSidePage(ctx, tab) {
    if (ctx.peek === tab) closePeek(ctx)
    else dropPanelPage(ctx, tab)
  }
  return { split, splitRows, unpair, openBeside, besideCurrent, openPeek, closePeek, peekCommand, peekState, panelCommand, panelPage, panelState, loadPanel, addSite, noteIcon, restPanel, closeSidePage, showPanel }
}
