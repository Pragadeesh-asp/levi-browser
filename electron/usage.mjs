// How much memory and storage each tab and each Space takes: the figures in the tab bar, the card
// under a tab the mouse rests on, and the lines on the Spaces page. Nothing is measured while the
// setting is off.
import { powerMonitor, WebContentsView } from 'electron'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { memoryOf, processMemory } from './usage-sums.mjs'

const every = 5000, cardWidth = 324, fade = 170, storageAge = 120_000
const alive = wc => Boolean(wc && !wc.isDestroyed())

/** host: { preloadPath, pageUrlFor, chromeContexts, contexts, enabled, metrics, foldersOf, allPages, isShown, sendEvent } */
export function createUsage(host) {
  const storage = new Map()
  let timer = null

  /* ---------- Storage ---------- */
  async function folderSize(folder) {
    let total = 0
    const waiting = [folder]
    while (waiting.length) {
      const at = waiting.pop(), files = []
      for (const item of await readdir(at, { withFileTypes: true }).catch(() => [])) {
        if (item.isDirectory()) waiting.push(join(at, item.name)); else if (item.isFile()) files.push(join(at, item.name))
      }
      for (let i = 0; i < files.length; i += 24) {
        for (const size of await Promise.all(files.slice(i, i + 24).map(file => stat(file).then(info => info.size, () => 0)))) total += size
      }
    }
    return total
  }
  /** The last known size at once, and a fresh one behind it when that is old. */
  function spaceStorage(profileId) {
    const known = storage.get(profileId)
    if (!known?.work && !(Date.now() - known?.at < storageAge)) {
      const work = Promise.all(host.foldersOf(profileId).map(folderSize)).then(sizes => {
        storage.set(profileId, { at: Date.now(), bytes: sizes.reduce((sum, size) => sum + size, 0), work: null })
      }).catch(() => storage.delete(profileId))
      storage.set(profileId, { at: known?.at ?? 0, bytes: known?.bytes ?? null, work })
    }
    return storage.get(profileId)
  }
  /** What the site of this page keeps on disk for itself, as the page engine counts it. */
  async function siteStorage(wc) {
    if (!alive(wc) || !/^https?:/.test(wc.getURL())) return null
    const asked = wc.executeJavaScriptInIsolatedWorld(998, [{ code: 'navigator.storage?.estimate().then(found => found.usage ?? null, () => null) ?? null' }]).catch(() => null)
    const bytes = await Promise.race([asked, new Promise(done => setTimeout(done, 700, null))])
    return Number.isFinite(bytes) ? bytes : null
  }

  /* ---------- Memory ---------- */
  const framePids = wc => {
    if (!alive(wc)) return []
    try { return [...new Set(wc.mainFrame.framesInSubtree.map(frame => frame.osProcessId).filter(Boolean))] } catch { return [] }
  }
  function measure() {
    const memory = processMemory(host.metrics()), tabs = new Map(), spaces = new Map()
    for (const ctx of host.contexts) {
      if (ctx.closed || !ctx.profileId) continue
      for (const page of host.allPages(ctx)) tabs.set(page, framePids(page.view?.webContents))
    }
    const each = memoryOf(tabs, memory.of)
    for (const ctx of host.contexts) {
      if (ctx.closed || !ctx.profileId) continue
      const own = [ctx.win?.webContents, ctx.ai?.view?.webContents, ctx.pw?.view?.webContents, ctx.usage?.view?.webContents].flatMap(framePids)
      const pages = host.allPages(ctx).reduce((sum, page) => sum + (each.get(page)?.bytes ?? 0), 0)
      const used = new Set([...tabs.values()].flat())
      spaces.set(ctx, pages + [...new Set(own)].filter(pid => !used.has(pid)).reduce((sum, pid) => sum + memory.of(pid), 0))
    }
    return { tabs: each, spaces, all: memory.all }
  }
  const front = ctx => ctx.tabs.find(tab => tab.id === ctx.activeTabId) ?? null
  function figures(ctx, now) {
    const disk = ctx.private ? null : spaceStorage(ctx.profileId)
    return {
      on: true, private: Boolean(ctx.private), tab: now.tabs.get(front(ctx))?.bytes ?? 0, space: now.spaces.get(ctx) ?? 0, all: now.all,
      stored: disk?.bytes ?? null,
    }
  }
  function tick() {
    const open = [...host.contexts].filter(ctx => ctx.profileId && !ctx.closed && ctx.win && !ctx.win.isDestroyed() && ctx.win.isVisible() && !ctx.win.isMinimized())
    if (!open.length) return
    const now = measure()
    for (const ctx of open) {
      host.sendEvent(ctx, 'browser:usage', figures(ctx, now))
      if (ctx.usage?.shown) void paint(ctx, now)
    }
  }
  /** Starts or stops measuring, whenever the setting changes. */
  function settle() {
    clearTimeout(timer); timer = null
    if (host.enabled()) {
      const poll = () => {
        tick()
        timer = setTimeout(poll, powerMonitor.isOnBatteryPower() ? every * 3 : every)
      }
      poll()
      return
    }
    for (const ctx of host.contexts) { drop(ctx); host.sendEvent(ctx, 'browser:usage', { on: false }) }
  }

  /* ---------- The card ---------- */
  function card(ctx) {
    ctx.usage ??= { view: null, shown: null, run: 0 }
    if (alive(ctx.usage.view?.webContents)) return ctx.usage
    const view = new WebContentsView({ webPreferences: { preload: host.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false } })
    const wc = view.webContents, id = wc.id
    view.setBackgroundColor('#00000000'); view.setVisible(false)
    host.chromeContexts.set(id, ctx)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', event => event.preventDefault())
    wc.on('destroyed', () => host.chromeContexts.delete(id))
    Object.assign(ctx.usage, { view, shown: null })
    ctx.usage.ready = wc.loadURL(host.pageUrlFor('usage.html', { profile: ctx.profileId }))
    ctx.usage.ready.catch(error => console.error('[LEVI] memory card did not load:', error?.message))
    return ctx.usage
  }
  function details(ctx, what, now) {
    if (what.kind === 'space') {
      const top = ctx.tabs.map(tab => ({ title: tab.title || 'New tab', bytes: now.tabs.get(tab)?.bytes ?? 0 })).sort((a, b) => b.bytes - a.bytes).filter(row => row.bytes).slice(0, 4)
      return { kind: 'space', ...figures(ctx, now), tabs: ctx.tabs.length, asleep: ctx.tabs.filter(tab => tab.sleeping).length, top }
    }
    const tab = ctx.tabs.find(item => item.id === what.tabId)
    if (!tab) return null
    const found = now.tabs.get(tab)
    return {
      kind: 'tab', title: tab.title || 'New tab', url: tab.currentUrl ?? '', sleeping: Boolean(tab.sleeping), private: Boolean(ctx.private),
      memory: found?.bytes ?? 0, shared: found?.shared ?? 0, stored: tab.sleeping ? null : what.stored ?? null,
    }
  }
  async function paint(ctx, now = measure()) {
    const { usage } = ctx, what = usage?.shown
    if (!what) return
    const run = ++usage.run, tab = what.kind === 'tab' ? ctx.tabs.find(item => item.id === what.tabId) : null
    const send = () => {
      if (run !== usage.run || usage.shown !== what || ctx.closed || !alive(usage.view?.webContents)) return
      const state = details(ctx, what, now)
      if (state) usage.view.webContents.send('levi:event:browser:usage-card', state); else hide(ctx)
    }
    send()
    if (!tab || tab.sleeping) return
    // The page counts its own storage, which can take a moment: the card doesn't wait for it.
    const address = tab.currentUrl, bytes = await siteStorage(tab.view?.webContents)
    if (bytes !== null && tab.currentUrl === address && bytes !== what.stored) { what.stored = bytes; send() }
  }
  async function show(ctx, what) {
    const usage = card(ctx)
    clearTimeout(usage.leaving)
    usage.shown = what
    try { await usage.ready } catch { return }
    if (usage.shown !== what || ctx.closed) return
    await paint(ctx)
  }
  /** The card says how tall it is once its words are in place. */
  function place(ctx, height) {
    const { usage } = ctx
    if (!usage?.shown || ctx.win.isDestroyed()) return
    const area = ctx.win.getContentBounds(), { x, y } = usage.shown, tall = Math.min(height, area.height - 8)
    usage.view.setBounds({ x: Math.max(4, Math.min(x, area.width - cardWidth - 4)), y: Math.max(4, Math.min(y, area.height - tall - 4)), width: cardWidth, height: tall })
    ctx.win.contentView.addChildView(usage.view) // Above pages opened since.
    usage.view.setVisible(true)
  }
  function hide(ctx) {
    const { usage } = ctx
    if (!usage?.shown) return
    usage.shown = null; usage.run++
    if (!alive(usage.view?.webContents)) return
    usage.view.webContents.send('levi:event:browser:usage-card', null)
    clearTimeout(usage.leaving)
    usage.leaving = setTimeout(() => { if (!usage.shown && alive(usage.view?.webContents)) usage.view.setVisible(false) }, fade)
  }
  function drop(ctx) {
    const { usage } = ctx
    if (!usage) return
    ctx.usage = null; usage.shown = null; clearTimeout(usage.leaving)
    if (!alive(usage.view?.webContents)) return
    if (ctx.win && !ctx.win.isDestroyed()) ctx.win.contentView.removeChildView(usage.view)
    usage.view.webContents.close()
  }

  async function command(ctx, args) {
    if (args.action === 'state') {
      if (!host.enabled()) return { on: false }
      return ctx.profileId ? figures(ctx, measure()) : { on: true }
    }
    if (!host.enabled()) return null
    if (args.action === 'spaces') {
      const ids = host.profileIds(), now = measure()
      const known = ids.map(id => spaceStorage(id))
      if (known.some(item => item.bytes === null)) await Promise.race([Promise.all(known.map(item => item.work)), new Promise(done => setTimeout(done, 4000))])
      return ids.map(id => ({ id, stored: storage.get(id)?.bytes ?? null, memory: [...now.spaces].filter(([owner]) => owner.profileId === id && !owner.private).reduce((sum, [, bytes]) => sum + bytes, 0) }))
    }
    if (!ctx.profileId) return null
    if (args.action === 'leave') hide(ctx)
    else if (args.action === 'height') { if (Number.isFinite(args.height)) place(ctx, Math.max(20, Math.min(600, Math.round(args.height)))) }
    else if (args.action === 'hover' && Number.isFinite(args.x) && Number.isFinite(args.y)) {
      void show(ctx, { kind: args.kind === 'space' ? 'space' : 'tab', tabId: String(args.tabId ?? ''), x: Math.round(args.x), y: Math.round(args.y) })
    }
    return null
  }
  return { command, measure, settle, hide, dispose: drop, stop: () => clearTimeout(timer) }
}
