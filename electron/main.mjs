import {
  app, BrowserWindow, WebContentsView, ipcMain, session, dialog, shell, Menu,
} from 'electron'
import { FiltersEngine, Request as AdRequest } from '@ghostery/adblocker'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, basename, extname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  describeNavigationError, inDirectory, readJson, resolveAddress, safeHttpUrl, sameSite, validProfileId, writeJsonAtomic,
} from './core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rendererRoot = app.isPackaged ? join(app.getAppPath(), 'dist') : join(here, '..', 'dist')
const preloadPath = join(here, 'preload.cjs')
const chromeHeight = 102
const frame = 4
const maxRequestLog = 600
const allowedPermissions = new Set(['media', 'camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read'])
const filterUrls = [
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/easyprivacy.txt',
]

const chromeContexts = new Map()
const contentOwners = new Map()
const contexts = new Set()
const regularWindows = new Map()
const sessionsConfigured = new WeakSet()
const requestLogs = new Map()
const allowOnce = new Map()
const permissionOnce = new Set()
const activeDownloads = new Map()
const pendingDisposals = new Set()
let filterEngine
let dataRoot
let profilesFile
let profiles = []
let appSettings = {}
let launchQueue = new Map()

function epochSeconds() { return Math.floor(Date.now() / 1000) }
function pathForProfile(id) { if (!validProfileId(id)) throw new Error('Invalid Space identifier.'); return join(dataRoot, 'profiles', id) }
function historyFile(id) { return join(pathForProfile(id), 'history.json') }
function bookmarksFile(id) { return join(pathForProfile(id), 'bookmarks.json') }
function sessionFile(id) { return join(pathForProfile(id), 'last-session.json') }
function privacyFile(id) { return join(pathForProfile(id), 'privacy.json') }
function downloadsFile(id) { return join(pathForProfile(id), 'downloads.json') }
function profileById(id) { return profiles.find(profile => profile.id === id) ?? null }
function hostKey(raw) {
  const value = String(raw ?? '')
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, '') }
  catch { return value.trim().toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '') }
}
function safeHost(raw) { return /^[a-z0-9.-]{1,253}$/i.test(raw) && !raw.includes('..') }
function safeDownloadName(raw) {
  return [...basename(String(raw ?? ''))].map(char => {
    const code = char.codePointAt(0) ?? 0
    return code < 32 || code === 127 || '<>:"/\\|?*'.includes(char) ? '_' : char
  }).join('').trim().slice(0, 180)
}
function defaultPrivacy() {
  return { sites: {}, settings: { blockTrackers: true, blockThirdPartyCookies: true, blockPopups: true, javascriptEnabled: true } }
}
async function loadPrivacy(id) {
  const state = await readJson(privacyFile(id), defaultPrivacy())
  if (!state || typeof state !== 'object') return defaultPrivacy()
  state.sites ??= {}; state.settings ??= {}
  return state
}
async function savePrivacy(id, state) { await writeJsonAtomic(privacyFile(id), state) }

async function initializeProfiles() {
  profiles = await readJson(profilesFile, [])
  if (!Array.isArray(profiles)) profiles = []
  profiles = profiles.filter(p => p && validProfileId(p.id) && typeof p.name === 'string')
  if (!profiles.length) {
    profiles = [
      { id: 'alpha', name: 'Alpha', avatar: 'A', accent: '#FF7A6B' },
      { id: 'beta', name: 'Beta', avatar: 'B', accent: '#6ED3C5' },
    ]
    await writeJsonAtomic(profilesFile, profiles)
  }
  for (const profile of profiles) await mkdir(pathForProfile(profile.id), { recursive: true })
}

async function initializeSettings() {
  appSettings = await readJson(join(dataRoot, 'settings.json'), {})
  appSettings.downloadDirectory = typeof appSettings.downloadDirectory === 'string' && existsSync(appSettings.downloadDirectory)
    ? appSettings.downloadDirectory : app.getPath('downloads')
  appSettings.filterUpdatedAt ??= null
  await writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
}

async function loadFilterEngine() {
  const engineFile = join(dataRoot, 'filter-engine.bin')
  try {
    filterEngine = FiltersEngine.deserialize(new Uint8Array(await readFile(engineFile)))
    return
  } catch { /* Rebuild from bundled and user-updated filter text. */ }
  const base = await readFile(join(here, 'tracker-list.txt'), 'utf8')
  const updates = await readJson(join(dataRoot, 'filter-list-updates.json'), [])
  const text = [base, ...(Array.isArray(updates) ? updates : []).filter(item => typeof item === 'string')].join('\n')
  filterEngine = FiltersEngine.parse(text, { loadCosmeticFilters: false, loadExtendedSelectors: false })
  try { await writeFile(engineFile, filterEngine.serialize()) } catch { /* The built-in rules still work in memory. */ }
}

function isChromeUrl(raw) {
  try {
    const url = new URL(raw)
    if (url.protocol === 'file:') return inDirectory(fileURLToPath(url), rendererRoot)
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === '4173'
  } catch { return false }
}

function chromeCsp() {
  return "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:4173; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'none'"
}

function activeTab(ctx) { return ctx?.tabs.find(tab => tab.id === ctx.activeTabId) ?? null }
function tabAddress(tab) { return tab?.failedUrl ?? tab?.currentUrl ?? null }
function navState(tab) {
  return tab ? {
    currentUrl: tabAddress(tab), failedUrl: tab.failedUrl, entries: [...tab.entries], index: tab.index,
    isLoading: tab.loading, error: tab.error,
  } : { currentUrl: null, failedUrl: null, entries: [], index: null, isLoading: false, error: null }
}
function sendEvent(ctx, name, payload) {
  if (!ctx?.win || ctx.win.isDestroyed() || ctx.win.webContents.isDestroyed()) return
  ctx.win.webContents.send(`levi:event:${name}`, payload)
}
function emitTabs(ctx) {
  sendEvent(ctx, 'browser:tabs-state', {
    profileId: ctx.profileId, activeTabId: ctx.activeTabId,
    tabs: ctx.tabs.map(tab => ({
      id: tab.id, title: tab.title, faviconUri: null, currentUrl: tabAddress(tab),
      lifecycle: tab.loading ? 'creating' : 'ready', loading: tab.loading, error: tab.error,
    })),
  })
  sendEvent(ctx, 'browser:navigation-state', { profileId: ctx.profileId, state: navState(activeTab(ctx)) })
}

function updatePageBounds(ctx) {
  if (!ctx?.win || ctx.win.isDestroyed()) return
  const { width, height } = ctx.win.getContentBounds()
  for (const tab of ctx.tabs) {
    tab.view.setBounds({ x: frame, y: chromeHeight, width: Math.max(1, width - frame * 2), height: Math.max(1, height - chromeHeight - frame * 2) })
    tab.view.setVisible(tab.id === ctx.activeTabId && !ctx.overlay && !tab.error && Boolean(tab.currentUrl || tab.loading))
  }
}

function getSiteSettings(state, host) {
  state.sites[host] ??= { trackerAllow: [], trackerBlock: [], permissions: {} }
  const site = state.sites[host]
  site.trackerAllow ??= []; site.trackerBlock ??= []; site.permissions ??= {}
  return site
}

function logRequest(ctx, item) {
  const key = ctx.private ? ctx.id : ctx.profileId
  const list = requestLogs.get(key) ?? []
  list.unshift(item)
  if (list.length > maxRequestLog) list.length = maxRequestLog
  requestLogs.set(key, list)
}

