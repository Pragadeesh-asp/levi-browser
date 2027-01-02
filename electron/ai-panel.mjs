// LEVI AI inside the browser window: the floating button and its mini chat (one small native
// view above the page), the chats of each Space, and the connection settings.
import { readVisibleTab } from './screen-text.mjs'
import { WebContentsView, clipboard, safeStorage, screen } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { AiError, aiActions, aiBaseUrl, aiMessages, aiModels, aiProviders, askAi, chatTitle, isLocalAi } from './ai.mjs'
import { hostnameOf, pageUrl, readJson, writeJsonAtomic } from './core.mjs'

const buttonSize = 68
const panelSize = { width: 400, height: 620 }
const margin = 8
const maxChats = 100
const readablePage = `(() => {
  const main = [...document.querySelectorAll('article, main, [role="main"]')].sort((a, b) => b.innerText.length - a.innerText.length)[0]
  const text = main && main.innerText.length > 600 ? main.innerText : document.body?.innerText ?? ''
  return text.replace(/[ \\t]+/g, ' ').replace(/\\n\\s*\\n+/g, '\\n\\n').trim().slice(0, 60000)
})()`

export function createAiPanel(host) {
  const { dataRoot, settings, saveSettings, send, activeTab, pageUrlFor, preloadPath, chromeContexts, chromeTop, chatsFile, openTab, showPage, pageKey } = host
  const settingsFile = join(dataRoot, 'ai.json')
  let saved = { provider: 'freellmapi', baseUrl: aiProviders.freellmapi.baseUrl, model: 'auto', key: '' }
  let memoryKey = ''

  /* ---------- Connection ---------- */
  async function load() {
    const file = await readJson(settingsFile, {})
    if (aiProviders[file?.provider]) saved = { ...saved, ...file }
    try { saved.baseUrl = aiBaseUrl(saved.baseUrl) } catch { saved.baseUrl = aiProviders.freellmapi.baseUrl; saved.key = '' }
  }
  // The key is encrypted for this Windows account and never goes back to a window.
  function readKey() {
    if (!saved.key) return memoryKey
    try { return safeStorage.decryptString(Buffer.from(saved.key, 'base64')) } catch { return '' }
  }
  function connection() {
    const provider = aiProviders[saved.provider]
    return { name: saved.provider === 'custom' ? hostnameOf(saved.baseUrl) || provider.name : provider.name, baseUrl: saved.baseUrl, model: saved.model, key: readKey() }
  }
  function status() {
    const { name, baseUrl, model, key } = connection()
    const needsKey = aiProviders[saved.provider].needsKey
    return {
      provider: saved.provider, name, baseUrl, model, hasKey: Boolean(key), needsKey, local: isLocalAi(baseUrl),
      ready: Boolean(baseUrl && model && (key || !needsKey)), button: settings().aiButton !== false,
      providers: Object.entries(aiProviders).map(([id, item]) => ({ id, ...item })),
    }
  }
  async function saveConnection(args) {
    if (!aiProviders[args.provider]) throw new Error('Unknown AI service.')
    const baseUrl = aiBaseUrl(args.baseUrl), model = String(args.model ?? '').trim().slice(0, 200)
    // A key belongs to the service it was entered for; it never follows to another address.
    const moved = new URL(baseUrl).origin !== new URL(saved.baseUrl).origin
    const key = typeof args.key === 'string' ? args.key.trim().slice(0, 4000) : ''
    if (moved || args.forgetKey) { saved.key = ''; memoryKey = '' }
    if (key) {
      if (/\s/.test(key)) throw new Error('The key must not contain spaces.')
      if (safeStorage.isEncryptionAvailable()) { saved.key = safeStorage.encryptString(key).toString('base64'); memoryKey = '' }
      else { saved.key = ''; memoryKey = key } // Kept until LEVI closes, not written unprotected.
    }
    saved = { ...saved, provider: args.provider, baseUrl, model }
    await writeJsonAtomic(settingsFile, saved)
    host.broadcast('ai:status', status())
    return status()
  }

  /* ---------- Chats ---------- */
  const summary = chat => ({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt })
  async function chatsOf(ctx) {
    if (!ctx.ai.chats) ctx.ai.loading ??= (ctx.private ? Promise.resolve([]) : readJson(chatsFile(ctx.profileId), [])).then(list => {
      ctx.ai.chats ??= (Array.isArray(list) ? list : []).filter(chat => chat?.id && Array.isArray(chat.messages))
    })
    await ctx.ai.loading
    return ctx.ai.chats
  }
  async function saveChats(ctx) {
    ctx.ai.chats.sort((a, b) => b.updatedAt - a.updatedAt); ctx.ai.chats.splice(maxChats)
    send(ctx, 'ai:chats', ctx.ai.chats.filter(chat => chat.messages.length).map(summary))
    if (!ctx.private) await writeJsonAtomic(chatsFile(ctx.profileId), ctx.ai.chats.filter(chat => chat.messages.length)).catch(error => console.error('[LEVI] AI chats not saved:', error?.message))
  }
  const shown = chat => ({ ...summary(chat), messages: chat.messages.map(({ prompt: _prompt, ...item }) => item) })

  async function readPage(tab) {
    const url = tab?.currentUrl
    if (!url || tab.error) throw new AiError('Open a website first, then ask about it.')
    if (tab.sleeping) throw new AiError(`“${tab.title || url}” is sleeping. Open it once, then ask again.`)
    let text = ''
    try { text = await Promise.race([tab.view.webContents.executeJavaScriptInIsolatedWorld(1789, [{ code: readablePage }]), new Promise(done => setTimeout(done, 5000, ''))]) } catch { /* Reported below. */ }
    if (typeof text !== 'string' || text.length < 20) throw new AiError(`LEVI can't read any text on “${tab.title || url}”.`)
    return { title: tab.title || hostnameOf(url) || url, url, text }
  }

  async function ask(ctx, args) {
    const chats = await chatsOf(ctx)
    const action = args.action ? aiActions[args.action] : null
    if (args.action && !action) throw new Error('Unknown AI action.')
    const typed = String(args.text ?? '').trim().slice(0, 20_000)
    if (!action && !typed) throw new Error('Type a question first.')
    if (!status().ready) throw new AiError('Connect an AI service first.')
    let chat = chats.find(item => item.id === args.chatId)
    if (chat && ctx.ai.runs.has(chat.id)) throw new AiError('LEVI AI is still answering.')
    const wanted = Array.isArray(args.tabIds) ? args.tabIds.slice(0, 6).map(id => ctx.tabs.find(tab => tab.id === id)).filter(Boolean) : []
    if (action?.needs === 'tabs' && wanted.length < 2) throw new AiError('Pick at least two open tabs to compare.')
    const tabs = wanted.length ? wanted : args.page || action?.needs === 'page' ? [activeTab(ctx)] : []
    const pages = await Promise.all(tabs.map(readPage))
    const message = { id: randomUUID(), role: 'user', text: typed, at: Date.now() }
    if (action?.needs === 'selection') {
      const selection = String(args.selection ?? '').trim().slice(0, 20_000)
      if (!selection) throw new AiError('Select some text first.')
      message.text = `${action.label}: “${selection.length > 220 ? `${selection.slice(0, 219)}…` : selection}”`
      message.prompt = `${action.prompt}\n\n<page>\n${selection.replace(/<\/?page\b/gi, '<_page')}\n</page>`
    } else if (action) { message.text = typed ? `${action.label}: ${typed}` : action.label; message.prompt = `${action.prompt}${typed ? `\n${typed}` : ''}` }
    if (pages.length) { message.pages = pages.map(({ title, url }) => ({ title, url })); ctx.ai.pages.set(message.id, pages) }
    if (!chat) { chat = { id: randomUUID(), title: chatTitle(pages.length === 1 && action ? `${action.label}: ${pages[0].title}` : message.text), updatedAt: Date.now(), messages: [] }; chats.unshift(chat) }
    chat.messages.push(message)
    void answer(ctx, chat)
    return shown(chat)
  }

  async function answer(ctx, chat) {
    const reply = { id: randomUUID(), role: 'assistant', text: '', at: Date.now(), pending: true }
    const stop = new AbortController()
    ctx.ai.runs.set(chat.id, stop)
    const messages = aiMessages(chat, ctx.ai.pages, ctx.private)
    chat.messages.push(reply); chat.updatedAt = Date.now()
    send(ctx, 'ai:chat', shown(chat)); void saveChats(ctx)
    let idle, paint = 0
    const waiting = ms => { clearTimeout(idle); idle = setTimeout(() => stop.abort(new AiError('The AI took too long to answer. Try again.')), ms) }
    const update = () => send(ctx, 'ai:text', { chatId: chat.id, message: { ...reply } })
    waiting(90_000)
    try {
      const { model } = await askAi(connection(), messages, {
        signal: stop.signal,
        onText: text => { waiting(60_000); reply.text = text; if (Date.now() - paint > 60) { paint = Date.now(); update() } },
      })
      if (model) reply.model = String(model).slice(0, 120)
    } catch (error) {
      if (stop.signal.reason === 'stopped') reply.stopped = true
      else reply.error = error instanceof AiError ? error.message : 'The connection to the AI broke off. Try again.'
    } finally {
      clearTimeout(idle); ctx.ai.runs.delete(chat.id)
      delete reply.pending; chat.updatedAt = Date.now()
      if (!ctx.closed && ctx.ai.chats.includes(chat)) { update(); await saveChats(ctx) }
    }
  }

  /* ---------- The floating button and mini chat ---------- */
  function attach(ctx) {
    // The session of LEVI's own windows, not the Space's: it holds the theme and no website data.
    const view = new WebContentsView({ webPreferences: {
      preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    } })
    view.setBackgroundColor('#00000000'); view.setVisible(false)
    const wc = view.webContents
    ctx.ai = { view, wcId: wc.id, open: false, loaded: false, chats: null, loading: null, runs: new Map(), pages: new Map(), drag: null }
    chromeContexts.set(wc.id, ctx)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', event => event.preventDefault())
    wc.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape' && ctx.ai.open) { event.preventDefault(); openMini(ctx, false) }
      else if (pageKey(ctx, input)) event.preventDefault()
    })
    ctx.win.contentView.addChildView(view)
    void wc.loadURL(pageUrlFor('ai.html', { profile: ctx.profileId, ...(ctx.private ? { private: '1' } : {}) })).then(() => { if (!ctx.closed) { ctx.ai.loaded = true; layout(ctx) } }).catch(error => console.error('[LEVI] AI button did not load:', error?.message))
  }

  // Page views are added as tabs open, so the button is put back on top of them.
  function raise(ctx) { if (ctx.ai && !ctx.win.isDestroyed()) ctx.win.contentView.addChildView(ctx.ai.view) }

  function space(ctx) {
    const { width, height } = ctx.win.getContentBounds()
    const size = ctx.ai.open ? { width: Math.min(panelSize.width, width - margin * 2), height: Math.min(panelSize.height, height - chromeTop(ctx) - margin * 2) } : { width: buttonSize, height: buttonSize }
    return { size, left: margin, top: chromeTop(ctx) + margin, right: Math.max(margin, width - buttonSize - margin), bottom: Math.max(chromeTop(ctx) + margin, height - buttonSize - margin) }
  }
  // The button's place is kept as a share of the free space, so it fits any window size.
  function layout(ctx) {
    if (!ctx.ai || ctx.win.isDestroyed()) return
    const { view, open, loaded } = ctx.ai
    const visible = loaded && !ctx.overlay && !ctx.fullscreenTab && activeTab(ctx)?.page !== 'ai' && (open || settings().aiButton !== false)
    if (visible) {
      const room = space(ctx), spot = settings().aiSpot ?? { x: 1, y: 1 }
      const x = room.left + (room.right - room.left) * spot.x, y = room.top + (room.bottom - room.top) * spot.y
      const fit = (value, from, to) => Math.round(Math.max(from, Math.min(value, Math.max(from, to))))
      const { width, height } = room.size
      view.setBounds({
        x: fit(x + buttonSize - width, room.left, room.right + buttonSize - width),
        y: fit(y + buttonSize - height, room.top, room.bottom + buttonSize - height), width, height,
      })
    }
    view.setVisible(visible)
  }
  function drag(ctx, phase) {
    const pointer = screen.getCursorScreenPoint()
    if (phase === 'cancel') { ctx.ai.drag = null; return }
    if (phase === 'start') { ctx.ai.drag = { pointer, from: ctx.ai.view.getBounds() }; return }
    if (!ctx.ai.drag) return
    const { from, pointer: at } = ctx.ai.drag, room = space(ctx)
    const share = (value, low, high) => high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 1
    // A chat as tall or wide as the window can't move that way, so the button keeps its place there.
    const free = { x: room.size.width < room.right + buttonSize - room.left, y: room.size.height < room.bottom + buttonSize - room.top }
    settings().aiSpot = {
      x: free.x ? share(from.x + from.width - buttonSize + pointer.x - at.x, room.left, room.right) : settings().aiSpot?.x ?? 1,
      y: free.y ? share(from.y + from.height - buttonSize + pointer.y - at.y, room.top, room.bottom) : settings().aiSpot?.y ?? 1,
    }
    layout(ctx)
    if (phase === 'end') { ctx.ai.drag = null; void saveSettings(); for (const other of host.contexts()) if (other !== ctx) layout(other) }
  }
  function openMini(ctx, open, chatId) {
    if (!ctx.ai || ctx.closed) return
    // On the AI page the same chat is already in front.
    if (open && activeTab(ctx)?.page === 'ai') { if (chatId) send(ctx, 'ai:page', { chatId }); return }
    ctx.ai.open = open; layout(ctx)
    send(ctx, 'ai:mini', { open, chatId: chatId ?? null })
    if (open) ctx.ai.view.webContents.focus()
    else host.focusPage(ctx)
  }
  /** Runs a right-click action or an address-bar question in the mini chat. */
  async function askInMini(ctx, args) {
    if (!status().ready) { openMini(ctx, true); return }
    try { openMini(ctx, true, (await ask(ctx, args)).id) }
    catch (error) { openMini(ctx, true); send(ctx, 'ai:problem', error.message) }
  }

  function dispose(ctx) {
    if (!ctx.ai) return
    for (const run of ctx.ai.runs.values()) run.abort('stopped')
    chromeContexts.delete(ctx.ai.wcId)
    try { ctx.ai.view.webContents?.destroy() } catch { /* Already disposed with the window. */ }
  }

  async function clearChats(ctx) {
    for (const run of ctx.ai.runs.values()) run.abort('stopped')
    await chatsOf(ctx); ctx.ai.chats = []; ctx.ai.pages.clear()
    await saveChats(ctx); send(ctx, 'ai:chat', null)
  }

  async function command(ctx, name, args) {
    const chatId = typeof args.chatId === 'string' ? args.chatId : null
    switch (name) {
      case 'ai_status': return status()
      case 'ai_save': return await saveConnection(args)
      case 'ai_models': return await aiModels(connection())
      case 'ai_chats': return (await chatsOf(ctx)).filter(chat => chat.messages.length).map(summary)
      case 'ai_chat': { const chat = (await chatsOf(ctx)).find(item => item.id === chatId); return chat ? shown(chat) : null }
      case 'ai_ask': return await ask(ctx, args)
      case 'ai_ask_mini': await askInMini(ctx, args); return null
      case 'ai_stop': ctx.ai.runs.get(chatId)?.abort('stopped'); return null
      case 'ai_retry': {
        const chat = (await chatsOf(ctx)).find(item => item.id === chatId)
        if (!chat || ctx.ai.runs.has(chat.id)) return null
        while (chat.messages.at(-1)?.role === 'assistant') chat.messages.pop()
        if (chat.messages.length) void answer(ctx, chat)
        return null
      }
      case 'ai_delete': {
        ctx.ai.runs.get(chatId)?.abort('stopped')
        const chats = await chatsOf(ctx), at = chats.findIndex(item => item.id === chatId)
        if (at >= 0) chats.splice(at, 1)
        await saveChats(ctx); return null
      }
      case 'ai_screen': return await readVisibleTab(ctx, activeTab, args.tabId)
      case 'ai_tabs': {
        const front = activeTab(ctx)
        return ctx.tabs.filter(tab => tab.currentUrl && !tab.error).map(tab => ({ id: tab.id, title: tab.title || tab.currentUrl, host: hostnameOf(tab.currentUrl), front: tab === front, sleeping: Boolean(tab.sleeping) }))
      }
      case 'ai_mini': openMini(ctx, Boolean(args.open), chatId); return null
      case 'ai_drag': drag(ctx, args.phase); return null
      case 'ai_page': if (ctx.ai.open) openMini(ctx, false); ctx.ai.pageChat = chatId; await showPage(ctx, Boolean(args.newTab)); send(ctx, 'ai:page', { chatId }); return null
      case 'ai_link': { const url = pageUrl(args.url); if (!url || !/^https?:/.test(url)) throw new Error('That link can’t be opened.'); await openTab(ctx, url); return null }
      case 'ai_copy': clipboard.writeText(String(args.text ?? '').slice(0, 200_000)); return null
      case 'ai_button': settings().aiButton = Boolean(args.on); await saveSettings(); for (const item of host.contexts()) layout(item); host.broadcast('ai:status', status()); return null
      default: throw new Error('Unsupported LEVI command.')
    }
  }
  return { load, attach, raise, layout, dispose, command, askInMini, clearChats, openMini }
}
