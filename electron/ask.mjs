// Small LEVI windows that ask something on behalf of a website: a name and password for a site
// that uses the browser's own login box, a page's prompt(), what to share in a call, and choices
// such as a permission.
import { app, BrowserWindow, desktopCapturer } from 'electron'

/** host: { contentOwners, chromeContexts, pageUrlFor, preloadPath, isChromeUrl, isShown, notice, hostKey } */
export function createAsk(host) {
  const lines = new Map() // One question at a time in each window.

  /** Resolves to the answer, or null when it was cancelled, the window closed or the page went away. */
  function ask(ctx, wc, question, already = () => null) {
    // The answer before this one is put into effect first; it may settle this question too.
    const run = async () => await new Promise(done => setImmediate(done)) ?? already() ?? (ctx.closed || ctx.win.isDestroyed() || wc?.isDestroyed() ? null : await new Promise(done => {
      const win = new BrowserWindow({
        parent: ctx.win, modal: true, show: false, frame: false, resizable: false, minimizable: false, maximizable: false, skipTaskbar: true,
        width: question.kind === 'share' ? 720 : 460, height: question.kind === 'share' ? 600 : ['login', 'master'].includes(question.kind) ? 430 : 330,
        backgroundColor: '#101318', title: 'LEVI Browser',
        webPreferences: { preload: host.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
      })
      const id = win.webContents.id, entry = { id: `ask-${id}`, win, chromeId: id, profileId: null, private: false, closed: false, tabs: [], question, answer: null }
      const gone = () => { if (!win.isDestroyed()) win.close() }
      host.chromeContexts.set(id, entry)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (event, url) => { if (!host.isChromeUrl(url)) event.preventDefault() })
      // The page that asked is gone once its tab opens another one.
      const moved = details => { if (details.isMainFrame && !details.isSameDocument) gone() }
      wc?.once('destroyed', gone); wc?.on('did-start-navigation', moved)
      win.on('closed', () => {
        entry.closed = true; host.chromeContexts.delete(id); if (wc && !wc.isDestroyed()) { wc.off('destroyed', gone); wc.off('did-start-navigation', moved) }
        if (!ctx.closed && !ctx.win.isDestroyed()) ctx.win.focus()
        done(entry.answer)
      })
      void win.loadURL(host.pageUrlFor('ask.html')).then(() => { if (!win.isDestroyed()) { win.show(); win.focus() } }).catch(gone)
    }))
    const turn = (lines.get(ctx) ?? Promise.resolve()).then(run, run)
    lines.set(ctx, turn)
    return turn
  }

  /** A question with buttons. Resolves to the number of the one that was pressed, or -1. */
  async function choose(ctx, wc, { bar, title, detail = '', buttons, main = 0, danger = false, icon = 'ask' }, already) {
    const answer = await ask(ctx, wc, { kind: 'choice', bar, title, detail, buttons, main, danger, icon }, already)
    return Number.isInteger(answer?.pick) && answer.pick in buttons ? answer.pick : -1
  }

  function command(ctx, args) {
    if (!ctx.question) throw new Error('This window has no question.')
    if (args.action === 'answer') ctx.answer = args.value ?? null
    if (args.action !== 'state') { ctx.win.close(); return null }
    return ctx.question
  }

  function start() {
    app.on('login', (event, wc, details, auth, callback) => {
      const owner = contentOwner(wc), page = owner?.tab.pendingNavigationUrl ?? owner?.tab.currentUrl
      // A picture or frame from elsewhere must not be able to ask for a password on another site's page.
      if (!owner || (!auth.isProxy && !details.isRequestForNavigation && host.hostKey(page) !== host.hostKey(details.url))) return
      event.preventDefault()
      const frame = !auth.isProxy && host.hostKey(page) !== host.hostKey(details.url)
      void ask(owner.ctx, wc, {
        kind: 'login', host: auth.port && ![80, 443].includes(auth.port) ? `${auth.host}:${auth.port}` : auth.host, realm: String(auth.realm ?? '').slice(0, 120),
        proxy: auth.isProxy, again: !details.firstAuthAttempt, insecure: !auth.isProxy && !details.url.startsWith('https:'), inside: frame ? host.hostKey(page) : null,
      }).then(answer => typeof answer?.name === 'string' ? callback(answer.name, String(answer.password ?? '')) : callback()).catch(() => callback())
    })
  }
  const contentOwner = wc => wc ? host.contentOwners.get(wc.id) : null

  /** window.prompt(): the page waits for the answer. */
  async function prompt(event, message) {
    const wc = event.sender, owner = contentOwner(wc), frame = event.senderFrame
    if (!owner || !frame || owner.ctx.closed || !(owner.tab.popup || host.isShown(owner.ctx, owner.tab))) return null
    if (frame !== wc.mainFrame && frame.origin !== wc.mainFrame.origin) return null // As in Chrome: not from other sites' frames.
    if (owner.tab.promptsOff === wc.mainFrame.url) return null
    const answer = await ask(owner.ctx, wc, { kind: 'prompt', host: host.hostKey(wc.getURL()) || 'This page', message: String(message?.text ?? '').slice(0, 2000), value: String(message?.value ?? '').slice(0, 10_000), again: owner.tab.promptedAt > Date.now() - 10_000 })
    owner.tab.promptedAt = Date.now()
    if (answer?.stop) owner.tab.promptsOff = wc.getURL()
    return typeof answer?.text === 'string' ? answer.text : null
  }

  /** Meetings and recorders: nothing is shared until a screen or window is chosen here. */
  async function share(ctx, request, callback) {
    const frame = request.frame, owner = [...host.contentOwners.values()].find(item => item.ctx.session === ctx.session && (item.tab.view?.webContents ?? null)?.mainFrame === frame?.top)
    try {
      if (!owner || !request.videoRequested) { callback(null); return }
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 }, fetchWindowIcons: false })
      const answer = await ask(owner.ctx, owner.tab.view.webContents, {
        kind: 'share', host: host.hostKey(request.securityOrigin), sound: request.audioRequested && process.platform === 'win32',
        sources: sources.map(item => ({ id: item.id, name: item.name, screen: item.id.startsWith('screen:'), picture: item.thumbnail.isEmpty() ? null : item.thumbnail.toDataURL() })),
      })
      const video = sources.find(item => item.id === answer?.id)
      if (!video || frame.isDestroyed()) { callback(null); return }
      owner.tab.usesMedia = true // A call must not be put to sleep.
      callback({ video: { id: video.id, name: video.name }, ...(answer.sound === true && request.audioRequested ? { audio: 'loopback' } : {}) })
    } catch (error) {
      console.error('[LEVI] screen sharing failed:', error?.message)
      try { callback(null) } catch { /* The page is gone. */ }
    }
  }

  return { ask, choose, command, prompt, share, start }
}