function recordNavigationFailure(ctx, tab, errorCode, description, rawUrl) {
  const failedUrl = safeHttpUrl(rawUrl)
    ?? safeHttpUrl(tab.pendingNavigationUrl)
    ?? safeHttpUrl(tab.pendingTarget)
    ?? safeHttpUrl(tab.view.webContents.getURL())
  if (!failedUrl) return

  if (tab.pendingIndex !== null) {
    tab.index = tab.pendingIndex
    if (tab.index >= 0 && tab.index < tab.entries.length) tab.entries[tab.index] = failedUrl
  } else if (tab.pendingNavigationUrl || tab.pendingTarget) {
    tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
    if (tab.entries.at(-1) !== failedUrl) tab.entries.push(failedUrl)
    tab.index = tab.entries.length - 1
  }

  const url = new URL(failedUrl)
  const host = url.hostname.toLowerCase()
  const codeName = String(description ?? '').match(/ERR_[A-Z0-9_]+/)?.[0] ?? `net error ${errorCode}`
  tab.failedUrl = failedUrl
  tab.error = describeNavigationError(errorCode, description, failedUrl)
  tab.title = null
  tab.loading = false
  tab.pendingTarget = null
  tab.pendingIndex = null
  tab.pendingNavigationUrl = null

  logRequest(ctx, {
    id: `navigation-${Date.now()}`, url: `${url.origin}/`, host, sourceHost: '',
    type: 'main_frame', tracker: false, blocked: false, rule: `Navigation failed: ${codeName}`, at: Date.now(),
  })
  console.error(`[LEVI_NAV] ${host} ${errorCode} ${codeName}`)
  updatePageBounds(ctx)
  emitTabs(ctx)
}

function isDownloadNavigation(tab, rawUrl) {
  if (tab.downloadStartedNavigationId !== tab.navigationId || !tab.downloadStartedUrl) return false
  const failedUrl = safeHttpUrl(rawUrl)
  return !failedUrl || failedUrl === tab.downloadStartedUrl || sameSite(failedUrl, tab.downloadStartedUrl)
}

function restoreTabAfterDownload(ctx, tab) {
  if (tab.failedUrl && tab.pendingHistorySnapshot) {
    tab.entries = tab.pendingHistorySnapshot.entries
    tab.index = tab.pendingHistorySnapshot.index
    tab.title = tab.pendingHistorySnapshot.title
  }
  tab.failedUrl = null
  tab.error = null
  tab.loading = false
  tab.pendingTarget = null
  tab.pendingIndex = null
  tab.pendingNavigationUrl = null
  tab.pendingHistorySnapshot = null
  updatePageBounds(ctx)
  emitTabs(ctx)
}

function buildRequest(details) {
  return AdRequest.fromRawDetails({
    requestId: String(details.id), tabId: details.webContentsId ?? 0, url: details.url,
    sourceUrl: details.initiatorOrigin || details.referrer || '', type: details.resourceType || 'other',
  })
}

function requestHostException(ctx, sourceHost, targetHost, state) {
  const site = state.sites[sourceHost]
  if (!site) return null
  const matches = rules => ensureArray(rules).some(domain => targetHost === domain || targetHost.endsWith(`.${domain}`))
  if (matches(site.trackerAllow)) return 'allow'
  if (matches(site.trackerBlock)) return 'block'
  for (const [key, remaining] of allowOnce) {
    const [contextId, siteHost, trackerHost] = key.split('|')
    if (contextId === ctx.id && siteHost === sourceHost && (targetHost === trackerHost || targetHost.endsWith(`.${trackerHost}`))) {
      if (remaining === 1) allowOnce.delete(key)
      else allowOnce.set(key, remaining - 1)
      return 'allow-once'
    }
  }
  return null
}

function registerDownloadHandling(ctx) {
  ctx.session.on('will-download', (event, item, webContents) => {
    const owner = contentOwners.get(webContents.id)
    if (!owner || owner.ctx.session !== ctx.session) { event.preventDefault(); return }
    const filename = safeDownloadName(item.getFilename()) || `download-${Date.now()}`
    const downloadId = randomUUID()
    let target = resolve(appSettings.downloadDirectory, filename)
    const extension = extname(filename)
    const stem = basename(filename, extension)
    for (let suffix = 1; existsSync(target); suffix++) target = resolve(appSettings.downloadDirectory, `${stem} (${suffix})${extension}`)
    if (!inDirectory(target, appSettings.downloadDirectory)) { event.preventDefault(); return }
    item.setSavePath(target)
    const tab = owner.ctx.tabs?.find(candidate => candidate.view?.webContents.id === webContents.id)
    const downloadUrl = safeHttpUrl(item.getURL())
    if (tab && (tab.pendingNavigationUrl || (tab.failedUrl && downloadUrl && sameSite(tab.failedUrl, downloadUrl)))) {
      tab.downloadStartedNavigationId = tab.navigationId
      tab.downloadStartedUrl = downloadUrl ?? tab.pendingNavigationUrl ?? tab.failedUrl
      restoreTabAfterDownload(owner.ctx, tab)
    }
    const entry = {
      id: downloadId, profileId: owner.ctx.profileId, filename, path: target, url: item.getURL(),
      state: 'progressing', receivedBytes: 0, totalBytes: item.getTotalBytes(), startedAt: epochSeconds(),
    }
    activeDownloads.set(downloadId, { item, ctx: owner.ctx, entry })
    if (!owner.ctx.private) void persistDownload(owner.ctx.profileId, entry)
    emitDownload(owner.ctx, entry)
    item.on('updated', (_event, state) => {
      entry.state = item.isPaused() ? 'paused' : state === 'interrupted' ? 'interrupted' : 'progressing'
      entry.receivedBytes = item.getReceivedBytes(); entry.totalBytes = item.getTotalBytes()
      if (!owner.ctx.private) void persistDownload(owner.ctx.profileId, entry)
      emitDownload(owner.ctx, entry)
    })
    item.once('done', (_event, state) => {
      entry.state = state === 'completed' ? 'completed' : state
      entry.receivedBytes = item.getReceivedBytes(); entry.totalBytes = item.getTotalBytes(); entry.finishedAt = epochSeconds()
      if (!owner.ctx.private) void persistDownload(owner.ctx.profileId, entry)
      activeDownloads.delete(downloadId); emitDownload(owner.ctx, entry)
    })
  })
}

async function persistDownload(profileId, entry) {
  const list = await readJson(downloadsFile(profileId), [])
  const items = Array.isArray(list) ? list : []
  const index = items.findIndex(item => item.id === entry.id)
  if (index === -1) items.unshift(entry); else items[index] = entry
  await writeJsonAtomic(downloadsFile(profileId), items.slice(0, 300))
}

async function readBookmarks(ctx) {
  if (!ctx.private) {
    const value = await readJson(bookmarksFile(ctx.profileId), [])
    return Array.isArray(value) ? value : []
  }
  if (!Array.isArray(ctx.privateBookmarks)) {
    const value = await readJson(bookmarksFile(ctx.profileId), [])
    ctx.privateBookmarks = Array.isArray(value) ? value.map(item => ({ ...item })) : []
  }
  return ctx.privateBookmarks
}

function emitDownload(ctx, entry) { sendEvent(ctx, 'browser:download-changed', entry) }

