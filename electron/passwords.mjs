// Saved passwords: one encrypted store for each Space, the small box that fills or saves them on
// websites, and the Passwords window. A website gets a password only after the person picks it in
// LEVI's own box, and only on the site it was saved for.
import { BrowserWindow, WebContentsView, app, clipboard, dialog, safeStorage } from 'electron'
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { copyFile, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import { sameSite, writeJsonAtomic } from './core.mjs'
import { helloAsk, helloReady } from './hello.mjs'
import { cleanEntry, cleanVault, fitsSite, health, isWeak, loginsFor, makePassword, mergeEntries, readExport, siteName, siteOrigin, toCsv, weigh } from './vault.mjs'

const derive = promisify(scrypt)
const boxWidth = 340
const openFor = 5 * 60_000 // After proving who they are, the person isn't asked again for five minutes.

/** host: { ask, choose, chromeContexts, chromeTop, contentOwners, createTab, cursor, fileFor, isChromeUrl, isShown, pageUrlFor, preloadPath, sendEvent } */
export function createPasswords(host) {
  const stores = new Map(), unlocked = new Map(), wrong = new Map(), windows = new Map(), imports = new Map()

  /* ---------- The store ---------- */
  async function read(profileId) {
    let file
    try { file = JSON.parse(await readFile(host.fileFor(profileId), 'utf8')) }
    catch (error) { if (error?.code === 'ENOENT') return cleanVault(null); throw new Error('The saved passwords of this Space can’t be read. Nothing was changed.', { cause: error }) }
    // Never start over when this fails: saving would then replace passwords that may still be rescued.
    try { return cleanVault(JSON.parse(safeStorage.decryptString(Buffer.from(file.data, 'base64')))) }
    catch (error) { throw new Error('The saved passwords of this Space can’t be unlocked by this Windows account. Nothing was changed.', { cause: error }) }
  }
  function open(profileId) {
    if (!stores.has(profileId)) {
      const work = read(profileId)
      stores.set(profileId, work)
      work.catch(() => stores.delete(profileId)) // Another try may succeed.
    }
    return stores.get(profileId)
  }
  async function save(profileId, vault) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows can’t encrypt passwords right now, so LEVI didn’t save any.')
    const file = host.fileFor(profileId)
    await copyFile(file, `${file}.bak`).catch(error => { if (error?.code !== 'ENOENT') throw error })
    await writeJsonAtomic(file, { v: 1, data: safeStorage.encryptString(JSON.stringify(vault)).toString('base64') })
    for (const [ctx, win] of windows) if (ctx.profileId === profileId && !win.isDestroyed()) win.webContents.send('levi:event:passwords:changed', null)
  }
  /** Changes the store as one step, one change after another. When it can't be written, the old one stays in use. */
  const turns = new Map()
  function change(profileId, work) {
    const step = async () => {
      const before = await open(profileId), next = { ...before, entries: [...before.entries], never: [...before.never], made: [...before.made] }
      const result = work(next)
      await save(profileId, next)
      stores.set(profileId, Promise.resolve(next))
      return result
    }
    const run = (turns.get(profileId) ?? Promise.resolve()).then(step, step)
    turns.set(profileId, run.catch(() => undefined))
    return run
  }
  /** Moves saved logins without replacing conflicting passwords or the destination's lock. */
  // Authenticate both ends without returning secrets to the renderer or using a CSV.
  async function importLogins(ctx, sourceId, sourceName, stillValid) {
    const source = await open(sourceId)
    const why = 'import saved logins from ' + sourceName
    if (source.gate) {
      const answer = await host.ask(ctx, null, { kind: 'master', why, again: false, make: false })
      if (typeof answer?.word !== 'string' || !await fitsGate(sourceId, source.gate, answer.word)) {
        throw new Error('Source password not confirmed. Nothing was imported.')
      }
    } else if (!await helloReady() || !await helloAsk('LEVI Browser · ' + why)) {
      throw new Error('Windows Hello verification is required to import these passwords.')
    }
    await need(ctx, 'save imported logins to this Space', true)
    if (!stillValid() || await open(sourceId) !== source) throw new Error('Space changed. Please try again.')
    return change(ctx.profileId, target => {
      if (!stillValid()) throw new Error('Space unavailable.')
      const key = entry => JSON.stringify([entry.origin, entry.username.toLowerCase()])
      const known = new Set(target.entries.map(key))
      let added = 0
      for (const entry of source.entries) {
        if (known.has(key(entry))) continue
        known.add(key(entry))
        target.entries.push({ ...entry, id: randomUUID() })
        added++
      }
      return added
    })
  }

  async function transferSpace(sourceId, targetId) {
    const source = await open(sourceId)
    let added = 0
    await change(targetId, target => {
      const known = new Set(target.entries.map(item => `${item.origin}\n${item.username.toLowerCase()}\n${item.password}\n${item.note}`))
      for (const entry of source.entries) {
        const key = `${entry.origin}\n${entry.username.toLowerCase()}\n${entry.password}\n${entry.note}`
        if (known.has(key)) continue
        const copy = { ...entry, id: target.entries.some(item => item.id === entry.id) ? randomUUID() : entry.id }
        target.entries.push(copy); known.add(key); added++
      }
      target.never = [...new Set([...target.never, ...source.never])]
      const made = new Set(target.made.map(item => `${item.origin}\n${item.password}`))
      target.made.push(...source.made.filter(item => { const key = `${item.origin}\n${item.password}`; if (made.has(key)) return false; made.add(key); return true }))
    })
    return { passwords: added }
  }
  function forgetSpace(profileId) {
    stores.delete(profileId); unlocked.delete(profileId); wrong.delete(profileId)
    for (const [ctx, win] of windows) if (ctx.profileId === profileId) { if (!win.isDestroyed()) win.close(); imports.delete(ctx); windows.delete(ctx) }
  }
  const quietly = work => void work.catch(error => console.error('[LEVI] passwords:', error?.message))

  /* ---------- Who is asking ---------- */
  const hashed = async (word, salt) => (await derive(word.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString('base64')
  async function fitsGate(profileId, gate, word) {
    const state = wrong.get(profileId) ?? { count: 0, until: 0 }
    if (Date.now() < state.until) throw new Error('Too many wrong tries. Wait half a minute, then try again.')
    const right = timingSafeEqual(Buffer.from(await hashed(word, gate.salt)), Buffer.from(gate.hash))
    if (right) wrong.delete(profileId)
    else wrong.set(profileId, { count: state.count + 1, until: state.count + 1 >= 5 ? Date.now() + 30_000 : 0 })
    return right
  }
  /** Windows Hello, or the master password of this Space. False when the person cancelled. */
  async function prove(ctx, why, fresh = false) {
    const { profileId } = ctx
    if (!fresh && (unlocked.get(profileId) ?? 0) > Date.now()) return true
    const { gate } = await open(profileId)
    if (gate) {
      for (let again = false; ; again = true) {
        const answer = await host.ask(ctx, null, { kind: 'master', why, again, make: false })
        if (typeof answer?.word !== 'string') return false
        if (await fitsGate(profileId, gate, answer.word)) break
      }
    } else if (await helloReady()) { if (!await helloAsk(`LEVI Browser: ${why}`)) return false }
    else if (!await makeMaster(ctx)) return false
    unlocked.set(profileId, Date.now() + openFor)
    return true
  }
  async function makeMaster(ctx) {
    const answer = await host.ask(ctx, null, { kind: 'master', why: '', again: false, make: true })
    if (typeof answer?.word !== 'string') return false
    if (answer.word.length < 8) throw new Error('A master password needs at least 8 characters.')
    const salt = randomBytes(16).toString('base64'), hash = await hashed(answer.word, salt)
    await change(ctx.profileId, vault => { vault.gate = { salt, hash } })
    return true
  }
  async function need(ctx, why, fresh) { if (!await prove(ctx, why, fresh)) throw new Error('Not confirmed, so nothing happened.') }

  /* ---------- The box above the page ---------- */
  function box(ctx) {
    ctx.pw ??= { view: null, shown: null, waiting: null }
    if (ctx.pw.view?.webContents && !ctx.pw.view.webContents.isDestroyed()) return ctx.pw
    const view = new WebContentsView({ webPreferences: {
      preload: host.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
    } })
    const wc = view.webContents, id = wc.id
    view.setBackgroundColor('#00000000'); view.setVisible(false)
    Object.assign(ctx.pw, { view, shown: null, parent: null, height: 0 })
    host.chromeContexts.set(id, ctx)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', event => event.preventDefault())
    wc.on('destroyed', () => host.chromeContexts.delete(id))
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key !== 'Escape') return
      event.preventDefault()
      const page = ctx.pw.shown?.owner?.wc
      hide(ctx)
      if (page && !page.isDestroyed()) page.focus()
    })
    wc.on('blur', () => { if (ctx.pw.shown?.kind === 'pick') hide(ctx) })
    ctx.pw.ready = wc.loadURL(host.pageUrlFor('fill.html', { profile: ctx.profileId }))
    ctx.pw.ready.catch(error => console.error('[LEVI] password box did not load:', error?.message))
    return ctx.pw
  }
  function hide(ctx) {
    if (!ctx.pw?.shown) return
    ctx.pw.shown = null
    if (ctx.pw.view.webContents && !ctx.pw.view.webContents.isDestroyed()) ctx.pw.view.setVisible(false)
    if (ctx.pw.waiting) quietly(offer(ctx))
  }
  async function show(ctx, win, shown, state) {
    const pw = box(ctx)
    await pw.ready
    if (win.isDestroyed() || ctx.closed) return
    // Always on top of the page it belongs to; pop-up windows have their own.
    if (pw.parent && pw.parent !== win && !pw.parent.isDestroyed()) pw.parent.contentView.removeChildView(pw.view)
    if (pw.parent !== win) {
      pw.parent = win
      if (win !== ctx.win) win.once('close', () => { if (pw.parent === win) { pw.parent = null; hide(ctx); win.contentView.removeChildView(pw.view) } })
    }
    win.contentView.addChildView(pw.view)
    pw.shown = { ...shown, win, at: Date.now() }; pw.height = 0
    pw.view.webContents.send('levi:event:passwords:box', state)
  }
  function place(ctx) {
    const { pw } = ctx
    if (!pw?.shown || !pw.height || pw.shown.win.isDestroyed()) return
    const { shown } = pw, area = shown.win.getContentBounds(), width = Math.min(boxWidth, area.width - 8)
    let x = area.width - width - 12, y = host.chromeTop(ctx) + 10
    if (shown.kind === 'pick') {
      const { spot } = shown
      x = spot.x - 4; y = spot.y + spot.height + 2
      if (y + pw.height > area.height - 4 && spot.y - pw.height - 2 > 0) y = spot.y - pw.height - 2
    }
    pw.view.setBounds({ x: Math.round(Math.max(4, Math.min(x, area.width - width - 4))), y: Math.round(Math.max(4, Math.min(y, area.height - pw.height - 4))), width, height: pw.height })
  }
  /** Called whenever the window's layout changes. */
  function layout(ctx) {
    const shown = ctx.pw?.shown
    if (!shown) return
    if (shown.kind === 'pick') { if (ctx.overlay || (!shown.owner.tab.popup && !host.isShown(ctx, shown.owner.tab))) hide(ctx); return }
    ctx.pw.view.setVisible(Boolean(ctx.pw.height) && !ctx.overlay && !ctx.fullscreenTab); place(ctx)
  }
  /** New page views are added on top, so the box goes back above them. */
  function raise(ctx) { if (ctx.pw?.shown && ctx.pw.parent && !ctx.pw.parent.isDestroyed()) ctx.pw.parent.contentView.addChildView(ctx.pw.view) }

  /* ---------- Filling ---------- */
  /** The page a message came from, when it may use passwords at all. */
  function source(event) {
    const owner = host.contentOwners.get(event.sender.id), frame = event.senderFrame, wc = event.sender
    if (!owner || !frame || owner.ctx.closed || wc.isDestroyed()) return null
    const origin = siteOrigin(frame.url), top = siteOrigin(wc.mainFrame.url)
    if (!origin || !top || frame.origin !== origin) return null // Sandboxed frames have no site of their own.
    const main = frame === wc.mainFrame
    if (!main && !sameSite(frame.url, wc.mainFrame.url)) return null
    return { ctx: owner.ctx, tab: owner.tab, wc, frame, origin, main }
  }
  async function field(event, message) {
    const from = source(event)
    if (!from) return
    const { ctx, tab, wc, origin } = from
    if (ctx.overlay || !(tab.popup || host.isShown(ctx, tab)) || Date.now() - tab.lastGestureAt > 1500) return
    const mouse = from.main ? null : host.cursor() // A frame only knows its place inside itself, so the mouse says where its field is.
    const vault = await open(ctx.profileId), found = loginsFor(vault.entries, origin), made = message.kind === 'new' ? makePassword() : null
    if ((!made && !found.length) || ctx.closed || wc.isDestroyed()) return
    const win = tab.popup ? BrowserWindow.fromWebContents(wc) : ctx.win
    if (!win) return
    const zoom = wc.getZoomFactor(), page = tab.popup ? { x: 0, y: 0 } : tab.view.getBounds(), number = value => Number.isFinite(value) ? value : 0, area = win.getContentBounds()
    const spot = mouse ? { x: mouse.x - area.x, y: mouse.y - area.y, height: 14 } : { x: page.x + number(message.x) * zoom, y: page.y + number(message.y) * zoom, height: Math.min(80, number(message.height) * zoom) }
    await show(ctx, win, { kind: 'pick', owner: from, spot, made, ids: found.map(entry => entry.id) }, {
      kind: 'pick', site: siteName(origin), made, insecure: origin.startsWith('http:') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin),
      logins: found.slice(0, 8).map(entry => ({ id: entry.id, username: entry.username })),
    })
    const { shown } = ctx.pw
    if (!shown) return
    // A box never outlives the page it was opened for.
    const gone = details => { if (!details || (details.isMainFrame && !details.isSameDocument)) { wc.off('destroyed', gone); wc.off('did-start-navigation', gone); if (ctx.pw.shown === shown) hide(ctx) } }
    wc.on('did-start-navigation', gone); wc.once('destroyed', () => gone())
    if (message.keys === true) ctx.pw.view.webContents.focus()
  }
  async function fill(ctx, args) {
    const shown = ctx.pw?.shown
    if (shown?.kind !== 'pick' || Date.now() - shown.at < 250) return // Not a click meant for the page.
    const { frame, origin, wc } = shown.owner, { profileId } = ctx
    ctx.pw.waiting = null
    hide(ctx)
    const vault = await open(profileId)
    let login
    if (args.made) {
      if (!shown.made) return
      login = { username: null, password: shown.made }
      // Kept for 30 days, so a password that was set but never saved isn't lost.
      if (!ctx.private) await change(profileId, next => { next.made = [{ password: shown.made, origin, at: Date.now() }, ...next.made].slice(0, 20) })
    } else {
      const entry = vault.entries.find(item => item.id === args.id && shown.ids.includes(item.id))
      if (!entry) return
      if (vault.askFill && !await prove(ctx, `fill in your password for ${siteName(entry.origin)}`)) return
      login = entry
    }
    // The page may have moved on in the meantime. A frame object belongs to one site's document.
    if (wc.isDestroyed() || frame.isDestroyed() || frame.origin !== origin || (login.origin && !fitsSite(login.origin, frame.origin))) throw new Error('The page changed, so LEVI filled nothing in.')
    frame.send('levi:passwords:fill', { origin, username: login.username, password: login.password })
    wc.focus()
    if (login.id) quietly(change(profileId, next => { next.entries = next.entries.map(item => item.id === login.id ? { ...item, used: Date.now() } : item) }))
  }

  /* ---------- Saving ---------- */
  async function typed(event, message) {
    const from = source(event)
    if (!from || from.ctx.private) return
    const { tab, origin } = from, username = String(message.username ?? '').trim().slice(0, 500), password = String(message.password ?? '').slice(0, 2000)
    if (!password) { if (username) tab.lastUser = { username, origin, at: Date.now() }; return }
    // Many sites ask for the name on one page and for the password on the next.
    const last = tab.lastUser, before = last && Date.now() - last.at < 600_000 && sameSite(last.origin, origin) ? last.username : ''
    const login = { origin, password, fresh: message.fresh === true, at: Date.now(), username: username || before }
    tab.login = login // At once: the page may be gone before the store has been read.
    const vault = await open(from.ctx.profileId), { what } = weigh(vault.entries, login)
    if (!vault.offer || vault.never.includes(origin) || what === 'known') { if (tab.login === login) tab.login = null; if (from.ctx.pw?.waiting === login) from.ctx.pw.waiting = null }
  }
  /** The form is gone, or the next page has loaded: asks to save, unless the site wants the password again. */
  function settled(event, message) {
    const owner = host.contentOwners.get(event.sender.id), login = owner?.tab.login
    if (!login || (message.page === true && event.senderFrame !== event.sender.mainFrame)) return
    owner.tab.login = null
    if (Date.now() - login.at > 90_000 || (message.password === true && !login.fresh)) return // Most likely refused.
    box(owner.ctx).waiting = login
    quietly(offer(owner.ctx))
  }
  /** A sign-in pop-up that closes itself has done its job. */
  function windowClosed(ctx, record) {
    if (!record.login || ctx.closed || Date.now() - record.login.at > 90_000) return
    box(ctx).waiting = record.login; quietly(offer(ctx))
  }
  async function offer(ctx) {
    const login = ctx.pw?.waiting
    if (!login || ctx.closed || ctx.pw.shown?.kind === 'pick') return
    const vault = await open(ctx.profileId)
    if (ctx.pw.waiting !== login) return
    ctx.pw.waiting = null
    const { what, entry } = weigh(vault.entries, login)
    if (what === 'known' || !vault.offer || vault.never.includes(login.origin)) return
    await show(ctx, ctx.win, { kind: 'save', login }, { kind: 'save', site: siteName(login.origin), username: login.username || (entry?.username ?? ''), update: what === 'update', weak: isWeak(login.password, login) })
    const { shown } = ctx.pw
    setTimeout(() => { if (ctx.pw.shown === shown && !ctx.closed) hide(ctx) }, 60_000)
  }
  async function keep(ctx, args) {
    const shown = ctx.pw?.shown
    if (shown?.kind !== 'save' || Date.now() - shown.at < 250) return
    const { login } = shown, username = String(args.username ?? '').trim().slice(0, 500)
    await change(ctx.profileId, vault => {
      if (args.never) { if (!vault.never.includes(login.origin)) vault.never.push(login.origin); return }
      const now = Date.now(), { entry } = weigh(vault.entries, { ...login, username })
      if (entry) vault.entries = vault.entries.map(item => item.id === entry.id ? { ...item, username: username || item.username, password: login.password, changed: item.password === login.password ? item.changed : now, used: now } : item)
      else vault.entries.push(cleanEntry({ ...login, username, used: now }, now))
      vault.made = vault.made.filter(item => item.password !== login.password)
    })
    if (ctx.pw.shown === shown) hide(ctx)
    host.sendEvent(ctx, 'browser:notice', args.never ? `LEVI won’t offer to save passwords for ${siteName(login.origin)}.` : `Password for ${siteName(login.origin)} saved.`)
  }

  /* ---------- The Passwords window ---------- */
  function openWindow(ctx, search = '') {
    const old = windows.get(ctx)
    if (old && !old.isDestroyed()) { if (old.isMinimized()) old.restore(); old.focus(); if (search) old.webContents.send('levi:event:passwords:search', search); return }
    const win = new BrowserWindow({
      parent: ctx.win, show: false, frame: false, width: 900, height: 680, minWidth: 620, minHeight: 460, backgroundColor: '#101318', title: 'Passwords · LEVI Browser',
      webPreferences: { preload: host.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
    })
    const id = win.webContents.id, entry = { id: `passwords-${id}`, win, chromeId: id, profileId: ctx.profileId, private: ctx.private, closed: false, tabs: [], passwordsFor: ctx }
    host.chromeContexts.set(id, entry); windows.set(ctx, win)
    win.setContentProtection(true) // Screen sharing and screenshots see an empty window here.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => { if (!host.isChromeUrl(url)) event.preventDefault() })
    for (const [name, on] of [['maximize', true], ['unmaximize', false]]) win.on(name, () => win.webContents.send('levi:window:resized', on))
    win.on('closed', () => {
      entry.closed = true; host.chromeContexts.delete(id); windows.delete(ctx); imports.delete(ctx); unlocked.delete(ctx.profileId)
      if (!ctx.closed && !ctx.win.isDestroyed()) ctx.win.focus()
    })
    void win.loadURL(host.pageUrlFor('passwords.html', { profile: ctx.profileId, ...(search ? { search } : {}) })).then(() => { if (!win.isDestroyed()) { win.show(); win.focus() } })
      .catch(error => { console.error('[LEVI] passwords window:', error?.message); if (!win.isDestroyed()) win.close() })
  }
  async function state(ctx) {
    const vault = await open(ctx.profileId), notes = health(vault.entries)
    return {
      logins: vault.entries.map(({ id, origin, username, changed, used, note }) => ({ id, origin, site: siteName(origin), username, changed, used, hasNote: Boolean(note), ...notes.get(id) }))
        .sort((a, b) => a.site.localeCompare(b.site) || a.username.localeCompare(b.username)),
      never: vault.never, made: vault.made.map(({ origin, at }, index) => ({ index, site: siteName(origin), at })),
      offer: vault.offer, askFill: vault.askFill, master: Boolean(vault.gate), hello: await helloReady(),
    }
  }
  let copied = null, copiedTimer = null
  function clearCopied() { clearTimeout(copiedTimer); if (copied !== null && clipboard.readText() === copied) clipboard.clear(); copied = null }
  const words = value => { if (typeof value !== 'string' || value.length > 10_000) throw new Error('That isn’t valid.'); return value }

  async function command(caller, args) {
    const ctx = caller.passwordsFor ?? caller, { profileId } = ctx, { win } = caller
    const find = async id => { const entry = (await open(profileId)).entries.find(item => item.id === id); if (!entry) throw new Error('This login no longer exists.'); return entry }
    switch (args.action) {
      // From the box above a page, and the toolbar.
      case 'size': if (ctx.pw?.shown) { ctx.pw.height = Math.max(40, Math.min(600, Math.round(Number(args.height) || 0))); place(ctx); ctx.pw.view.setVisible(!ctx.overlay) } return null
      case 'fill': await fill(ctx, args); return null
      case 'keep': await keep(ctx, args); return null
      case 'hide': hide(ctx); return null
      case 'open': { const site = args.here && ctx.pw?.shown?.owner ? siteName(ctx.pw.shown.owner.origin) : ''; hide(ctx); openWindow(ctx, site); return null }
    }
    if (!caller.passwordsFor) throw new Error('Open the Passwords window for this.')
    switch (args.action) {
      case 'state': return await state(ctx)
      case 'show': {
        const entry = await find(args.id)
        await need(caller, `show your password for ${siteName(entry.origin)}`)
        return { password: entry.password, note: entry.note }
      }
      case 'copy': case 'copy-made': {
        const { made } = await open(profileId), entry = args.action === 'copy' ? await find(args.id) : made[Number(args.index)]
        if (!entry) throw new Error('This password no longer exists.')
        await need(caller, `copy your password for ${siteName(entry.origin)}`)
        clearTimeout(copiedTimer); copied = entry.password; clipboard.writeText(copied); copiedTimer = setTimeout(clearCopied, 30_000)
        return null
      }
      case 'copy-name': clipboard.writeText((await find(args.id)).username); return null
      case 'make': return makePassword({ length: Number(args.length), symbols: args.symbols !== false })
      case 'save': {
        const now = Date.now(), old = args.id ? await find(args.id) : null, origin = siteOrigin(words(args.site))
        if (!origin) throw new Error('Enter a website address, such as example.com.')
        if (old) await need(caller, `change your login for ${siteName(old.origin)}`)
        const next = cleanEntry({ ...old, origin, username: words(args.username), password: words(args.password), note: words(args.note), changed: old?.password === args.password ? old.changed : now })
        if (!next) throw new Error('Enter a password.')
        return await change(profileId, vault => {
          if (vault.entries.some(item => item.id !== next.id && item.origin === next.origin && item.username.toLowerCase() === next.username.toLowerCase())) throw new Error(`There is already a login for ${next.username || 'no user name'} on ${siteName(next.origin)}.`)
          vault.entries = old ? vault.entries.map(item => item.id === next.id ? next : item) : [...vault.entries, next]
          return next.id
        })
      }
      case 'remove': {
        const entry = await find(args.id)
        const pick = await host.choose(caller, null, { bar: 'Passwords', icon: 'key', danger: true, title: `Delete the login for ${siteName(entry.origin)}?`, detail: `${entry.username || 'No user name'}\n\nLEVI forgets this password. Your account on the website stays as it is.`, buttons: ['Delete', 'Cancel'] })
        if (pick !== 0) return false
        await change(profileId, vault => { vault.entries = vault.entries.filter(item => item.id !== entry.id) })
        return true
      }
      case 'visit': { const { origin } = await find(args.id); await host.createTab(ctx, origin); ctx.win.focus(); return null }
      case 'ask-again': await change(profileId, vault => { vault.never = vault.never.filter(item => item !== args.origin) }); return null
      case 'setting': {
        if (!['offer', 'askFill'].includes(args.key)) throw new Error('Unknown setting.')
        if (args.key === 'askFill' && args.value !== true) await need(caller, 'fill in passwords without asking')
        await change(profileId, vault => { vault[args.key] = args.value === true }); return null
      }
      case 'master': {
        // Someone at an open computer must not be able to swap the lock.
        if (args.on) { await need(caller, 'set a master password', true); return (await open(profileId)).gate && !args.change ? true : await makeMaster(caller) }
        if (!await helloReady()) throw new Error('Set up Windows Hello first (Windows Settings → Accounts → Sign-in options), so your passwords stay protected.')
        await need(caller, 'remove the master password', true)
        await change(profileId, vault => { vault.gate = null }); return true
      }
      case 'import': {
        const { canceled, filePaths: [path] } = await dialog.showOpenDialog(win, { title: 'Import passwords', buttonLabel: 'Read file', properties: ['openFile'], filters: [{ name: 'Password export (CSV)', extensions: ['csv'] }] })
        if (canceled || !path) return null
        if ((await stat(path)).size > 20_000_000) throw new Error('This file is too large.')
        const found = readExport(await readFile(path, 'utf8')), { added, same, different } = mergeEntries((await open(profileId)).entries, found.entries)
        imports.set(ctx, { path, entries: found.entries })
        return { file: basename(path), added, same, different, skipped: found.skipped }
      }
      case 'import-go': {
        const found = imports.get(ctx)
        if (!found) throw new Error('Choose the file again.')
        if (args.replace) await need(caller, 'replace saved passwords')
        const result = await change(profileId, vault => { const merged = mergeEntries(vault.entries, found.entries, args.replace === true); vault.entries = merged.entries; return merged })
        found.entries = []
        return { added: result.added, replaced: args.replace ? result.different : 0 }
      }
      case 'import-delete': { const found = imports.get(ctx); imports.delete(ctx); if (found) await unlink(found.path); return null }
      case 'import-end': imports.delete(ctx); return null
      case 'export': {
        await need(caller, 'export all passwords of this Space', true)
        const pick = await host.choose(caller, null, { bar: 'Export passwords', icon: 'key', danger: true, title: 'The file will not be protected', detail: 'Anyone who opens it can read every password of this Space. Delete it as soon as you no longer need it.', buttons: ['Choose where to save', 'Cancel'] })
        if (pick !== 0) return null
        const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: 'LEVI passwords.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] })
        if (canceled || !filePath) return null
        await writeFile(filePath, toCsv((await open(profileId)).entries), 'utf8')
        return basename(filePath)
      }
      default: throw new Error('Unknown password action.')
    }
  }

  function start(ipcMain) {
    const listen = (name, work) => ipcMain.on(`levi:passwords:${name}`, (event, message) => { if (message && typeof message === 'object') quietly((async () => work(event, message))()) })
    listen('field', field); listen('typed', typed); listen('settled', settled)
    listen('away', event => { const owner = host.contentOwners.get(event.sender.id); if (owner?.ctx.pw?.shown?.owner?.wc === event.sender) hide(owner.ctx) })
    app.on('before-quit', clearCopied)
  }
  /** The window lost the keyboard, or its toolbar is being used. */
  const away = ctx => { if (ctx.pw?.shown?.kind === 'pick') hide(ctx) }

  function dispose(ctx) {
    if (!ctx.pw) return
    ctx.pw.shown = null; ctx.pw.waiting = null
    try { ctx.pw.view?.webContents?.destroy() } catch { /* Already gone with the window. */ }
  }

  return { away, command, dispose, layout, openWindow, raise, start, transferSpace, importLogins, forgetSpace, windowClosed }
}
