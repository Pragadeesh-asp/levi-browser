// LEVI's own character: websites in LEVI's themes, reading mode, focus mode and the break timer.
import { BrowserWindow, powerMonitor } from 'electron'
import { readFile } from 'node:fs/promises'
import { safeHttpUrl } from './core.mjs'
import { restyle } from './page/restyle.mjs'
import { breakStep, cleanHost, defaultFocusSites, focusCovers, siteCovers } from './tabs.mjs'
import { allPages } from './views.mjs'

const world = 1790
export const looks = ['a', 'b', 'c']
const breakChoices = [0, 25, 50, 90]
// A quick look for a page with several real paragraphs; the full reading runs only on request.
const looksReadable = `(() => { if (location.pathname === '/' && !location.search) return false
  let long = 0, size = 0; for (const p of document.querySelectorAll('p')) { const n = p.innerText.trim().length; if (n > 110) { long++; size += n } if (long >= 4 && size > 900) return true } return false })()`

export function createCalm(host) {
  const { contexts, emitTabs, navigateTab, profileById, readerFile, sendEvent, settings, saveSettings, stepTab, updatePageBounds, websiteAddress } = host
  let active = 0, fonts = {}, reader = null, endTimer

  /* ---------- Websites in LEVI's themes ---------- */
  const lookOf = (ctx, url) => { const look = ctx.privacy.sites[cleanHost(url)]?.look; return looks.includes(look) ? look : null }
  async function fontOf(look) {
    fonts[look] ??= readFile(host.fontFile(look)).then(bytes => bytes.toString('base64')).catch(() => '')
    return await fonts[look]
  }
  async function dress(ctx, tab, always = false) {
    const wc = tab.view.webContents, url = tab.currentUrl
    if (!url || !wc || wc.isDestroyed()) return
    const look = lookOf(ctx, url)
    if (!look && !always) return
    const space = profileById(ctx.profileId)?.accent ?? '#8CC4FF', n = parseInt(space.slice(1), 16)
    const args = [look, `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`, look ? await fontOf(look) : '']
    if (wc.isDestroyed() || tab.currentUrl !== url) return
    await wc.executeJavaScriptInIsolatedWorld(world, [{ code: `(${restyle})(${args.map(value => JSON.stringify(value)).join(',')})` }]).catch(error => console.error('[LEVI] site not restyled:', error?.message))
  }
  /** Repaints every open page of a site after its look changed. */
  async function redress(site) {
    for (const ctx of contexts) if (ctx.profileId) for (const tab of allPages(ctx)) if (!tab.sleeping && cleanHost(tab.currentUrl) === site) await dress(ctx, tab, true)
  }

  /* ---------- Reading mode ---------- */
  async function noticeArticle(ctx, tab) {
    const wc = tab.view.webContents, url = tab.currentUrl
    if (!url || tab.error || !wc || wc.isDestroyed()) return
    const found = await wc.executeJavaScriptInIsolatedWorld(world, [{ code: looksReadable }]).catch(() => false)
    if (tab.currentUrl !== url || ctx.closed || Boolean(found) === Boolean(tab.readable)) return
    tab.readable = Boolean(found); emitTabs(ctx)
  }
  async function readerCommand(ctx, tab, args) {
    if (!tab) return null
    if (args.action === 'toggle' || args.action === 'close') {
      if (tab.reader) { tab.reader = null; updatePageBounds(ctx); emitTabs(ctx); host.focusPage(ctx); return null }
      if (args.action === 'close') return null
      if (!tab.currentUrl || tab.error) throw new Error('Open an article first.')
      reader ??= await readFile(readerFile, 'utf8')
      const url = tab.currentUrl
      const article = await tab.view.webContents.executeJavaScriptInIsolatedWorld(world, [{ code: `${reader}\n;globalThis.__leviArticle()` }]).catch(() => null)
      if (tab.currentUrl !== url || ctx.closed) return null
      if (!article) throw new Error('LEVI found no article on this page.')
      tab.reader = { ...article, url, images: new Set(article.blocks.filter(block => block.type === 'image').map(block => block.src)) }
      updatePageBounds(ctx); emitTabs(ctx); ctx.win.webContents.focus()
      return null
    }
    if (!tab.reader) return null
    if (args.action === 'get') { const { images: _images, ...article } = tab.reader; return article }
    // Pictures come through the Space, like the rest of the page, and only those of this article.
    if (args.action === 'image' && tab.reader.images.has(args.src)) {
      try {
        const response = await ctx.session.fetch(args.src, { signal: AbortSignal.timeout(15_000) })
        const type = (response.headers.get('content-type') ?? '').split(';')[0].trim()
        const bytes = response.ok && type.startsWith('image/') ? Buffer.from(await response.arrayBuffer()) : null
        return bytes?.length && bytes.length < 8_000_000 ? `data:${type};base64,${bytes.toString('base64')}` : null
      } catch { return null }
    }
    if (args.action === 'link' && safeHttpUrl(args.url)) await navigateTab(ctx, tab, safeHttpUrl(args.url))
    return null
  }

  /* ---------- Focus mode ---------- */
  const focus = () => settings().focus
  const covered = tab => focusCovers(focus(), tab.currentUrl ?? tab.pendingNavigationUrl, Date.now())
  /** Pages set aside keep their state; only their sound stops. */
  function quiet(ctx) {
    for (const tab of allPages(ctx)) {
      const now = covered(tab), wc = tab.view.webContents
      if (now === Boolean(tab.quiet) || !wc || wc.isDestroyed()) continue
      tab.quiet = now; wc.setAudioMuted(now || Boolean(tab.muted))
      if (now && tab.floating) { tab.floating = null; void host.unfloatVideo(tab) }
    }
  }
  function changed() {
    clearTimeout(endTimer)
    const { until, allowed } = focus(), now = Date.now()
    const next = Math.min(...[until, ...Object.values(allowed ?? {})].filter(time => time > now))
    if (Number.isFinite(next)) endTimer = setTimeout(() => {
      if (focus().until <= Date.now() && focus().minutes) { focus().minutes = 0; host.broadcast('browser:notice', 'Focus time is over. Well done. Your sites are back.') }
      changed()
    }, Math.min(next - now + 200, 2_000_000_000))
    for (const ctx of contexts) if (ctx.profileId) { updatePageBounds(ctx); emitTabs(ctx) }
    host.broadcast('browser:calm', state())
  }
  const state = () => ({ until: focus().until > Date.now() ? focus().until : 0, sites: focus().sites, breakMinutes: settings().breakMinutes })
  async function command(ctx, tab, args) {
    const now = Date.now()
    switch (args.action) {
      case 'state': return state()
      case 'start': {
        const minutes = Math.round(Number(args.minutes))
        if (!(minutes >= 5 && minutes <= 480)) throw new Error('Choose between 5 minutes and 8 hours.')
        Object.assign(focus(), { until: now + minutes * 60_000, minutes, allowed: {} }); break
      }
      case 'stop': Object.assign(focus(), { until: 0, minutes: 0, allowed: {} }); break
      case 'allow': { const site = focus().sites.find(item => siteCovers(item, tab?.currentUrl ?? '')); if (site) focus().allowed = { ...focus().allowed, [site]: now + 5 * 60_000 }; break }
      case 'back': if (tab && tab.index > 0) await stepTab(ctx, tab, -1); else if (tab) await host.showLeviPage(ctx, tab); return state()
      case 'add-site': { const site = cleanHost(websiteAddress(args.site)); if (!focus().sites.includes(site)) focus().sites = [...focus().sites, site].slice(0, 100); break }
      case 'remove-site': focus().sites = focus().sites.filter(site => site !== args.site); break
      case 'break-every': if (!breakChoices.includes(args.minutes)) throw new Error('Unknown break time.'); settings().breakMinutes = args.minutes; active = 0; break
      case 'break-now': sendEvent(ctx, 'browser:break', { asked: true }); return state()
      case 'break-later': active = Math.max(0, settings().breakMinutes * 60 - 300); return state()
      default: throw new Error('Unknown focus action.')
    }
    await saveSettings(); changed()
    return state()
  }

  /* ---------- Breaks ---------- */
  function tick(seconds) {
    const minutes = settings().breakMinutes
    if (!minutes) { active = 0; return }
    const win = BrowserWindow.getFocusedWindow(), ctx = win ? [...contexts].find(item => item.win === win && item.profileId) : null
    active = breakStep(active, { seconds, idle: powerMonitor.getSystemIdleTime(), inUse: Boolean(ctx) })
    if (active < minutes * 60 || !ctx) return
    // Never over a full-screen video or a call; it waits until that is done.
    if (ctx.fullscreenTab || ctx.overlay || allPages(ctx).some(tab => tab.usesMedia)) return
    active = 0; sendEvent(ctx, 'browser:break', { asked: false })
  }

  function load() {
    const saved = settings().focus
    settings().focus = {
      until: Number(saved?.until) || 0, minutes: Number(saved?.minutes) || 0, allowed: {},
      sites: Array.isArray(saved?.sites) ? saved.sites.filter(site => typeof site === 'string').slice(0, 100) : [...defaultFocusSites],
    }
    if (!breakChoices.includes(settings().breakMinutes)) settings().breakMinutes = 0
    setInterval(() => tick(20), 20_000)
    changed()
  }
  return { dress, redress, noticeArticle, readerCommand, covered, quiet, command, load }
}