function configureSession(ctx) {
  const ses = ctx.session
  if (sessionsConfigured.has(ses)) return
  sessionsConfigured.add(ses)

  ses.setPermissionCheckHandler((contents, permission, origin, details) => {
    const owner = contents ? contentOwners.get(contents.id) : null
    if (!owner || owner.ctx.session !== ses || !allowedPermissions.has(permission)) return false
    const host = hostKey(origin)
    if (!host || !safeHost(host)) return false
    const state = owner.ctx.private ? defaultPrivacy() : owner.ctx.privacy
    const site = state.sites[host]
    const perm = permission === 'media' ? (details?.mediaType === 'audio' ? 'microphone' : 'camera') : permission
    return site?.permissions?.[perm] === 'allow' || permissionOnce.has(`${owner.ctx.id}|${host}|${perm}`)
  })

  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const owner = contentOwners.get(contents.id)
    const requestingUrl = details?.requestingUrl || details?.requestingOrigin || contents.getURL()
    const host = hostKey(requestingUrl)
    if (!owner || owner.ctx.session !== ses || !allowedPermissions.has(permission) || !safeHost(host)) { callback(false); return }
    const mediaTypes = permission === 'media' ? (details?.mediaTypes ?? []) : []
    const names = permission === 'media'
      ? [...new Set(mediaTypes.map(type => type === 'audio' ? 'microphone' : type === 'video' ? 'camera' : '').filter(Boolean))]
      : [permission]
    if (!names.length) { callback(false); return }
    const state = owner.ctx.private ? defaultPrivacy() : owner.ctx.privacy
    const site = state.sites[host]
    if (names.every(name => site?.permissions?.[name] === 'allow' || permissionOnce.has(`${owner.ctx.id}|${host}|${name}`))) { callback(true); return }
    if (names.some(name => site?.permissions?.[name] === 'deny')) { callback(false); return }
    if (owner.ctx.private) {
      void askPermission(owner.ctx, host, names).then(result => {
        if (result === 'always') for (const name of names) getSiteSettings(owner.ctx.privacy, host).permissions[name] = 'allow'
        if (result === 'once') for (const name of names) permissionOnce.add(`${owner.ctx.id}|${host}|${name}`)
        callback(result === 'always' || result === 'once')
      }).catch(() => callback(false))
      return
    }
    void askPermission(owner.ctx, host, names).then(async result => {
      if (result === 'always') {
        const target = getSiteSettings(owner.ctx.privacy, host)
        for (const name of names) target.permissions[name] = 'allow'
        await savePrivacy(owner.ctx.profileId, owner.ctx.privacy)
      } else if (result === 'block') {
        const target = getSiteSettings(owner.ctx.privacy, host)
        for (const name of names) target.permissions[name] = 'deny'
        await savePrivacy(owner.ctx.profileId, owner.ctx.privacy)
      } else if (result === 'once') {
        for (const name of names) permissionOnce.add(`${owner.ctx.id}|${host}|${name}`)
      }
      sendEvent(owner.ctx, 'browser:privacy-changed', { profileId: owner.ctx.profileId })
      callback(result === 'always' || result === 'once')
    }).catch(() => callback(false))
  })

  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    try {
      const owner = contentOwners.get(details.webContentsId ?? -1)
      if (!owner || owner.ctx.session !== ses || !filterEngine) { callback({}); return }
      const request = buildRequest(details)
      const source = details.initiatorOrigin || details.referrer || owner.tab.currentUrl || ''
      const sourceHost = hostKey(source), targetHost = hostKey(details.url)
      const result = filterEngine.match(request, true)
      const explicit = sourceHost ? requestHostException(owner.ctx, sourceHost, targetHost, owner.ctx.privacy) : null
      const globalBlock = owner.ctx.privacy.settings.blockTrackers !== false
      const explicitlyBlocked = explicit === 'block'
      const shouldBlock = explicitlyBlocked || (globalBlock && result.match && explicit !== 'allow' && explicit !== 'allow-once')
      const tracked = request.isThirdParty && (result.match || explicitlyBlocked)
      if (request.isThirdParty || result.match) logRequest(owner.ctx, {
        id: String(details.id), url: details.url, host: targetHost, sourceHost,
        type: details.resourceType || 'other', tracker: Boolean(tracked), blocked: Boolean(shouldBlock),
        rule: explicit === 'block' ? 'LEVI site rule' : result.filter?.toString?.() || '', at: Date.now(),
      })
      callback(shouldBlock ? { cancel: true } : {})
    } catch { callback({}) }
  })

  ses.webRequest.onErrorOccurred({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, details => {
    const owner = contentOwners.get(details.webContentsId ?? -1)
    const url = safeHttpUrl(details.url)
    if (!owner || owner.ctx.session !== ses || !url || /ERR_ABORTED/.test(details.error ?? '')) return
    const parsed = new URL(url)
    logRequest(owner.ctx, {
      id: String(details.id), url: `${parsed.origin}/`, host: parsed.hostname.toLowerCase(),
      sourceHost: hostKey(details.initiatorOrigin || details.referrer || ''),
      type: details.resourceType || 'other', tracker: false, blocked: false,
      rule: `Network request failed: ${String(details.error || 'unknown error').slice(0, 100)}`, at: Date.now(),
    })
  })

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const owner = contentOwners.get(details.webContentsId ?? -1)
      const origin = details.initiatorOrigin || details.referrer || ''
      const thirdParty = origin && !sameSite(origin, details.url)
      const siteHost = hostKey(origin)
      const blocked = owner && owner.ctx.privacy.settings.blockThirdPartyCookies !== false
        && thirdParty && owner.ctx.privacy.sites[siteHost]?.thirdPartyCookies !== false
      if (!blocked || details.resourceType === 'mainFrame') { callback({ requestHeaders: details.requestHeaders }); return }
      const headers = { ...details.requestHeaders }
      for (const key of Object.keys(headers)) if (key.toLowerCase() === 'cookie') delete headers[key]
      callback({ requestHeaders: headers })
    } catch { callback({ requestHeaders: details.requestHeaders }) }
  })

  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*', 'file://*/*'] }, (details, callback) => {
    try {
      if (isChromeUrl(details.url)) {
        const headers = { ...(details.responseHeaders ?? {}) }
        for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-security-policy') delete headers[key]
        headers['Content-Security-Policy'] = [chromeCsp()]
        callback({ responseHeaders: headers }); return
      }
      const owner = contentOwners.get(details.webContentsId ?? -1)
      const origin = details.initiatorOrigin || details.referrer || ''
      const thirdParty = origin && !sameSite(origin, details.url)
      const siteHost = hostKey(origin)
      const blocked = owner && owner.ctx.privacy.settings.blockThirdPartyCookies !== false
        && thirdParty && owner.ctx.privacy.sites[siteHost]?.thirdPartyCookies !== false
      if (!blocked || details.resourceType === 'mainFrame' || !details.responseHeaders) { callback({ responseHeaders: details.responseHeaders }); return }
      const headers = { ...details.responseHeaders }
      for (const key of Object.keys(headers)) if (key.toLowerCase() === 'set-cookie' || key.toLowerCase() === 'set-cookie2') delete headers[key]
      callback({ responseHeaders: headers })
    } catch { callback({ responseHeaders: details.responseHeaders }) }
  })

  registerDownloadHandling(ctx)
}

function openPermissionPrompt(ctx, host, names) {
  if (ctx.win.isDestroyed()) return Promise.resolve('block')
  const label = names.map(name => name === 'clipboard-read' ? 'clipboard contents' : name).join(' and ')
  return dialog.showMessageBox(ctx.win, {
    type: 'question', title: 'Website permission', message: `${host} wants to use ${label}.`,
    detail: 'LEVI denies website permissions unless you choose to allow them.',
    buttons: ['Allow once', 'Always allow', 'Block'], defaultId: 2, cancelId: 2, noLink: true,
  }).then(({ response }) => response === 0 ? 'once' : response === 1 ? 'always' : 'block')
}
async function askPermission(ctx, host, names) { return openPermissionPrompt(ctx, host, names) }

function contextSession(ctx) {
  if (ctx.private) return session.fromPartition(ctx.partition)
  if (!ctx.profileId) return session.fromPartition('persist:levi-launcher')
  return session.fromPartition(`persist:levi-space-${ctx.profileId}`)
}

function appPageUrl(page, query = {}) {
  if (!app.isPackaged) {
    const params = new URLSearchParams(query)
    return `http://127.0.0.1:4173/${page}${params.size ? `?${params}` : ''}`
  }
  const url = pathToFileURL(join(rendererRoot, page))
  url.search = new URLSearchParams(query).toString()
  return url.href
}

function createWindow(profileId = null, privateMode = false, privacyState = null) {
  const profile = profileId ? profileById(profileId) : null
  const id = randomUUID()
  const win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 780, minHeight: 560,
    show: false, frame: false, thickFrame: true, resizable: true,
    backgroundColor: '#101318', autoHideMenuBar: true,
    title: profile ? `${profile.name} · LEVI Browser` : 'LEVI Browser',
    webPreferences: {
      preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    },
  })
  const ctx = {
    id, win, profileId, private: privateMode,
    partition: privateMode ? `levi-private-${id}` : `persist:levi-space-${profileId ?? 'launcher'}`,
    session: null, privacy: defaultPrivacy(), tabs: [], activeTabId: null, overlay: false,
    permissionPrompt: null, closed: false,
  }
  ctx.session = contextSession(ctx)
  if (profileId && !privateMode) {
    ctx.privacy = privacyState ?? defaultPrivacy()
    regularWindows.set(profileId, ctx)
  }
  ctx.requestKey = privateMode ? ctx.id : profileId
  contexts.add(ctx)
  chromeContexts.set(win.webContents.id, ctx)
  configureSession(ctx)

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => { if (!isChromeUrl(url)) event.preventDefault() })
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  win.on('resize', () => updatePageBounds(ctx))
  win.on('maximize', () => { updatePageBounds(ctx); win.webContents.send('levi:window:resized', true) })
  win.on('unmaximize', () => { updatePageBounds(ctx); win.webContents.send('levi:window:resized', false) })
  win.on('close', () => {
    if (ctx.profileId && !ctx.private) void saveLastSession(ctx)
  })
  win.on('closed', () => {
    const disposal = disposeContext(ctx)
    pendingDisposals.add(disposal)
    void disposal.then(() => pendingDisposals.delete(disposal), () => pendingDisposals.delete(disposal))
  })

  const page = profileId ? 'browser-profile.html' : 'index.html'
  void win.loadURL(appPageUrl(page, profileId ? { profile: profileId, ...(privateMode ? { private: '1' } : {}) } : {}))
    .then(() => { updatePageBounds(ctx); win.show(); win.focus() })
    .catch(() => { if (!win.isDestroyed()) win.show() })
  if (profileId) void createTab(ctx)
  return ctx
}

async function disposeContext(ctx) {
  if (ctx.closed) return
  ctx.closed = true
  chromeContexts.delete(ctx.win.webContents.id)
  contexts.delete(ctx)
  if (ctx.profileId && !ctx.private && regularWindows.get(ctx.profileId) === ctx) regularWindows.delete(ctx.profileId)
  for (const tab of ctx.tabs) {
    contentOwners.delete(tab.view.webContents.id)
    try { tab.view.webContents.destroy() } catch { /* Already disposed with the parent. */ }
  }
  if (ctx.private) {
    try { await ctx.session.clearStorageData(); await ctx.session.clearCache() } catch { /* Session is temporary and will be discarded. */ }
    for (const item of activeDownloads.values()) if (item.ctx.id === ctx.id) {
      item.item.cancel()
      try { await rm(item.entry.path, { force: true }) } catch { /* Remove partial private download data. */ }
    }
    try { ctx.session.destroy() } catch { /* Electron may already have destroyed the in-memory partition. */ }
    for (const key of [...permissionOnce]) if (key.startsWith(`${ctx.id}|`)) permissionOnce.delete(key)
    for (const key of [...allowOnce.keys()]) if (key.startsWith(`${ctx.id}|`)) allowOnce.delete(key)
  }
  broadcast('browser:profiles-changed', profiles)
}

function effectiveJavascript(ctx, url) {
  if (!url) return ctx.privacy.settings.javascriptEnabled !== false
  const host = hostKey(url)
  if (!host) return ctx.privacy.settings.javascriptEnabled !== false
  const site = ctx.privacy.sites[host]
  return (site?.javascriptEnabled ?? ctx.privacy.settings.javascriptEnabled) !== false
}

function installPageSecurity(ctx, tab) {
  const wc = tab.view.webContents
  contentOwners.set(wc.id, { ctx, tab })
  wc.setWindowOpenHandler(details => {
    const host = hostKey(details.referrer || tab.currentUrl || '')
    const site = ctx.privacy.sites[host]
    const blocked = (site?.popups ?? ctx.privacy.settings.blockPopups) !== false
    if (blocked) return { action: 'deny' }
    const target = safeHttpUrl(details.url)
    if (target) void createTab(ctx, target)
    else if (details.url === 'about:blank') void createTab(ctx)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, url) => {
    if (!safeHttpUrl(url)) { event.preventDefault(); return }
  })
  wc.on('will-frame-navigate', event => {
    if (!safeHttpUrl(event.url) && !(event.url === 'about:blank' && !event.isMainFrame)) event.preventDefault()
  })
  wc.on('will-redirect', (event, url) => { if (!safeHttpUrl(url)) event.preventDefault() })
  wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    const target = isMainFrame && !isInPlace ? safeHttpUrl(url) : null
    if (!target) return
    tab.pendingHistorySnapshot = { entries: [...tab.entries], index: tab.index, title: tab.title }
    tab.downloadStartedNavigationId = null
    tab.downloadStartedUrl = null
    tab.pendingNavigationUrl = target
    tab.failedUrl = null
    tab.error = null
  })
  wc.on('did-start-loading', () => { tab.loading = true; emitTabs(ctx) })
  wc.on('did-stop-loading', () => {
    tab.loading = false
    if (tab.pendingNavigationUrl && !tab.error) {
      // Chromium also ends a load without committing when a response becomes a download
      // or navigation is canceled. did-fail-load reports concrete network failures.
      const host = hostKey(tab.pendingNavigationUrl)
      console.info(`[LEVI_NAV] ${host} ERR_ABORTED (navigation stopped without a commit)`)
      tab.pendingNavigationUrl = null
      tab.pendingTarget = null
    }
    // A history traversal can produce more than one main-frame commit during redirects.
    // Keep its target index until loading stops so later commits update the same entry.
    tab.pendingIndex = null
    emitTabs(ctx)
  })
  wc.on('did-navigate', (_event, url) => updateNavigation(ctx, tab, url, false))
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame) updateNavigation(ctx, tab, url, true) })
  wc.on('page-title-updated', (_event, title) => {
    tab.title = String(title || '').slice(0, 300)
    if (tab.currentUrl && !ctx.private) void updateHistoryTitle(ctx.profileId, tab.currentUrl, tab.title)
    emitTabs(ctx)
  })
  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
    // Chromium uses ERR_ABORTED for redirects, canceled loads, and attachment downloads.
    // Concrete network failures continue through recordNavigationFailure.
    if (isMainFrame && errorCode !== -3 && !isDownloadNavigation(tab, validatedUrl)) {
      recordNavigationFailure(ctx, tab, errorCode, errorDescription, validatedUrl)
    }
  })
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return
    const key = input.key.toLowerCase()
    const shortcut = key === 'l' ? 'address'
      : key === 't' && !input.shift ? 'new-tab'
        : key === 'w' ? 'close-tab'
          : key === 'r' ? 'reload'
            : key === 'h' ? 'history'
              : key === 'j' ? 'downloads'
                : key === 'd' ? 'bookmark'
                  : key === 'o' && input.shift ? 'bookmarks'
                    : key === 'f' && input.shift ? 'tab-search'
                      : input.alt && input.key === 'ArrowLeft' ? 'back'
                        : input.alt && input.key === 'ArrowRight' ? 'forward' : null
    if (!shortcut) return
    event.preventDefault()
    sendEvent(ctx, 'browser:shortcut', shortcut)
  })
}

async function createTab(ctx, initialUrl = null) {
  const id = randomUUID()
  const tab = {
    id, title: null, currentUrl: null, entries: [], index: null, loading: false, error: null,
    failedUrl: null, pendingTarget: null, pendingIndex: null, pendingNavigationUrl: null,
    pendingHistorySnapshot: null, downloadStartedNavigationId: null, downloadStartedUrl: null,
    navigationId: 0, view: null, javascriptEnabled: effectiveJavascript(ctx, initialUrl),
  }
  tab.view = new WebContentsView({ webPreferences: {
    session: ctx.session, contextIsolation: true, nodeIntegration: false, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    javascript: tab.javascriptEnabled, spellcheck: true,
  } })
  ctx.win.contentView.addChildView(tab.view)
  ctx.tabs.push(tab); ctx.activeTabId = id
  installPageSecurity(ctx, tab)
  updatePageBounds(ctx)
  emitTabs(ctx)
  if (initialUrl) await navigateTab(ctx, tab, initialUrl)
  return id
}

function updateNavigation(ctx, tab, rawUrl, inPage) {
  const url = safeHttpUrl(rawUrl)
  if (!url) return
  if (tab.pendingIndex !== null) {
    tab.index = tab.pendingIndex
    if (tab.entries[tab.index] !== url) tab.entries[tab.index] = url
  } else if (tab.pendingTarget) {
    tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
    if (tab.entries.at(-1) !== url) tab.entries.push(url)
    tab.index = tab.entries.length - 1; tab.pendingTarget = null
  } else if (!inPage || tab.entries.at(-1) !== url) {
    if (tab.entries.at(-1) !== url) {
      tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
      tab.entries.push(url); tab.index = tab.entries.length - 1
    }
  }
  tab.currentUrl = url; tab.failedUrl = null; tab.error = null
  tab.pendingTarget = null; tab.pendingNavigationUrl = null; tab.pendingHistorySnapshot = null
  if (!ctx.private) void recordVisit(ctx.profileId, url, tab.title ?? '')
  emitTabs(ctx)
}

async function replaceTabView(ctx, tab, javascriptEnabled) {
  const old = tab.view
  contentOwners.delete(old.webContents.id)
  try { ctx.win.contentView.removeChildView(old) } catch { /* It may already be detached. */ }
  try { old.webContents.destroy() } catch { /* Already disposed. */ }
  tab.javascriptEnabled = javascriptEnabled
  tab.view = new WebContentsView({ webPreferences: {
    session: ctx.session, contextIsolation: true, nodeIntegration: false, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    javascript: javascriptEnabled, spellcheck: true,
  } })
  ctx.win.contentView.addChildView(tab.view)
  installPageSecurity(ctx, tab); updatePageBounds(ctx)
}

async function navigateTab(ctx, tab, rawUrl, pendingIndex = null) {
  if (tab.view.webContents.isDestroyed()) throw new Error('The active tab is closed.')
  const target = safeHttpUrl(rawUrl)
  if (!target) throw new Error('Only valid HTTP and HTTPS addresses can be opened.')
  const javascriptEnabled = effectiveJavascript(ctx, target)
  if (tab.javascriptEnabled !== javascriptEnabled) await replaceTabView(ctx, tab, javascriptEnabled)
  const navigationId = ++tab.navigationId
  tab.pendingHistorySnapshot = { entries: [...tab.entries], index: tab.index, title: tab.title }
  tab.downloadStartedNavigationId = null; tab.downloadStartedUrl = null
  tab.pendingTarget = pendingIndex === null ? target : null
  tab.pendingIndex = pendingIndex
  tab.pendingNavigationUrl = target
  tab.failedUrl = null; tab.loading = true; tab.error = null
  updatePageBounds(ctx); emitTabs(ctx)
  try { await tab.view.webContents.loadURL(target); return target }
  catch (error) {
    if (navigationId !== tab.navigationId) return target
    const message = String(error?.message || 'Navigation failed')
    const webContents = tab.view.webContents
    if (isDownloadNavigation(tab, target)) {
      restoreTabAfterDownload(ctx, tab)
      return target
    }
    const aborted = /ERR_ABORTED|\(-3\)/.test(message)
    if (aborted) {
      if (!webContents.isLoading() && tab.pendingNavigationUrl === target) {
        tab.pendingNavigationUrl = null
        tab.pendingTarget = null
        tab.pendingIndex = null
        tab.loading = false
        emitTabs(ctx)
      }
      return target
    }
    if (!tab.error) {
      const numericCode = Number(message.match(/\((-?\d+)\)/)?.[1] ?? -2)
      recordNavigationFailure(ctx, tab, numericCode, message, target)
    }
    return target
  }
}

function pickContext(ctx, profileId) {
  if (!validProfileId(profileId) || ctx.profileId !== profileId) throw new Error('This window cannot control that Space.')
  if (ctx.closed || ctx.win.isDestroyed()) throw new Error('The Space window is closed.')
  return ctx
}

async function saveLastSession(ctx) {
  if (ctx.private || !ctx.profileId) return
  const urls = ctx.tabs.map(tabAddress).filter(Boolean).slice(0, 100)
  if (urls.length) await writeJsonAtomic(sessionFile(ctx.profileId), urls)
}

async function recordVisit(profileId, url, title) {
  if (!safeHttpUrl(url)) return
  const history = await readJson(historyFile(profileId), [])
  const rows = Array.isArray(history) ? history : []
  const last = rows.at(-1)
  if (last?.url === url && epochSeconds() - last.visitedAt < 5) { last.title = title || last.title; last.visitedAt = epochSeconds() }
  else rows.push({ url, title, visitedAt: epochSeconds() })
  await writeJsonAtomic(historyFile(profileId), rows.slice(-5000))
}

async function updateHistoryTitle(profileId, url, title) {
  const history = await readJson(historyFile(profileId), [])
  if (!Array.isArray(history)) return
  const row = [...history].reverse().find(item => item.url === url)
  if (row && title) { row.title = title.slice(0, 300); await writeJsonAtomic(historyFile(profileId), history) }
}

function broadcast(name, payload) { for (const ctx of contexts) sendEvent(ctx, name, payload) }

async function loadProfileCatalog() { profiles = await readJson(profilesFile, profiles); return profiles }

async function openProfile(profileId, privateMode = false) {
  if (!profileById(profileId)) throw new Error('The selected Space does not exist.')
  if (!privateMode) {
    const existing = regularWindows.get(profileId)
    if (existing && !existing.win.isDestroyed()) { existing.win.show(); existing.win.focus(); return { profileId, windowLabel: profileId, dataDirectory: pathForProfile(profileId), reusedWindow: true } }
  }
  const ctx = createWindow(profileId, privateMode, privateMode ? defaultPrivacy() : await loadPrivacy(profileId))
  return { profileId, windowLabel: ctx.id, dataDirectory: pathForProfile(profileId), reusedWindow: false }
}

function ensureTrustedInvocation(event) {
  const ctx = chromeContexts.get(event.sender.id)
  if (!ctx || ctx.closed || ctx.win.isDestroyed() || event.senderFrame !== event.sender.mainFrame || !isChromeUrl(event.senderFrame.url)) {
    throw new Error('Blocked an IPC request from an untrusted frame.')
  }
  return ctx
}

function needProfile(ctx, rawId) { return pickContext(ctx, String(rawId ?? '')) }
function inputString(value, label, max = 8192) {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${label} is invalid.`)
  return value
}

async function closeTab(ctx, tabId) {
  const index = ctx.tabs.findIndex(tab => tab.id === tabId)
  if (index < 0) throw new Error('The tab is already closed.')
  const [tab] = ctx.tabs.splice(index, 1)
  contentOwners.delete(tab.view.webContents.id)
  try { ctx.win.contentView.removeChildView(tab.view) } catch { /* Removed during window close. */ }
  try { tab.view.webContents.destroy() } catch { /* Already gone. */ }
  if (!ctx.tabs.length) {
    ctx.activeTabId = null
    await createTab(ctx)
  } else if (ctx.activeTabId === tabId) {
    ctx.activeTabId = ctx.tabs[Math.min(index, ctx.tabs.length - 1)].id
    updatePageBounds(ctx); emitTabs(ctx)
  } else emitTabs(ctx)
}

async function selectTab(ctx, tabId) {
  if (!ctx.tabs.some(tab => tab.id === tabId)) throw new Error('That tab is no longer open.')
  ctx.activeTabId = tabId; updatePageBounds(ctx); emitTabs(ctx)
}

async function navigateCommand(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const tab = owner.tabs.find(item => item.id === args.tabId)
  if (!tab) throw new Error('The active tab is no longer open.')
  const target = resolveAddress(inputString(args.input, 'Address'), inputString(args.searchTemplate, 'Search engine', 2048))
  await navigateTab(owner, tab, target)
  return target
}

async function moveHistory(ctx, profileId, tabId, direction) {
  const owner = needProfile(ctx, profileId)
  const tab = owner.tabs.find(item => item.id === tabId)
  if (!tab) throw new Error('The tab is closed.')
  const targetIndex = tab.index + direction
  if (targetIndex < 0 || targetIndex >= tab.entries.length) return
  await navigateTab(owner, tab, tab.entries[targetIndex], targetIndex)
}

async function setJavascriptForContext(ctx, tab) {
  const enabled = effectiveJavascript(ctx, tab.currentUrl)
  if (enabled === tab.javascriptEnabled) return
  const current = tab.currentUrl
  await replaceTabView(ctx, tab, enabled)
  if (current) {
    await navigateTab(ctx, tab, current)
  }
}

async function saveProfiles() { await writeJsonAtomic(profilesFile, profiles); broadcast('browser:profiles-changed', profiles) }

function ensureArray(value) { return Array.isArray(value) ? value : [] }
function currentUrl(ctx) { return tabAddress(activeTab(ctx)) }
function getRequestLog(ctx) { return requestLogs.get(ctx.private ? ctx.id : ctx.profileId) ?? [] }

async function privacySnapshot(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const url = typeof args.url === 'string' ? args.url : currentUrl(owner)
  const host = hostKey(url ?? '')
  const state = owner.privacy
  const site = host ? state.sites[host] ?? null : null
  const recentRequests = getRequestLog(owner).filter(item => !host || item.sourceHost === host || item.host === host).slice(0, 100)
  const sites = Object.entries(state.sites).map(([siteHost, value]) => ({
    host: siteHost,
    trackerAllow: ensureArray(value.trackerAllow), trackerBlock: ensureArray(value.trackerBlock),
    permissions: value.permissions ?? {}, javascriptEnabled: value.javascriptEnabled,
    popups: value.popups, thirdPartyCookies: value.thirdPartyCookies,
  })).sort((a, b) => a.host.localeCompare(b.host))
  const trackers = recentRequests.filter(item => item.tracker)
  return {
    profileId: owner.profileId, private: owner.private, url, host, settings: { ...state.settings },
    site: site ? structuredClone(site) : null, requests: recentRequests, trackers, sites,
    filterUpdatedAt: appSettings.filterUpdatedAt, filterEngineReady: Boolean(filterEngine),
    downloadDirectory: appSettings.downloadDirectory,
  }
}

async function applyGlobalPrivacy(ctx, key, value) {
  const owner = needProfile(ctx, ctx.profileId)
  const booleans = new Set(['blockTrackers', 'blockThirdPartyCookies', 'blockPopups', 'javascriptEnabled'])
  if (!booleans.has(key) || typeof value !== 'boolean') throw new Error('Unknown privacy setting.')
  owner.privacy.settings[key] = value
  if (!owner.private) await savePrivacy(owner.profileId, owner.privacy)
  if (key === 'javascriptEnabled') for (const tab of owner.tabs) await setJavascriptForContext(owner, tab)
  broadcast('browser:privacy-changed', { profileId: owner.profileId })
  return privacySnapshot(owner, { profileId: owner.profileId })
}

async function setSiteRule(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const host = hostKey(inputString(args.host ?? currentUrl(owner) ?? '', 'Website', 4096))
  if (!safeHost(host)) throw new Error('A valid website is required for a site rule.')
  const site = getSiteSettings(owner.privacy, host)
  const { kind } = args
  if (kind === 'javascript' || kind === 'popups' || kind === 'thirdPartyCookies') {
    if (typeof args.value !== 'boolean') throw new Error('A boolean site rule is required.')
    if (kind === 'javascript') site.javascriptEnabled = args.value
    if (kind === 'popups') site.popups = args.value
    if (kind === 'thirdPartyCookies') site.thirdPartyCookies = args.value
    if (kind === 'javascript') for (const tab of owner.tabs.filter(item => hostKey(item.currentUrl ?? '') === host)) await setJavascriptForContext(owner, tab)
  } else if (kind === 'tracker') {
    const targetHost = hostKey(inputString(args.trackerHost, 'Tracker host', 300))
    if (!safeHost(targetHost) || !['allow', 'block', 'remove'].includes(args.decision)) throw new Error('Invalid tracker exception.')
    site.trackerAllow = ensureArray(site.trackerAllow).filter(item => item !== targetHost)
    site.trackerBlock = ensureArray(site.trackerBlock).filter(item => item !== targetHost)
    if (args.decision === 'allow') site.trackerAllow.push(targetHost)
    if (args.decision === 'block') site.trackerBlock.push(targetHost)
  } else throw new Error('Unknown site privacy rule.')
  if (!owner.private) await savePrivacy(owner.profileId, owner.privacy)
  broadcast('browser:privacy-changed', { profileId: owner.profileId })
  return privacySnapshot(owner, { profileId: owner.profileId })
}

async function updateFilterLists() {
  const fetched = []
  for (const url of filterUrls) {
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: { 'User-Agent': `LEVI/${app.getVersion()} filter updater` } })
    if (!response.ok) throw new Error(`Filter source returned HTTP ${response.status}.`)
    const text = await response.text()
    if (text.length < 1000 || text.length > 20_000_000) throw new Error('A downloaded filter list had an invalid size.')
    fetched.push(text)
  }
  const base = await readFile(join(here, 'tracker-list.txt'), 'utf8')
  const compiled = FiltersEngine.parse([base, ...fetched].join('\n'), { loadCosmeticFilters: false, loadExtendedSelectors: false })
  await writeJsonAtomic(join(dataRoot, 'filter-list-updates.json'), fetched)
  await writeFile(join(dataRoot, 'filter-engine.bin'), compiled.serialize())
  filterEngine = compiled
  appSettings.filterUpdatedAt = new Date().toISOString()
  await writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
  broadcast('browser:privacy-changed', { filterUpdatedAt: appSettings.filterUpdatedAt })
  return { filterUpdatedAt: appSettings.filterUpdatedAt, lists: filterUrls.map(url => new URL(url).pathname.split('/').at(-1)) }
}

async function clearBrowsingData(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const categories = new Set(ensureArray(args.categories))
  const supported = new Set(['cookies', 'cache', 'siteData', 'history', 'downloads'])
  for (const category of categories) if (!supported.has(category)) throw new Error('Unknown browsing-data category.')
  if (categories.has('cookies')) await owner.session.clearStorageData({ storages: ['cookies'] })
  if (categories.has('cache')) await owner.session.clearCache()
  if (categories.has('siteData')) await owner.session.clearStorageData({ storages: ['filesystem', 'indexdb', 'localstorage', 'shadercache', 'serviceworkers', 'cachestorage'] })
  if (categories.has('history') && !owner.private) {
    await writeJsonAtomic(historyFile(owner.profileId), [])
    await writeJsonAtomic(sessionFile(owner.profileId), [])
  }
  if (categories.has('downloads') && !owner.private) {
    for (const item of activeDownloads.values()) if (item.ctx.id === owner.id || (!owner.private && item.ctx.profileId === owner.profileId)) item.item.cancel()
    await writeJsonAtomic(downloadsFile(owner.profileId), [])
  }
  return { cleared: [...categories] }
}

function registerWindowIpc(channel, action) {
  ipcMain.handle(channel, async event => {
    const ctx = ensureTrustedInvocation(event)
    return action(ctx)
  })
}

function registerIpc() {
  ipcMain.handle('levi:invoke', async (event, command, rawArgs = {}) => {
    const ctx = ensureTrustedInvocation(event)
    if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) throw new Error('Invalid command arguments.')
    const args = rawArgs
    switch (command) {
      case 'list_profiles': return await loadProfileCatalog()
      case 'profile_directory': {
        const id = inputString(args.profileId, 'Space identifier', 80)
        if (ctx.profileId && ctx.profileId !== id) throw new Error('This window cannot inspect another Space directory.')
        if (!profileById(id)) throw new Error('Unknown Space.')
        return pathForProfile(id)
      }
      case 'open_profile': return await openProfile(inputString(args.profileId, 'Space identifier', 80), Boolean(args.private))
      case 'browser_open_private':
        if (!ctx.profileId) throw new Error('Open a Space before starting private browsing.')
        return await openProfile(ctx.profileId, true)
      case 'close_profile': {
        if (!validProfileId(args.profileId) || (ctx.profileId && ctx.profileId !== args.profileId)) throw new Error('This window cannot close that Space.')
        const target = regularWindows.get(args.profileId)
        if (target && !target.win.isDestroyed()) target.win.close()
        return null
      }
      case 'create_profile': {
        const name = inputString(args.name, 'Space name', 40).trim()
        const avatar = inputString(args.avatar, 'Initial', 3).trim()
        const accent = inputString(args.accent, 'Colour', 7).toUpperCase()
        if (!name || !avatar || !/^#[0-9A-F]{6}$/.test(accent)) throw new Error('Enter a name, an initial and a valid colour.')
        if (profiles.some(profile => profile.name.toLowerCase() === name.toLowerCase())) throw new Error('A Space with that name already exists.')
        const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'space'
        let id = baseId
        while (profiles.some(profile => profile.id === id)) id = `${baseId}-${randomUUID().slice(0, 6)}`
        const profile = { id, name, avatar, accent }
        profiles.push(profile); await mkdir(pathForProfile(id), { recursive: true }); await saveProfiles()
        return profile
      }
      case 'update_profile': {
        const id = inputString(args.profileId, 'Space identifier', 80)
        if (ctx.profileId && ctx.profileId !== id) throw new Error('This window cannot change another Space.')
        const profile = profileById(id)
        if (!profile) throw new Error('Unknown Space.')
        const name = inputString(args.name, 'Space name', 40).trim()
        const avatar = inputString(args.avatar, 'Initial', 3).trim()
        const accent = inputString(args.accent, 'Colour', 7).toUpperCase()
        if (!name || !avatar || !/^#[0-9A-F]{6}$/.test(accent)) throw new Error('Enter a name, an initial and a valid colour.')
        if (profiles.some(item => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) throw new Error('A Space with that name already exists.')
        Object.assign(profile, { name, avatar, accent }); await saveProfiles()
        return profile
      }
      case 'show_profile_manager': {
        if (launcherContext && !launcherContext.win.isDestroyed()) { launcherContext.win.show(); launcherContext.win.focus() }
        else createWindow()
        return null
      }
      case 'browser_tabs_state': return (needProfile(ctx, args.profileId), {
        profileId: ctx.profileId, activeTabId: ctx.activeTabId,
        tabs: ctx.tabs.map(tab => ({ id: tab.id, title: tab.title, faviconUri: null, currentUrl: tabAddress(tab), lifecycle: 'ready', loading: tab.loading, error: tab.error })),
      })
      case 'browser_state': return navState(activeTab(needProfile(ctx, args.profileId)))
      case 'browser_new_tab': return await createTab(needProfile(ctx, args.profileId))
      case 'browser_select_tab': return await selectTab(needProfile(ctx, args.profileId), inputString(args.tabId, 'Tab identifier', 80))
      case 'browser_close_tab': return await closeTab(needProfile(ctx, args.profileId), inputString(args.tabId, 'Tab identifier', 80))
      case 'browser_navigate': return await navigateCommand(ctx, args)
      case 'browser_back': return await moveHistory(ctx, args.profileId, args.tabId, -1)
      case 'browser_forward': return await moveHistory(ctx, args.profileId, args.tabId, 1)
      case 'browser_reload': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (!tab) throw new Error('The tab is closed.')
        if (tab.failedUrl) await navigateTab(owner, tab, tab.failedUrl)
        else if (tab.currentUrl) { tab.loading = true; emitTabs(owner); tab.view.webContents.reload() }
        return null
      }
      case 'browser_stop': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (!tab) throw new Error('The tab is closed.')
        tab.navigationId += 1
        tab.view.webContents.stop(); tab.loading = false; tab.pendingTarget = null; tab.pendingIndex = null; tab.pendingNavigationUrl = null
        emitTabs(owner)
        return null
      }
      case 'browser_set_overlay': {
        const owner = needProfile(ctx, args.profileId); owner.overlay = Boolean(args.open); updatePageBounds(owner); return null
      }
      case 'browser_history': {
        const owner = needProfile(ctx, args.profileId), query = String(args.query ?? '').toLowerCase()
        const rows = owner.private ? [] : await readJson(historyFile(owner.profileId), [])
        return (Array.isArray(rows) ? [...rows].reverse() : []).filter(row => !query || `${row.url} ${row.title}`.toLowerCase().includes(query)).slice(0, 500)
      }
      case 'browser_clear_history': {
        const owner = needProfile(ctx, args.profileId)
        if (!owner.private) { await writeJsonAtomic(historyFile(owner.profileId), []); await writeJsonAtomic(sessionFile(owner.profileId), []) }
        return null
      }
      case 'browser_bookmarks': {
        const owner = needProfile(ctx, args.profileId)
        return [...await readBookmarks(owner)].reverse()
      }
      case 'browser_toggle_bookmark': {
        const owner = needProfile(ctx, args.profileId), url = safeHttpUrl(inputString(args.url, 'Bookmark address'))
        if (!url) throw new Error('Only HTTP and HTTPS pages can be bookmarked.')
        const list = await readBookmarks(owner)
        const index = list.findIndex(row => row.url === url)
        if (index >= 0) { list.splice(index, 1); if (!owner.private) await writeJsonAtomic(bookmarksFile(owner.profileId), list); return false }
        list.push({ url, title: String(args.title ?? '').slice(0, 300), addedAt: epochSeconds() })
        if (!owner.private) await writeJsonAtomic(bookmarksFile(owner.profileId), list)
        return true
      }
      case 'browser_is_bookmarked': {
        const owner = needProfile(ctx, args.profileId), rows = await readBookmarks(owner)
        return rows.some(row => row.url === args.url)
      }
      case 'browser_last_session': {
        const owner = needProfile(ctx, args.profileId); return owner.private ? [] : await readJson(sessionFile(owner.profileId), [])
      }
      case 'browser_all_tabs': {
        const owner = needProfile(ctx, args.profileId)
        const visible = [...contexts].filter(item => item.profileId && (!owner.private ? !item.private : item.id === owner.id))
        return visible.flatMap(item => item.tabs.map(tab => ({
          profileId: item.profileId, profileName: profileById(item.profileId)?.name ?? item.profileId,
          accent: profileById(item.profileId)?.accent ?? '#8CC4FF', tabId: tab.id,
          title: tab.title ?? '', url: tabAddress(tab) ?? '', active: tab.id === item.activeTabId,
        })))
      }
      case 'browser_focus_tab': {
        needProfile(ctx, args.profileId)
        const targetId = inputString(args.targetProfileId, 'Space identifier', 80)
        const target = regularWindows.get(targetId), tabId = inputString(args.tabId, 'Tab identifier', 80)
        if (!target || !target.tabs.some(tab => tab.id === tabId)) throw new Error('That tab is no longer open.')
        await selectTab(target, tabId); target.win.show(); target.win.focus(); return null
      }
      case 'browser_take_launch_urls': {
        const owner = needProfile(ctx, args.profileId), queued = launchQueue.get(owner.profileId) ?? []
        launchQueue.set(owner.profileId, []); return queued
      }
      case 'privacy_snapshot': return await privacySnapshot(ctx, args)
      case 'privacy_set_setting': return await applyGlobalPrivacy(ctx, String(args.key), args.value)
      case 'privacy_set_site_rule': return await setSiteRule(ctx, args)
      case 'privacy_allow_tracker_once': {
        const owner = needProfile(ctx, args.profileId), sourceHost = hostKey(String(args.host ?? currentUrl(owner) ?? ''))
        const targetHost = hostKey(inputString(args.trackerHost, 'Tracker host', 300))
        if (!safeHost(sourceHost) || !safeHost(targetHost)) throw new Error('A valid website and tracker are required.')
        allowOnce.set(`${owner.id}|${sourceHost}|${targetHost}`, 1)
        return null
      }
      case 'privacy_revoke_permission': {
        const owner = needProfile(ctx, args.profileId), host = hostKey(inputString(args.host, 'Website', 300)), permission = String(args.permission)
        if (!safeHost(host) || !allowedPermissions.has(permission)) throw new Error('Invalid website permission.')
        const site = getSiteSettings(owner.privacy, host); site.permissions[permission] = 'deny'
        permissionOnce.delete(`${owner.id}|${host}|${permission}`)
        if (!owner.private) await savePrivacy(owner.profileId, owner.privacy)
        broadcast('browser:privacy-changed', { profileId: owner.profileId }); return null
      }
      case 'privacy_update_lists': return await updateFilterLists()
      case 'privacy_clear_data': return await clearBrowsingData(ctx, args)
      case 'privacy_cookie_list': {
        const owner = needProfile(ctx, args.profileId), url = currentUrl(owner)
        if (!url) return []
        return (await owner.session.cookies.get({ url })).map(cookie => ({
          name: cookie.name, domain: cookie.domain, path: cookie.path, secure: cookie.secure,
          httpOnly: cookie.httpOnly, sameSite: cookie.sameSite, valueLength: cookie.value.length,
          expirationDate: cookie.expirationDate ?? null,
        }))
      }
      case 'privacy_cookie_remove': {
        const owner = needProfile(ctx, args.profileId), url = currentUrl(owner), name = inputString(args.name, 'Cookie name', 256)
        if (!url) throw new Error('Open a website before managing its cookies.')
        const urlOrigin = new URL(url).origin
        await owner.session.cookies.remove(urlOrigin, name); return null
      }
      case 'downloads_list': {
        const owner = needProfile(ctx, args.profileId), rows = owner.private ? [] : await readJson(downloadsFile(owner.profileId), [])
        const merged = new Map((Array.isArray(rows) ? rows : []).map(row => [row.id, row]))
        for (const [id, item] of activeDownloads) if (item.ctx.id === owner.id || (!owner.private && item.ctx.profileId === owner.profileId && !item.ctx.private)) merged.set(id, item.entry)
        return [...merged.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 300)
      }
      case 'downloads_choose_directory': {
        const result = await dialog.showOpenDialog(ctx.win, { title: 'Choose download folder', defaultPath: appSettings.downloadDirectory, properties: ['openDirectory', 'createDirectory'] })
        if (result.canceled || !result.filePaths[0]) return appSettings.downloadDirectory
        appSettings.downloadDirectory = result.filePaths[0]; await writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
        return appSettings.downloadDirectory
      }
      case 'downloads_open': {
        const entry = ctx.private ? null : (await readJson(downloadsFile(ctx.profileId), [])).find(item => item.id === args.id)
        if (!entry || entry.state !== 'completed' || !existsSync(entry.path)) throw new Error('The completed download file is unavailable.')
        return shell.openPath(entry.path)
      }
      case 'downloads_cancel': case 'downloads_pause': case 'downloads_resume': {
        const active = activeDownloads.get(args.id)
        if (!active || (ctx.private ? active.ctx.id !== ctx.id : active.ctx.profileId !== ctx.profileId || active.ctx.private)) throw new Error('That download is no longer active.')
        if (command === 'downloads_cancel') active.item.cancel()
        else if (command === 'downloads_pause') active.item.pause()
        else active.item.resume()
        return null
      }
      default: throw new Error('Unsupported LEVI command.')
    }
  })

  registerWindowIpc('levi:window:minimize', ctx => ctx.win.minimize())
  registerWindowIpc('levi:window:toggle-maximize', ctx => ctx.win.isMaximized() ? ctx.win.unmaximize() : ctx.win.maximize())
  registerWindowIpc('levi:window:is-maximized', ctx => ctx.win.isMaximized())
  registerWindowIpc('levi:window:close', ctx => ctx.win.close())
}

function launchRequest(argv) {
  let space = null, rawUrl = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--space') space = argv[++i] ?? null
    else if (argv[i] === '--open') rawUrl = argv[++i] ?? null
  }
  if (!validProfileId(space) || !rawUrl || !profileById(space)) return null
  try { return { space, url: resolveAddress(rawUrl) } } catch { return null }
}

async function handleLaunchArgs(argv) {
  const request = launchRequest(argv)
  if (!request) return false
  const url = safeHttpUrl(request.url)
  if (!url) return false
  launchQueue.set(request.space, [...(launchQueue.get(request.space) ?? []), url])
  const result = await openProfile(request.space)
  const ctx = regularWindows.get(request.space)
  if (ctx) sendEvent(ctx, 'browser:open-request', { profileId: request.space })
  return Boolean(result)
}

let dataRootPath = process.env.LEVI_DATA_DIR
  ? resolve(process.env.LEVI_DATA_DIR)
  : join(process.platform === 'win32' ? (process.env.LOCALAPPDATA || app.getPath('appData')) : app.getPath('appData'), 'LEVI Browser Electron')
app.setName('LEVI Browser')
app.setPath('userData', dataRootPath)
app.setPath('sessionData', join(dataRootPath, 'session-data'))
dataRoot = dataRootPath
profilesFile = join(dataRoot, 'profiles.json')

const instanceLock = app.requestSingleInstanceLock()
if (!instanceLock) app.quit()
else app.on('second-instance', (_event, argv) => { void handleLaunchArgs(argv) })

let finishingQuit = false
app.on('before-quit', event => {
  if (finishingQuit) return
  event.preventDefault(); finishingQuit = true
  void Promise.all([
    ...[...contexts].filter(ctx => ctx.profileId && !ctx.private).map(saveLastSession),
    ...pendingDisposals,
  ])
    .finally(() => app.quit())
})

app.whenReady().then(async () => {
  if (!instanceLock) return
  app.setAppUserModelId('com.levi.browser')
  Menu.setApplicationMenu(null)
  await mkdir(dataRoot, { recursive: true })
  await initializeProfiles()
  await initializeSettings()
  await loadFilterEngine()
  registerIpc()
  const handled = await handleLaunchArgs(process.argv.slice(1))
  if (!handled) createWindow()
}).catch(error => {
  console.error('LEVI Browser startup initialization failed:', error?.stack ?? String(error))
  dialog.showErrorBox('LEVI Browser could not start', 'The new LEVI data directory or browser profile could not be initialized.')
  app.quit()
})

app.on('activate', () => {
  if (contexts.size === 0) createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
