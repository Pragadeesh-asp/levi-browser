import {
  app, nativeImage, powerMonitor, BrowserWindow, WebContentsView, clipboard, ipcMain, protocol, screen, session, dialog, shell, Menu, utilityProcess,
} from 'electron'
import { FiltersEngine, Request as AdRequest } from '@ghostery/adblocker'
import { freemem, totalmem } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, basename, extname, relative, resolve, isAbsolute } from 'node:path'
import { domainToUnicode, fileURLToPath, pathToFileURL } from 'node:url'
import {
  sleepDelay, canSleep, canTryHttp, chromeUserAgent, clearLeftovers, describeNavigationError, filesSaved, inDirectory, pageUrl, popupAction, readJson, resolveAddress, resolveAddressWithIntent, safeHttpUrl, sameSite, siteOf, updateJson, validProfileId, writeJsonAtomic,
} from './core.mjs'
import { aiActions } from './ai.mjs'
import { createAiPanel } from './ai-panel.mjs'
import { createCalm, looks } from './calm.mjs'
import { pageLayout, peekLayout, tabColumn } from './layout.mjs'
import { createOrganiser, tidyChoices } from './organise.mjs'
import { createAsk } from './ask.mjs'
import { createPasswords } from './passwords.mjs'
import { createUsage } from './usage.mjs'
import { installCounts } from './ai-counts.mjs'
import { createPrompts } from './prompts.mjs'
import { cleanHost, engineEntry, historyMove, outsideLink } from './tabs.mjs'
import { allPages, createViews, emptyPanel, isShown, shownTabs } from './views.mjs'
import { parse as parseHost } from 'tldts'
import { createFilterStore, pageScript } from './filters.mjs'
import { bookmarkSources, mergeBookmarks, readBookmarkFile, writeBookmarkFile } from './import.mjs'
import { createUpdates, releasePage } from './updates.mjs'
import { afterGoogle, forgetEdgeWindow, openEdgeWindow } from './edge-window.mjs'
import { createRemovals } from './removals.mjs'
import { adultLists, isAdultHost, safeSearch } from './adult.mjs'
import { extensionCompatibility } from './compatibility.mjs'
import { helloAsk, helloReady } from './hello.mjs'
import { imitatedSite, listedScam, parseScamList, scamLists } from './scam.mjs'
import { createFiles, fileScheme, localFile } from './files.mjs'
import { localSuggestionRows, remoteSuggestionRows } from './suggest.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rendererRoot = app.isPackaged ? join(app.getAppPath(), 'dist') : join(here, '..', 'dist')
const preloadPath = join(here, 'preload.cjs')
let files = null
/** The address of a web page, or of a file the person opened, as LEVI shows and remembers it. */
const shownAddress = raw => safeHttpUrl(raw) ?? files.shown(raw)
// A file without a title is announced by its private address; its tab shows the file's name instead.
const ownTitle = title => String(title || '').startsWith(`${fileScheme}:`) ? '' : String(title || '').slice(0, 300)
const isFileAddress = raw => /^file:/i.test(String(raw ?? ''))
const pagePreloadPath = join(rendererRoot, 'page-preload.cjs')
const chromeHeight = 102
const frame = 4
const findBarHeight = 52
// History entries for LEVI's own pages (start page, AI page), so Back and Forward pass through them.
const leviEntry = /^levi:(home|ai)$/
const sleepChoices = [-1, 0, 5, 15, 30, 60, 120]
const maxRequestLog = 600
const allowedPermissions = new Set(['media', 'camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read'])
// Harmless abilities every browser grants without asking: full screen, pointer lock for
// games and maps, and writing (not reading) the clipboard for "Copy" buttons.
const freePermissions = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write'])

const chromeContexts = new Map()
const contentOwners = new Map()
const contexts = new Set()
const regularWindows = new Map()
const deletingProfiles = new Set()
const sessionsConfigured = new WeakSet()
const requestLogs = new Map()
const allowOnce = new Map()
const permissionOnce = new Set()
const activeDownloads = new Map()
const pendingDisposals = new Set()
const pendingExtensionInstalls = new Map()
let filterEngine
let dataRoot
let profilesFile
let removals
let profiles = []
let appSettings = {}
let launchQueue = new Map()
let ai = null
let views = null
let ask = null
let passwords = null
let usage = null
let prompts = null
let organiser = null
let calm = null
let scamHosts = new Set()
let adultHosts = new Set()
let consentRules = null

function epochSeconds() { return Math.floor(Date.now() / 1000) }
function pathForProfile(id) { if (!validProfileId(id)) throw new Error('Invalid Space identifier.'); return join(dataRoot, 'profiles', id) }
function extensionRoot(id) { return join(pathForProfile(id), 'extensions') }
function extensionRegistryFile(id) { return join(pathForProfile(id), 'extensions.json') }
function historyFile(id) { return join(pathForProfile(id), 'history.json') }
function passwordsFile(id) { return join(pathForProfile(id), 'passwords.json') }
function bookmarksFile(id) { return join(pathForProfile(id), 'bookmarks.json') }
function sessionFile(id) { return join(pathForProfile(id), 'last-session.json') }
function privacyFile(id) { return join(pathForProfile(id), 'privacy.json') }
function aiChatsFile(id) { return join(pathForProfile(id), 'ai-chats.json') }
function tidyFile(id) { return join(pathForProfile(id), 'tidied-tabs.json') }
function panelFile(id) { return join(pathForProfile(id), 'side-panel.json') }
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

const extensionFolderId = /^[0-9a-f-]{36}$/i
const extensionIdPattern = /^[a-z0-9_-]{1,160}$/i
const extensionMaxBytes = 120 * 1024 * 1024
const extensionMaxFiles = 12_000
const extensionManifestMaxBytes = 1024 * 1024
const extensionCandidateLifetime = 10 * 60_000

function manifestStrings(value) {
  return Array.isArray(value) ? [...new Set(value.filter(item => typeof item === 'string' && item.length <= 300))].slice(0, 120) : []
}

function extensionManifestSummary(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('This folder does not contain a valid Chrome extension manifest.')
  const manifestVersion = Number(manifest.manifest_version)
  if (![2, 3].includes(manifestVersion)) throw new Error('LEVI can only try Manifest V2 or V3 extensions.')
  const name = typeof manifest.name === 'string' ? manifest.name.trim().slice(0, 200) : ''
  const version = typeof manifest.version === 'string' ? manifest.version.trim().slice(0, 80) : ''
  if (!name || !version) throw new Error('The extension manifest needs a name and version.')
  return {
    name, version, manifestVersion,
    compatibility: extensionCompatibility(manifest),
    permissions: manifestStrings(manifest.permissions),
    optionalPermissions: manifestStrings(manifest.optional_permissions),
    hostPermissions: manifestStrings(manifest.host_permissions),
    optionalHostPermissions: manifestStrings(manifest.optional_host_permissions),
    contentScriptMatches: Array.isArray(manifest.content_scripts)
      ? [...new Set(manifest.content_scripts.flatMap(script => manifestStrings(script?.matches)))].slice(0, 120) : [],
  }
}

async function inspectExtensionFolder(folder) {
  const totals = { bytes: 0, files: 0 }
  async function inspect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name), info = await lstat(child)
      if (entry.isSymbolicLink() || info.isSymbolicLink()) throw new Error('Extensions containing symbolic links are not supported.')
      if (info.isDirectory()) await inspect(child)
      else if (info.isFile()) {
        totals.files++
        totals.bytes += info.size
        if (totals.files > extensionMaxFiles || totals.bytes > extensionMaxBytes) throw new Error('This extension folder is too large for LEVI to install safely.')
      } else throw new Error('This extension folder contains an unsupported file type.')
    }
  }
  const root = await lstat(folder)
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Choose a folder containing the unpacked extension.')
  await inspect(folder)
  const manifestFile = join(folder, 'manifest.json'), manifestStat = await lstat(manifestFile).catch(() => null)
  if (!manifestStat?.isFile() || manifestStat.size > extensionManifestMaxBytes) throw new Error('Choose the extension folder that directly contains manifest.json.')
  let manifest
  try { manifest = JSON.parse(await readFile(manifestFile, 'utf8')) }
  catch { throw new Error('LEVI could not read this extension’s manifest.json.') }
  return extensionManifestSummary(manifest)
}

async function copyExtensionFolder(source, destination) {
  const totals = { bytes: 0, files: 0 }
  async function copy(from, to) {
    await mkdir(to, { recursive: false })
    for (const entry of await readdir(from, { withFileTypes: true })) {
      // Chrome reserves this directory for its own store verification metadata.
      if (from === source && entry.name === '_metadata') continue
      const src = join(from, entry.name), dest = join(to, entry.name), info = await lstat(src)
      if (entry.isSymbolicLink() || info.isSymbolicLink()) throw new Error('Extensions containing symbolic links are not supported.')
      if (info.isDirectory()) await copy(src, dest)
      else if (info.isFile()) {
        totals.files++
        totals.bytes += info.size
        if (totals.files > extensionMaxFiles || totals.bytes > extensionMaxBytes) throw new Error('This extension folder is too large for LEVI to install safely.')
        await copyFile(src, dest)
      } else throw new Error('This extension folder contains an unsupported file type.')
    }
  }
  await copy(source, destination)
}

async function readExtensionRegistry(profileId) {
  const saved = await readJson(extensionRegistryFile(profileId), [])
  if (!Array.isArray(saved)) return []
  return saved.filter(row => row && typeof row === 'object' && extensionIdPattern.test(row.id ?? '') && extensionFolderId.test(row.folder ?? '') && typeof row.name === 'string')
    .map(row => ({
      id: row.id, folder: row.folder, name: row.name.slice(0, 200), version: String(row.version ?? '').slice(0, 80),
      manifestVersion: row.manifestVersion === 2 ? 2 : 3,
      permissions: manifestStrings(row.permissions), optionalPermissions: manifestStrings(row.optionalPermissions),
      hostPermissions: manifestStrings(row.hostPermissions), optionalHostPermissions: manifestStrings(row.optionalHostPermissions),
      contentScriptMatches: manifestStrings(row.contentScriptMatches),
      enabled: row.enabled !== false, installedAt: Number(row.installedAt) || Date.now(), lastError: typeof row.lastError === 'string' ? row.lastError.slice(0, 500) : null,
    }))
}

async function saveExtensionRegistry(profileId, rows) {
  await writeJsonAtomic(extensionRegistryFile(profileId), rows)
}

function profileExtensionSession(profileId) {
  return session.fromPartition(`persist:levi-space-${profileId}`)
}

async function clearPendingExtensionFolders(profileId) {
  const root = extensionRoot(profileId)
  await mkdir(root, { recursive: true })
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^\.pending-[0-9a-f-]{36}$/i.test(entry.name)) continue
    await rm(join(root, entry.name), { recursive: true, force: true, maxRetries: 4, retryDelay: 80 })
  }
}

async function loadProfileExtensions(profileId) {
  await clearPendingExtensionFolders(profileId).catch(error => console.error(`[LEVI] extension staging cleanup failed for Space ${profileId}:`, error?.message))
  const ses = profileExtensionSession(profileId), rows = await readExtensionRegistry(profileId)
  let changed = false
  for (const row of rows) {
    if (!row.enabled) continue
    const folder = join(extensionRoot(profileId), row.folder)
    try {
      let loaded = ses.extensions.getAllExtensions().find(extension => resolve(extension.path) === resolve(folder))
      if (!loaded) loaded = await ses.extensions.loadExtension(folder)
      if (row.id !== loaded.id || row.lastError) { row.id = loaded.id; row.lastError = null; changed = true }
    } catch (error) {
      row.lastError = String(error?.message ?? error).slice(0, 500)
      changed = true
      console.error(`[LEVI] extension ${row.name} could not be loaded in Space ${profileId}:`, error?.stack ?? error)
    }
  }
  if (changed) await saveExtensionRegistry(profileId, rows).catch(error => console.error(`[LEVI] extension state could not be saved for Space ${profileId}:`, error?.message))
}

function emitExtensionsChanged(profileId) {
  for (const ctx of contexts) if (!ctx.private && ctx.profileId === profileId && !ctx.closed) sendEvent(ctx, 'browser:extensions-changed', { profileId })
}

function extensionRowsFor(owner, rows) {
  const loaded = owner.session.extensions.getAllExtensions()
  return rows.map(row => {
    const extension = loaded.find(item => item.id === row.id || resolve(item.path) === resolve(join(extensionRoot(owner.profileId), row.folder)))
    return {
      id: row.id, name: extension?.name ?? row.name, version: extension?.version ?? row.version,
      manifestVersion: row.manifestVersion, enabled: Boolean(extension), lastError: row.lastError,
      permissions: row.permissions, optionalPermissions: row.optionalPermissions,
      hostPermissions: row.hostPermissions, optionalHostPermissions: row.optionalHostPermissions, contentScriptMatches: row.contentScriptMatches,
    }
  })
}

async function chooseExtensionFolder(owner, fromChrome, chromeId) {
  if (owner.private || !owner.profileId) throw new Error('Extensions are available only in regular Spaces, not private windows.')
  const chromeRoot = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'User Data')
    : join(app.getPath('home'), ...(process.platform === 'darwin' ? ['Library', 'Application Support', 'Google', 'Chrome'] : ['.config', 'google-chrome']))
  if (chromeId && (!fromChrome || typeof chromeId !== 'string' || !/^[a-p]{32}$/.test(chromeId))) throw new Error('Invalid Chrome extension ID.')
  let suggested = join(chromeRoot, 'Default', 'Extensions')
  if (chromeId) {
    const profiles = (await readdir(chromeRoot, { withFileTypes: true }).catch(() => []))
      .filter(p => p.isDirectory() && /^(Default|Profile [0-9]+)$/.test(p.name))
    const paths = profiles.map(p => join(chromeRoot,p.name,'Extensions',chromeId))
    const installed = []
    for (const path of paths) if ((await lstat(path).catch(() => null))?.isDirectory()) installed.push(path)
    if (!installed.length) throw new Error('This extension is not installed in Chrome. Install it in Chrome first or use Add folder for an unpacked copy.')
    suggested = installed[0]
  }
  const choice = await dialog.showOpenDialog(owner.win, {
    ...(fromChrome ? { defaultPath: suggested } : {}),
    title: fromChrome ? 'Select the Chrome extension ID or version folder' : 'Choose an unpacked extension folder', buttonLabel: 'Review extension', properties: ['openDirectory'] })
  if (choice.canceled || !choice.filePaths[0]) return null
  let source = await realpath(choice.filePaths[0])
  if (chromeId && basename(source) !== chromeId && basename(dirname(source)) !== chromeId) throw new Error('Select the matching Chrome ID or version folder.')
  if (fromChrome && /^[a-p]{32}$/.test(basename(source))) {
    const versions = (await readdir(source, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && /^\d+(?:\.\d+){0,3}_\d+$/.test(entry.name))
    versions.sort((a,b) => b.name.localeCompare(a.name, 'en', { numeric: true }))
    if (!versions.length) throw new Error('Open the extension ID folder and choose the exact version folder containing manifest.json.')
    source = join(source, versions[0].name)
  }
  if (!(await lstat(join(source, 'manifest.json')).catch(() => null))?.isFile()) {
    throw new Error('Choose one extension folder containing manifest.json.')
  }
  const sourceInfo = await lstat(source)
  if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink()) throw new Error('Choose the extension folder that directly contains manifest.json.')
  const pendingId = randomUUID(), pendingPath = join(extensionRoot(owner.profileId), `.pending-${pendingId}`)
  await mkdir(extensionRoot(owner.profileId), { recursive: true })
  try {
    await copyExtensionFolder(source, pendingPath)
    const details = await inspectExtensionFolder(pendingPath)
    const token = randomUUID()
    pendingExtensionInstalls.set(token, { contextId: owner.id, profileId: owner.profileId, pendingId, pendingPath, details, createdAt: Date.now() })
    return { token, ...details }
  } catch (error) {
    await rm(pendingPath, { recursive: true, force: true, maxRetries: 2, retryDelay: 60 }).catch(() => undefined)
    throw error
  }
}

async function discardExtensionCandidate(owner, token) {
  if (typeof token !== 'string') return null
  const candidate = pendingExtensionInstalls.get(token)
  if (!candidate || candidate.contextId !== owner.id) return null
  pendingExtensionInstalls.delete(token)
  await rm(candidate.pendingPath, { recursive: true, force: true, maxRetries: 2, retryDelay: 60 }).catch(error => console.error('[LEVI] extension review folder could not be removed:', error?.message))
  return null
}

async function installExtensionCandidate(owner, token) {
  if (owner.private || !owner.profileId) throw new Error('Extensions are available only in regular Spaces, not private windows.')
  const candidate = typeof token === 'string' ? pendingExtensionInstalls.get(token) : null
  if (!candidate || candidate.contextId !== owner.id || candidate.profileId !== owner.profileId) throw new Error('The extension review expired. Choose its folder again.')
  pendingExtensionInstalls.delete(token)
  if (Date.now() - candidate.createdAt > extensionCandidateLifetime) {
    await rm(candidate.pendingPath, { recursive: true, force: true }).catch(() => undefined)
    throw new Error('The extension review expired. Choose its folder again.')
  }
  const root = extensionRoot(owner.profileId), folderId = randomUUID(), destination = join(root, folderId)
  await rename(candidate.pendingPath, destination)
  try {
    const confirmedDetails = await inspectExtensionFolder(destination)
    if (JSON.stringify(confirmedDetails) !== JSON.stringify(candidate.details)) throw new Error('The extension changed during review. Choose its folder again.')
    const extension = await owner.session.extensions.loadExtension(destination)
    const rows = await readExtensionRegistry(owner.profileId)
    if (rows.some(row => row.id === extension.id)) throw new Error('This extension is already installed in this Space.')
    const row = { ...confirmedDetails, id: extension.id, folder: folderId, enabled: true, installedAt: Date.now(), lastError: null }
    await saveExtensionRegistry(owner.profileId, [...rows, row])
    emitExtensionsChanged(owner.profileId)
    return extensionRowsFor(owner, [...rows, row])
  } catch (error) {
    const loaded = owner.session.extensions.getAllExtensions().find(extension => resolve(extension.path) === resolve(destination))
    if (loaded) owner.session.extensions.removeExtension(loaded.id)
    await rm(destination, { recursive: true, force: true, maxRetries: 2, retryDelay: 60 }).catch(() => undefined)
    console.error(`[LEVI] extension install failed in Space ${owner.profileId}:`, error?.stack ?? error)
    throw new Error(`LEVI could not install this extension: ${String(error?.message ?? error).slice(0, 350)}`)
  }
}

async function setExtensionEnabled(owner, rawId, enabled) {
  if (owner.private || !owner.profileId) throw new Error('Extensions are available only in regular Spaces, not private windows.')
  const id = inputString(rawId, 'Extension identifier', 160)
  const rows = await readExtensionRegistry(owner.profileId), row = rows.find(item => item.id === id)
  if (!row) throw new Error('That extension is no longer installed in this Space.')
  if (enabled) {
    try {
      const folder = join(extensionRoot(owner.profileId), row.folder)
      const extension = owner.session.extensions.getAllExtensions().find(item => resolve(item.path) === resolve(folder)) ?? await owner.session.extensions.loadExtension(folder)
      row.id = extension.id; row.enabled = true; row.lastError = null
    } catch (error) {
      row.enabled = false; row.lastError = String(error?.message ?? error).slice(0, 500)
      await saveExtensionRegistry(owner.profileId, rows)
      throw new Error(`LEVI could not enable this extension: ${row.lastError}`)
    }
  } else {
    owner.session.extensions.removeExtension(id); row.enabled = false; row.lastError = null
  }
  await saveExtensionRegistry(owner.profileId, rows)
  emitExtensionsChanged(owner.profileId)
  return extensionRowsFor(owner, rows)
}

async function removeExtension(owner, rawId) {
  if (owner.private || !owner.profileId) throw new Error('Extensions are available only in regular Spaces, not private windows.')
  const id = inputString(rawId, 'Extension identifier', 160)
  const rows = await readExtensionRegistry(owner.profileId), row = rows.find(item => item.id === id)
  if (!row) throw new Error('That extension is no longer installed in this Space.')
  owner.session.extensions.removeExtension(id)
  const folder = join(extensionRoot(owner.profileId), row.folder)
  try { await rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 }) }
  catch (error) {
    if (row.enabled) await owner.session.extensions.loadExtension(folder).catch(restoreError => console.error('[LEVI] removed extension could not be restored:', restoreError?.message))
    throw error
  }
  const next = rows.filter(item => item.id !== id)
  await saveExtensionRegistry(owner.profileId, next)
  emitExtensionsChanged(owner.profileId)
  return extensionRowsFor(owner, next)
}

async function initializeSettings() {
  appSettings = await readJson(join(dataRoot, 'settings.json'), {})
  appSettings.downloadDirectory = typeof appSettings.downloadDirectory === 'string' && existsSync(appSettings.downloadDirectory)
    ? appSettings.downloadDirectory : app.getPath('downloads')
  appSettings.filterUpdatedAt ??= null
  if (!sleepChoices.includes(appSettings.sleepMinutes)) appSettings.sleepMinutes = -1
  if (typeof appSettings.floatOnSwitch !== 'boolean') appSettings.floatOnSwitch = true
  if (typeof appSettings.blockScams !== 'boolean') appSettings.blockScams = true
  if (typeof appSettings.blockAdult !== 'boolean') appSettings.blockAdult = true
  if (typeof appSettings.gestures !== 'boolean') appSettings.gestures = true
  if (typeof appSettings.autoUpdate !== 'boolean') appSettings.autoUpdate = true
  adsUpdatedAt = Date.parse(appSettings.filterUpdatedAt) || 0
  if (typeof appSettings.autoGroup !== 'boolean') appSettings.autoGroup = true
  if (typeof appSettings.verticalTabs !== 'boolean') appSettings.verticalTabs = false
  if (typeof appSettings.showUsage !== 'boolean') appSettings.showUsage = false
  if (typeof appSettings.countAI !== 'boolean') appSettings.countAI = true
  if (typeof appSettings.watchLimits !== 'boolean') appSettings.watchLimits = true
  if (typeof appSettings.promptsAuto !== 'boolean') appSettings.promptsAuto = false
  if (!tidyChoices.includes(appSettings.tidyHours)) appSettings.tidyHours = 72
  await writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
}

/* ---------- Scam sites ---------- */
const scamFile = () => join(dataRoot, 'scam-sites.json')
async function loadScamSites() {
  const saved = await readJson(scamFile(), null)
  if (Array.isArray(saved?.lists)) scamHosts = new Set(saved.lists.flatMap(list => parseScamList(list)))
  appSettings.scamUpdatedAt = scamHosts.size ? saved.updatedAt ?? null : null
}
// New fake sites appear every hour, so the lists refresh twice a day. Whole lists are
// downloaded; the addresses being visited are only ever compared on this computer.
let scamTryAt = 0
async function refreshScamSites(force = false) {
  const age = Date.now() - Date.parse(appSettings.scamUpdatedAt ?? 0)
  if (!force && (!appSettings.blockScams || age < 12 * 3_600_000 || Date.now() - scamTryAt < 3_600_000)) return
  scamTryAt = Date.now()
  const saved = ensureArray((await readJson(scamFile(), null))?.lists)
  const lists = await Promise.all(scamLists.map(async (url, index) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': `LEVI/${app.getVersion()} list updater` } })
      const text = response.ok ? await response.text() : ''
      if (text.length < 20_000_000 && parseScamList(text).length > 200) return text
    } catch { /* The copy from before stays in use. */ }
    if (force) throw new Error('A scam list could not be downloaded. The lists from before stay in use.')
    return saved[index] ?? ''
  }))
  if (!lists.some(Boolean)) return
  appSettings.scamUpdatedAt = new Date().toISOString()
  await writeJsonAtomic(scamFile(), { updatedAt: appSettings.scamUpdatedAt, lists })
  scamHosts = new Set(lists.flatMap(list => parseScamList(list)))
  broadcast('browser:privacy-changed', {})
}

/* ---------- Adult sites ---------- */
const adultFile = () => join(dataRoot, 'adult-sites.json')
let adultUpdatedAt = 0, adultTryAt = 0
async function loadAdultSites() {
  const saved = await readJson(adultFile(), null)
  if (!Array.isArray(saved?.lists)) return
  adultHosts = new Set(saved.lists.flatMap(list => parseScamList(list))); adultUpdatedAt = Date.parse(saved.updatedAt) || 0
}
async function refreshAdultSites() {
  if (!appSettings.blockAdult || Date.now() - adultUpdatedAt < 24 * 3_600_000 || Date.now() - adultTryAt < 3_600_000) return
  adultTryAt = Date.now()
  const saved = ensureArray((await readJson(adultFile(), null))?.lists)
  let fresh = true
  const lists = await Promise.all(adultLists.map(async (url, index) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': `LEVI/${app.getVersion()} list updater` } })
      const text = response.ok ? await response.text() : ''
      if (text.length < 20_000_000 && parseScamList(text).length > 5000) return text
    } catch { /* The copy from before stays in use. */ }
    fresh = false
    return saved[index] ?? ''
  }))
  if (!lists.some(Boolean)) return
  // A list that failed is tried again in an hour, also after a restart.
  adultUpdatedAt = fresh ? Date.now() : 0
  await writeJsonAtomic(adultFile(), { updatedAt: new Date(adultUpdatedAt).toISOString(), lists })
  adultHosts = new Set(lists.flatMap(list => parseScamList(list)))
  broadcast('browser:privacy-changed', {})
}

/** Why a request should be stopped as a scam or adult site, or null. Pages are also checked for imitating a known site. */
function scamReason(ctx, details) {
  let host
  try { host = new URL(details.url).hostname.toLowerCase() } catch { return null }
  if (appSettings.blockAdult && isAdultHost(host, adultHosts)) return { host, url: details.url, imitates: null, adult: true }
  if (!appSettings.blockScams) return null
  if (ctx.scamAllowed.has(host)) return null
  if (listedScam(host, scamHosts)) return { host, url: details.url, imitates: null }
  const imitates = details.resourceType === 'mainFrame' ? imitatedSite(details.url, domainToUnicode) : null
  return imitates ? { host, url: details.url, imitates } : null
}

/* ---------- Cookie banners ---------- */
async function loadConsentRules() {
  const { evalSnippets, filterCompactRules } = await import(pathToFileURL(join(rendererRoot, 'consent-rules.mjs')).href)
  consentRules = { evalSnippets, filterCompactRules, rules: JSON.parse(await readFile(join(rendererRoot, 'consent-rules.json'), 'utf8')) }
}
// Only ever declines: the rules press "Reject" or the choices for needed cookies, or hide a
// banner that offers no choice.
const consentConfig = { enabled: true, autoAction: 'optOut', enablePrehide: true, enableCosmeticRules: true, enableHeuristicDetection: true, heuristicMode: 'reject', isMainWorld: false }
async function answerConsent(event, message) {
  const owner = contentOwners.get(event.sender.id), page = event.senderFrame
  if (!owner || !page || !consentRules || !message || typeof message !== 'object') return null
  if (message.type === 'init') {
    const { privacy } = owner.ctx, host = hostKey(page.top?.url ?? page.url)
    if (privacy.settings.answerBanners === false || privacy.sites[host]?.answerBanners === false || !safeHttpUrl(page.url)) return null
    return { type: 'initResp', config: consentConfig, rules: { autoconsent: [], compact: consentRules.filterCompactRules(consentRules.rules, { url: page.url, mainFrame: page === page.top }) } }
  }
  if (message.type === 'eval') {
    // Only functions that ship with LEVI run in the page, picked by name.
    const snippet = Object.hasOwn(consentRules.evalSnippets, message.snippetId) ? consentRules.evalSnippets[message.snippetId] : null
    let result = false
    if (snippet) try { result = await page.executeJavaScript(`(${snippet})()`) } catch { /* The rule counts as failed. */ }
    return { type: 'evalResp', id: String(message.id), result }
  }
  if (message.type === 'autoconsentDone' && owner.tab.id && owner.tab.id === owner.ctx.activeTabId) {
    sendEvent(owner.ctx, 'browser:notice', message.isCosmetic ? 'Cookie banner hidden.' : 'Cookie banner answered: optional cookies declined.')
  }
  return null
}

async function loadFilterEngine() {
  try {
    filterEngine = FiltersEngine.deserialize(new Uint8Array(await readFile(join(dataRoot, 'filter-engine.bin'))))
    if (filterEngine.config.loadCosmeticFilters) return
  } catch { /* Made by another version, or not there yet. */ }
  // The small built-in list until the full ones are ready, a moment after the start.
  adsUpdatedAt = 0
  filterEngine = FiltersEngine.parse(await readFile(join(here, 'tracker-list.txt'), 'utf8'), { loadCosmeticFilters: false })
}

/* ---------- Ads ---------- */
let filterStore, adsUpdatedAt = 0, adsTryAt = 0
function compileFilters(work) {
  return new Promise((done, fail) => {
    const child = utilityProcess.fork(join(here, 'filter-worker.mjs'), [], { serviceName: 'LEVI ad lists' })
    const timer = setTimeout(() => child.kill(), 180_000)
    child.once('message', answer => { clearTimeout(timer); child.kill(); if (answer.bytes) done(answer.bytes); else fail(new Error(answer.error)) })
    child.once('exit', () => { clearTimeout(timer); fail(new Error('The ad lists could not be read.')) })
    child.postMessage(work)
  })
}
async function updateFilterLists(byHand = true) {
  filterStore ??= createFilterStore({ folder: join(dataRoot, 'filters'), fetch, agent: `LEVI/${app.getVersion()} list updater`, compile: compileFilters })
  const { bytes, complete } = await filterStore.refresh(!filterEngine?.config.loadCosmeticFilters)
  if (bytes) {
    const engine = FiltersEngine.deserialize(new Uint8Array(bytes))
    await writeFile(join(dataRoot, 'filter-engine.bin'), bytes)
    filterEngine = engine
  }
  if (!complete && byHand) throw new Error('Some lists could not be downloaded. The ones from before stay in use.')
  adsUpdatedAt = complete ? Date.now() : 0
  appSettings.filterUpdatedAt = new Date().toISOString()
  await saveSettings()
  broadcast('browser:privacy-changed', { filterUpdatedAt: appSettings.filterUpdatedAt })
  return { filterUpdatedAt: appSettings.filterUpdatedAt }
}
/** YouTube changes often, so the lists are asked for news every six hours. */
async function refreshAds() {
  if (Date.now() - adsUpdatedAt < 6 * 3_600_000 || Date.now() - adsTryAt < 1_800_000) return
  adsTryAt = Date.now()
  try { await updateFilterLists(false) } catch (error) {
    // A first start without its lists blocks little, so it asks again soon instead of in half an hour.
    if (!filterEngine?.config.loadCosmeticFilters) { adsTryAt = 0; setTimeout(() => void refreshAds().catch(() => undefined), 60_000).unref() }
    throw error
  }
}
const adsBlocked = (ctx, host) => ctx.privacy.settings.blockTrackers !== false && ctx.privacy.sites[host]?.ads !== false
/** What the lists say about hiding ads on the page that asks. */
function adRules(event, found) {
  const owner = contentOwners.get(event.sender.id), frame = event.senderFrame, url = safeHttpUrl(frame?.url)
  if (!owner || !url || !filterEngine?.config.loadCosmeticFilters || !adsBlocked(owner.ctx, hostKey(frame.top?.url ?? url))) return null
  const { hostname, domain } = parseHost(url), page = { url, hostname: hostname ?? '', domain: domain ?? '' }
  if (!found) { const { scripts, styles } = filterEngine.getCosmeticsFilters({ ...page, getRulesFromDOM: false }); return { script: pageScript(scripts), styles } }
  const names = list => (Array.isArray(list) ? list : []).filter(item => typeof item === 'string' && item.length < 2000).slice(0, 5000)
  return filterEngine.getCosmeticsFilters({ ...page, classes: names(found.classes), ids: names(found.ids), hrefs: names(found.hrefs), getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromHostname: false }).styles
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
    currentUrl: tabAddress(tab), pendingUrl: tab.loading ? tab.pendingTarget : null, failedUrl: tab.failedUrl, entries: [...tab.entries], index: tab.index,
    isLoading: tab.loading, error: tab.error, page: tab.page ?? null,
    scam: tab.failedUrl && tab.scam ? { host: tab.scam.host, imitates: tab.scam.imitates, adult: Boolean(tab.scam.adult) } : null,
  } : { currentUrl: null, failedUrl: null, entries: [], index: null, isLoading: false, error: null }
}
function sendEvent(ctx, name, payload) {
  if (!ctx?.win || ctx.win.isDestroyed() || ctx.win.webContents.isDestroyed()) return
  ctx.win.webContents.send(`levi:event:${name}`, payload)
  if (ctx.ai && (name.startsWith('ai:') || name === 'browser:profiles-changed' || name === 'browser:tabs-state') && !ctx.ai.view.webContents?.isDestroyed()) ctx.ai.view.webContents.send(`levi:event:${name}`, payload)
}
function tabRows(ctx) {
  return ctx.tabs.map(tab => ({
    id: tab.id, title: tab.title, faviconUri: tab.favicon ?? null, currentUrl: tabAddress(tab),
    lifecycle: tab.loading ? 'creating' : 'ready', loading: tab.loading, error: tab.error,
    sleeping: Boolean(tab.sleeping), video: Boolean(tab.video), page: tab.page ?? null,
    side: tab.pair ? tab.pair.left === tab ? 'left' : 'right' : null, shown: isShown(ctx, tab),
    audible: Boolean(tab.view.webContents && !tab.view.webContents.isDestroyed() && tab.view.webContents.isCurrentlyAudible()), muted: Boolean(tab.muted),
    pinned: Boolean(tab.pinned), group: tab.group ?? null, readable: Boolean(tab.readable), reader: Boolean(tab.reader),
    covered: !tab.error && calm.covered(tab),
  }))
}
function tabsState(ctx) {
  return {
    profileId: ctx.profileId, activeTabId: ctx.activeTabId, tabs: tabRows(ctx), peek: views.peekState(ctx),
    groups: [...ctx.groups.values()].map(({ id, name, colour, collapsed }) => ({ id, name, colour, collapsed })), vertical: appSettings.verticalTabs,
    look: ctx.privacy.sites[cleanHost(activeTab(ctx)?.currentUrl ?? '')]?.look ?? null,
  }
}
function emitTabs(ctx) {
  if (ctx.closed) return
  organiser.settle(ctx); keepSession(ctx)
  if (ctx.tabsPending) return
  ctx.tabsPending = setTimeout(() => {
    ctx.tabsPending = null
    if (!ctx.closed) flushTabs(ctx)
  }, 16)
}

function flushTabs(ctx) {
  sendEvent(ctx, 'browser:tabs-state', tabsState(ctx))
  sendEvent(ctx, 'browser:navigation-state', { profileId: ctx.profileId, state: navState(activeTab(ctx)) })
  const panel = views.panelState(ctx), key = JSON.stringify(panel, (name, value) => name === 'icon' ? value?.length : value)
  if (key !== ctx.sentPanel) { ctx.sentPanel = key; sendEvent(ctx, 'browser:panel', panel) }
}

// Reading mode and focus mode put LEVI's own surface where the page was.
const hasPage = tab => !tab.error && !tab.reader && !calm.covered(tab) && Boolean(tab.currentUrl || tab.loading || tab.opened)

function areaOf(ctx) {
  const { width, height } = ctx.win.getContentBounds()
  return pageLayout({
    width, height, top: chromeHeight + (ctx.bookmarkHeight ?? 42) + (ctx.findOpen ? findBarHeight : 0), edge: ctx.win.isMaximized() || ctx.win.isFullScreen() ? 0 : frame,
    tabs: ctx.profileId && appSettings.verticalTabs ? tabColumn : 0,
    panel: ctx.panel.open ? ctx.panel.width : null, ratio: activeTab(ctx)?.pair?.ratio ?? null,
  })
}

/** Puts every page where it belongs: one or two in front, the side panel's, and a link preview. */
function updatePageBounds(ctx) {
  if (!ctx?.win || ctx.win.isDestroyed() || ctx.closed) return
  const { width, height } = ctx.win.getContentBounds()
  const layout = areaOf(ctx), peek = ctx.peek ? peekLayout(layout.area) : null, front = shownTabs(ctx), side = views.panelPage(ctx)
  ctx.onScreen = []
  for (const tab of allPages(ctx)) {
    if (!tab.view.webContents) continue
    const at = front.indexOf(tab)
    const place = tab === ctx.peek ? { key: 'peek', rect: peek.page } : tab === side ? { key: 'panel', rect: layout.panel.page } : at >= 0 ? { key: `page-${at}`, rect: layout.pages[at] } : null
    const full = ctx.fullscreenTab === tab
    if (full) tab.view.setBounds({ x: 0, y: 0, width, height })
    else if (place) tab.view.setBounds(place.rect)
    else tab.view.setBounds(layout.pages[0])
    // A preview covers the pages behind it, and a page in full screen covers everything.
    const visible = Boolean(place) && !ctx.overlay && hasPage(tab) && !(ctx.peek && at >= 0) && (!ctx.fullscreenTab || full)
    tab.view.setVisible(visible)
    if (visible && tab.currentUrl) ctx.onScreen.push({ key: place.key, tab })
  }
  calm.quiet(ctx)
  if (!ctx.keeping) dropStills(ctx)
  const sent = { ...layout, peek: peek?.frame ?? null, peekPage: peek?.page ?? null }, key = JSON.stringify(sent)
  if (key !== ctx.sentLayout) { ctx.sentLayout = key; sendEvent(ctx, 'browser:layout', sent) }
  ai?.layout(ctx); passwords?.layout(ctx)
}

// Pages are native views above the toolbar's own surface, so a panel can only be seen while
// they are hidden. Still pictures take their place, so the window doesn't go blank.
const sendStills = ctx => sendEvent(ctx, 'browser:page-snapshot', Object.keys(ctx.stills).length ? ctx.stills : null)
function dropStills(ctx) {
  const before = Object.keys(ctx.stills).length
  if (!before) return
  ctx.stills = ctx.overlay ? ctx.stills : ctx.peek ? Object.fromEntries(Object.entries(ctx.stills).filter(([key]) => key.startsWith('page-'))) : {}
  if (Object.keys(ctx.stills).length !== before) sendStills(ctx)
}
async function keepStills(ctx, wanted) {
  ctx.keeping = (ctx.keeping ?? 0) + 1
  try {
    const shots = await Promise.all((ctx.onScreen ?? []).map(async ({ key, tab }) => {
      try {
        const image = await Promise.race([tab.view.webContents.capturePage(), new Promise(done => setTimeout(done, 250))])
        return image && !image.isEmpty() ? [key, `data:image/jpeg;base64,${image.toJPEG(82).toString('base64')}`] : null
      } catch { return null /* The panel opens over the plain backdrop. */ }
    }))
    if (!wanted() || ctx.closed) return
    ctx.stills = { ...ctx.stills, ...Object.fromEntries(shots.filter(Boolean)) }
    sendStills(ctx)
    if (shots.some(Boolean)) await new Promise(done => setTimeout(done, 40))
  } finally { ctx.keeping -= 1 }
}
async function setPageOverlay(ctx, open) {
  const run = ++ctx.overlayRun
  if (open && !ctx.overlay) {
    await keepStills(ctx, () => run === ctx.overlayRun)
    if (run !== ctx.overlayRun || ctx.closed) return null
  }
  ctx.overlay = open; updatePageBounds(ctx)
  return null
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
  const scam = tab.scamHit
  tab.scamHit = null
  if (!scam && !ctx.closed && tab.plainHttp && tab.plainHttp === safeHttpUrl(rawUrl) && canTryHttp(errorCode)) {
    // Typed without "https://", and the site doesn't offer it: try the older, unencrypted way.
    const plain = `http:${tab.plainHttp.slice(6)}`
    tab.plainHttp = null; tab.navigationId++ // The first try must not report its failure as well.
    const retry = tab.navigationId
    setTimeout(() => { if (tab.navigationId === retry && !tab.view.webContents.isDestroyed()) void navigateTab(ctx, tab, plain).then(() => { if (tab.currentUrl?.startsWith('http:')) sendEvent(ctx, 'browser:notice', `${hostKey(plain)} has no secure version, so it opened without encryption. Don’t enter passwords there.`) }).catch(error => console.error('[LEVI] http retry failed:', error?.message)) }, 0)
    return
  }
  const failedUrl = shownAddress(scam?.url ?? rawUrl)
    ?? shownAddress(tab.pendingNavigationUrl)
    ?? shownAddress(tab.pendingTarget)
    ?? shownAddress(tab.view.webContents.getURL())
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
  tab.scam = scam ?? null
  tab.error = scam ? (scam.adult
    ? `${scam.host} is on LEVI’s list of adult sites, so it wasn’t opened.`
    : scam.imitates
    ? `The address ${scam.host} imitates ${scam.imitates}, but it is a different site. Pages like this are often made to steal passwords or card numbers.`
    : `${scam.host} is on a public list of sites that steal passwords, card numbers or spread harmful files.`)
    : errorCode === -20 && ctx.focus?.until > Date.now() && ctx.focus.hosts.some(site => hostKey(failedUrl) === site || hostKey(failedUrl).endsWith('.' + site))
    ? 'Focus Mode paused visits to ' + host + '. Stop it in Space tools or try again when the timer ends.'
    : describeNavigationError(errorCode, description, failedUrl)
  tab.title = null
  tab.loading = false
  tab.pendingTarget = null
  tab.pendingIndex = null
  tab.pendingNavigationUrl = null

  if (!isFileAddress(failedUrl)) logRequest(ctx, {
    id: `navigation-${Date.now()}`, url: `${url.origin}/`, host, sourceHost: '',
    type: 'main_frame', tracker: false, blocked: false, rule: `Navigation failed: ${codeName}`, at: Date.now(),
  })
  console.error(`[LEVI_NAV] ${host} ${errorCode} ${codeName}`)
  tab.stepping = null
  if (!tab.view.webContents.isDestroyed()) tab.engine = enginePlace(tab)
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

/** A sent form, kept in memory so a reload can send it again; null when it can't be repeated exactly. */
function formData(parts) {
  if (!Array.isArray(parts) || parts.reduce((sum, part) => sum + (part.bytes?.length ?? 0), 0) > 5_000_000) return null
  const data = parts.map(part => part.file ? { type: 'file', filePath: part.file, offset: 0, length: -1, modificationTime: 0 } : part.bytes ? { type: 'rawData', bytes: Buffer.from(part.bytes) } : null)
  return data.includes(null) ? null : data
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
    // A download may start from a service worker or a page that is already gone; any
    // window of this Space then shows it.
    const owner = contentOwners.get(webContents?.id ?? -1)
      ?? { ctx: [...contexts].find(item => item.session === ctx.session && !item.closed) }
    if (!owner.ctx || owner.ctx.session !== ctx.session) { event.preventDefault(); return }
    const filename = safeDownloadName(item.getFilename()) || `download-${Date.now()}`
    const downloadId = randomUUID()
    let target = resolve(appSettings.downloadDirectory, filename)
    const extension = extname(filename)
    const stem = basename(filename, extension)
    // A download that has just started has no file yet, but its name is taken all the same.
    const taken = path => existsSync(path) || [...activeDownloads.values()].some(({ entry }) => entry.path.toLowerCase() === path.toLowerCase())
    for (let suffix = 1; taken(target); suffix++) target = resolve(appSettings.downloadDirectory, `${stem} (${suffix})${extension}`)
    if (!inDirectory(target, appSettings.downloadDirectory)) { event.preventDefault(); return }
    item.setSavePath(target)
    const tab = owner.ctx.tabs?.find(candidate => candidate === owner.tab)
    const downloadUrl = safeHttpUrl(item.getURL())
    if (tab) tab.lastAttachment = { url: downloadUrl, at: Date.now() }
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
    if (owner.ctx.private) (owner.ctx.privateDownloads ??= []).unshift(entry)
    // A tab or pop-up that a site opened only to start this download has nothing to show.
    if (owner.tab?.opened && !owner.tab.currentUrl) setTimeout(() => owner.tab.close?.(), 400)
    if (!owner.ctx.private) void persistDownload(owner.ctx.profileId, entry)
    emitDownload(owner.ctx, entry)
    item.on('updated', (_event, state) => {
      entry.state = item.isPaused() ? 'paused' : state === 'interrupted' ? 'interrupted' : 'progressing'
      entry.bytesPerSecond = item.getCurrentBytesPerSecond?.() ?? 0
      entry.receivedBytes = item.getReceivedBytes(); entry.totalBytes = item.getTotalBytes()
      if (!owner.ctx.private) void persistDownload(owner.ctx.profileId, entry)
      emitDownload(owner.ctx, entry)
    })
    item.once('done', async (_event, state) => {
      entry.state = state === 'completed' ? 'completed' : state
      entry.receivedBytes = item.getReceivedBytes(); entry.totalBytes = item.getTotalBytes(); entry.finishedAt = epochSeconds()
      // Keep the final row visible while its history write is queued.
      if (!owner.ctx.private) await persistDownload(owner.ctx.profileId, entry)
      activeDownloads.delete(downloadId); emitDownload(owner.ctx, entry)
    })
  })
}

async function persistDownload(profileId, entry) {
  const saved = { ...entry }
  await updateJson(downloadsFile(profileId), [], list => {
    const items = Array.isArray(list) ? list : []
    const index = items.findIndex(item => item.id === saved.id)
    if (index === -1) items.unshift(saved); else items[index] = saved
    return items.slice(0, 300)
  }).catch(error => console.error('[LEVI] download list not saved:', error?.message))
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
  ses.setUserAgent(app.userAgentFallback)
  if (ctx.profileId && !ses.getPreloadScripts().some(script => script.filePath === pagePreloadPath)) ses.registerPreloadScript({ type: 'frame', filePath: pagePreloadPath })

  ses.setPermissionCheckHandler((contents, permission, origin, details) => {
    const owner = contents ? contentOwners.get(contents.id) : null
    if (owner && freePermissions.has(permission)) return true
    if (!owner || owner.ctx.session !== ses || !allowedPermissions.has(permission)) return false
    const host = hostKey(origin)
    if (!host || String(origin).startsWith(`${fileScheme}:`) || !safeHost(host)) return false
    const state = owner.ctx.private ? defaultPrivacy() : owner.ctx.privacy
    const site = state.sites[host]
    const perm = permission === 'media' ? (details?.mediaType === 'audio' ? 'microphone' : 'camera') : permission
    return site?.permissions?.[perm] === 'allow' || permissionOnce.has(`${owner.ctx.id}|${host}|${perm}`)
  })

  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const owner = contentOwners.get(contents.id)
    const requestingUrl = details?.requestingUrl || details?.requestingOrigin || contents.getURL()
    const host = hostKey(requestingUrl)
    if (owner && freePermissions.has(permission)) { callback(true); return }
    if (!owner || owner.ctx.session !== ses || !(allowedPermissions.has(permission) || permission === 'display-capture') || !safeHost(host) || requestingUrl.startsWith(`${fileScheme}:`)) { callback(false); return }
    // Sharing a screen always asks, in the window where the screen is chosen.
    if (permission === 'display-capture') { callback(true); return }
    if (permission === 'media') owner.tab.usesMedia = true // A call must not be put to sleep.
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
      void askPermission(owner, contents, host, names).then(result => {
        if (result === 'always') for (const name of names) getSiteSettings(owner.ctx.privacy, host).permissions[name] = 'allow'
        if (result === 'once') for (const name of names) permissionOnce.add(`${owner.ctx.id}|${host}|${name}`)
        callback(result === 'always' || result === 'once')
      }).catch(() => callback(false))
      return
    }
    void askPermission(owner, contents, host, names).then(async result => {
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

  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', `${fileScheme}://*/*`] }, (details, callback) => {
    if (details.url.startsWith(`${fileScheme}:`)) {
      // Parts of an opened file are for that file alone, even if a website learned their address.
      const tab = contentOwners.get(details.webContentsId ?? -1)?.tab
      callback({ cancel: /^https?:/i.test(details.initiatorOrigin || details.referrer || '') || !(isFileAddress(tab?.currentUrl) || isFileAddress(tab?.pendingNavigationUrl)) })
      return
    }
    try {
      const owner = contentOwners.get(details.webContentsId ?? -1)
      const focus = owner?.ctx.focus
      if (focus && focus.until > Date.now() && details.resourceType === 'mainFrame') {
        const site = hostKey(details.url)
        if (focus.hosts.some(host => site === host || site.endsWith('.' + host))) {
          sendEvent(owner.ctx, 'browser:notice', 'Focus Mode is active for ' + site)
          callback({ cancel: true })
          return
        }
      }
      if (owner && details.resourceType === 'mainFrame') {
        owner.tab.method = details.method
        owner.tab.posted = details.method === 'POST' ? { url: details.url, data: formData(details.uploadData), type: null } : null
      }
      const scam = owner && owner.ctx.session === ses ? scamReason(owner.ctx, details) : null
      if (scam) {
        logRequest(owner.ctx, { id: String(details.id), url: `https://${scam.host}/`, host: hostKey(scam.host), sourceHost: hostKey(details.initiatorOrigin || ''), type: details.resourceType || 'other', tracker: false, blocked: true, rule: scam.adult ? 'Adult site' : 'Scam site', at: Date.now() })
        if (details.resourceType === 'mainFrame') {
          owner.tab.scamHit = scam
          if (owner.tab.popup) { sendEvent(owner.ctx, 'browser:notice', scam.adult ? 'Closed a pop-up from an adult site.' : `Closed a pop-up from ${scam.host}: it looks like a scam site.`); setTimeout(() => owner.tab.close(), 0) }
        }
        callback({ cancel: true }); return
      }
      const strictUrl = owner && appSettings.blockAdult && details.method === 'GET' && ['mainFrame', 'subFrame', 'xhr'].includes(details.resourceType) ? safeSearch(details.url) : null
      if (strictUrl) { callback({ redirectURL: strictUrl }); return }
      if (!owner || owner.ctx.session !== ses || !filterEngine) { callback({}); return }
      const request = buildRequest(details)
      const source = details.initiatorOrigin || details.referrer || owner.tab.currentUrl || ''
      const sourceHost = hostKey(source), targetHost = hostKey(details.url)
      const result = filterEngine.match(request, true)
      const explicit = sourceHost ? requestHostException(owner.ctx, sourceHost, targetHost, owner.ctx.privacy) : null
      // A page the person opens is never an ad; scam and adult sites were stopped above.
      const globalBlock = details.resourceType !== 'mainFrame' && adsBlocked(owner.ctx, hostKey(safeHttpUrl(details.frame?.top?.url) ?? owner.tab.currentUrl ?? ''))
      const explicitlyBlocked = explicit === 'block'
      const shouldBlock = explicitlyBlocked || (globalBlock && result.match && explicit !== 'allow' && explicit !== 'allow-once')
      const tracked = request.isThirdParty && (result.match || explicitlyBlocked)
      if (request.isThirdParty || result.match) logRequest(owner.ctx, {
        id: String(details.id), url: details.url, host: targetHost, sourceHost,
        type: details.resourceType || 'other', tracker: Boolean(tracked), blocked: Boolean(shouldBlock),
        rule: explicit === 'block' ? 'LEVI site rule' : result.filter?.toString?.() || '', at: Date.now(),
      })
      // Some rules name a harmless stand-in, so the page doesn't trip over the missing file.
      callback(shouldBlock ? result.redirect && !explicitlyBlocked ? { redirectURL: result.redirect.dataUrl } : { cancel: true } : {})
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
      // A website never learns the private address of an opened file.
      for (const key of Object.keys(details.requestHeaders)) if (key.toLowerCase() === 'origin' && details.requestHeaders[key].startsWith(`${fileScheme}:`)) details.requestHeaders[key] = 'null'
      const owner = contentOwners.get(details.webContentsId ?? -1)
      if (details.resourceType === 'mainFrame' && owner?.tab.posted) owner.tab.posted.type = Object.entries(details.requestHeaders).find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? null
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
      if (owner && details.resourceType === 'mainFrame') owner.tab.nothing = details.statusCode === 204 || details.statusCode === 205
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

  ses.setDisplayMediaRequestHandler((request, callback) => void ask.share(ctx, request, callback))
  ses.protocol.handle(fileScheme, request => files.serve(request,
    [...contentOwners.values()].filter(owner => owner.ctx.session === ses).flatMap(owner => [owner.tab.currentUrl, owner.tab.pendingNavigationUrl]).filter(isFileAddress)))
  registerDownloadHandling(ctx)
}

/** What was decided for a site: 'granted', 'denied' or 'prompt'. */
function permissionState(ctx, host, name) {
  if (!host || !safeHost(host) || !allowedPermissions.has(name)) return 'denied'
  const rule = ctx.privacy.sites[host]?.permissions?.[name]
  return rule === 'allow' || permissionOnce.has(`${ctx.id}|${host}|${name}`) ? 'granted' : rule === 'deny' ? 'denied' : 'prompt'
}

const permissionWords = {
  notifications: ['bell', 'show you notifications', 'Its messages appear on your desktop while LEVI is open.'],
  camera: ['camera', 'use your camera', 'It can see you while its page is open.'],
  microphone: ['microphone', 'use your microphone', 'It can hear you while its page is open.'],
  geolocation: ['place', 'know where you are', 'It learns the location of this PC.'],
  'clipboard-read': ['ask', 'read your clipboard', 'It can see the text or pictures you copied last.'],
}
/** Closing the window without choosing decides nothing: the site may ask again on its next page. */
async function askPermission({ ctx, tab }, wc, host, names) {
  const key = `${host}|${names}`, states = () => names.map(name => permissionState(ctx, host, name))
  if (tab.askedLater?.has(key)) return 'later'
  const words = names.map(name => permissionWords[name] ?? ['ask', `use ${name}`, ''])
  // The same question may have been answered while this one was waiting.
  const already = () => states().every(state => state === 'granted') ? { pick: 1 } : states().includes('denied') ? { pick: 2 } : tab.askedLater?.has(key) ? {} : null
  const pick = await ask.choose(ctx, wc, {
    bar: 'Website permission', icon: words.length > 1 ? 'camera' : words[0][0], title: `${host} wants to ${words.map(word => word[1]).join(' and ')}`,
    detail: `${words.length > 1 ? 'It can see and hear you while its page is open.' : words[0][2]} You can change this later in Tools → Privacy and blocking.`,
    buttons: ['Always allow', 'Allow until I close LEVI', 'Block'],
  }, already)
  if (pick < 0) (tab.askedLater ??= new Set()).add(key)
  return ['always', 'once', 'block'][pick] ?? 'later'
}

/* ---------- When a service turns LEVI down ---------- */
const edgeWindow = (ctx, url) => openEdgeWindow(pathForProfile(ctx.profileId), url, ctx.private)
async function offerEdge(ctx, wc, name, question) {
  ctx.offered ??= new Set()
  if (process.platform !== 'win32' || ctx.offered.has(name)) return
  ctx.offered.add(name) // Once in each window is enough.
  const url = safeHttpUrl(question.url)
  if (url && await ask.choose(ctx, wc, { icon: 'play', ...question, buttons: [question.button, 'Not now'] }) === 0) await edgeWindow(ctx, url).catch(error => sendEvent(ctx, 'browser:notice', error.message))
}
function protectedVideo(event) {
  const owner = contentOwners.get(event.sender.id), url = event.sender.getURL()
  if (!owner || owner.ctx.closed || !isShown(owner.ctx, owner.tab)) return
  const host = hostKey(url)
  void offerEdge(owner.ctx, event.sender, host, { url, bar: 'Protected video', title: `${host} needs its own window`, button: 'Open its window', detail: 'Its videos and music are copy-protected, and LEVI doesn’t have the licensed part that unlocks them. LEVI can open it in a small Microsoft Edge window that belongs to this Space. You sign in there once. LEVI’s blocking doesn’t work in it.' })
}
/** Google decides this on its side; LEVI only explains it. */
function googleRefused(ctx, tab, url) {
  if (!/^https:\/\/accounts\.google\.com\/(v3\/)?signin\/rejected/.test(url) || tab.popup) return
  void offerEdge(ctx, tab.view.webContents, 'google-signin', { url: afterGoogle(url), icon: 'ask', button: 'Open the Google window', bar: 'Google sign-in', title: 'Google refused this sign-in', detail: 'Your password isn’t the problem. Google turns away browsers that aren’t on its list. LEVI can open a Google window for this Space, made with Microsoft Edge. Sign in there once and it stays signed in. Find it again under Tools. LEVI’s blocking doesn’t work in it.' })
}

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

/** Where this Space's window was last time, if that is still on a screen. */
function windowPlace(profileId, privateMode) {
  const saved = appSettings.windows?.[profileId ?? 'launcher'], size = { width: 1320, height: 880 }
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return size
  const { workArea } = screen.getDisplayMatching(saved)
  const width = Math.min(Math.max(780, saved.width), workArea.width), height = Math.min(Math.max(560, saved.height), workArea.height)
  const shift = privateMode ? 28 : 0
  return { width, height, x: Math.round(Math.max(workArea.x, Math.min(saved.x + shift, workArea.x + workArea.width - width))), y: Math.round(Math.max(workArea.y, Math.min(saved.y + shift, workArea.y + workArea.height - height))) }
}
let placeTimer = null
function keepPlace(win, profileId, now) {
  if (win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return
  appSettings.windows = { ...appSettings.windows, [profileId ?? 'launcher']: { ...win.getNormalBounds(), max: win.isMaximized() } }
  clearTimeout(placeTimer)
  placeTimer = setTimeout(() => void saveSettings().catch(error => console.error('[LEVI] window place not saved:', error?.message)), now ? 0 : 800)
}

// Use a dedicated Windows shell identity for packaged builds. Keep the original
// NSIS product GUID for upgrades and keep electron.exe out of this taskbar group.
const shellId = app.isPackaged ? 'com.levi.browser.desktop' : 'com.levi.browser.dev'
function createWindow(profileId = null, privateMode = false, privacyState = null, picker = false) {
  const profile = profileId ? profileById(profileId) : null
  const id = randomUUID()
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'build', 'icons', '256x256.png'))
  const win = new BrowserWindow({
    icon,
    ...(picker ? { width: 560, height: 560, minWidth: 420, minHeight: 360, maximizable: false, center: true } : { ...windowPlace(profileId, privateMode), minWidth: 780, minHeight: 560 }),
    show: false, frame: false, thickFrame: true, resizable: true,
    backgroundColor: '#101318', autoHideMenuBar: true,
    title: picker ? 'Open in a Space · LEVI Browser' : profile ? `${profile.name} · LEVI Browser` : 'LEVI Browser',
    webPreferences: {
      preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    },
  })
  if (process.platform === 'win32') {
    if (app.isPackaged) win.setAppDetails({
      appId: shellId, appIconPath: join(process.resourcesPath, 'levi.ico'), appIconIndex: 0,
      relaunchCommand: '"' + process.execPath + '"', relaunchDisplayName: 'LEVI Browser',
    })
    if (!icon.isEmpty()) win.setIcon(icon)
  }
  const ctx = {
    id, win, chromeId: win.webContents.id, profileId, private: privateMode,
    partition: privateMode ? `levi-private-${id}` : `persist:levi-space-${profileId ?? 'launcher'}`,
    session: null, privacy: defaultPrivacy(), tabs: [], activeTabId: null, overlay: false,
    permissionPrompt: null, closed: false, closedTabs: [], fullscreenTab: null, overlayRun: 0, findOpen: false, ai: null, scamAllowed: new Set(),
    panel: emptyPanel(), peek: null, stills: {}, onScreen: [], groups: new Map(), picker,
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
  if (profileId) win.webContents.on('before-input-event', (event, input) => { if (pageKey(ctx, input)) event.preventDefault() })
  win.on('resize', () => updatePageBounds(ctx))
  if (!picker && !privateMode) for (const name of ['resize', 'move', 'maximize', 'unmaximize', 'close']) win.on(name, () => keepPlace(win, profileId, name === 'close'))
  win.on('enter-full-screen', () => updatePageBounds(ctx))
  win.on('leave-full-screen', () => updatePageBounds(ctx))
  for (const name of ['move', 'resize', 'minimize']) win.on(name, () => { passwords.away(ctx); usage.hide(ctx) })
  win.webContents.on('focus', () => passwords.away(ctx))
  win.on('maximize', () => { updatePageBounds(ctx); win.webContents.send('levi:window:resized', true) })
  win.on('unmaximize', () => { updatePageBounds(ctx); win.webContents.send('levi:window:resized', false) })
  win.on('close', () => {
    if (ctx.profileId && !ctx.private && !deletingProfiles.has(ctx.profileId)) void saveLastSession(ctx)
  })
  win.on('closed', () => {
    if (picker) organiser.forgetPending()
    const disposal = disposeContext(ctx)
    pendingDisposals.add(disposal)
    void disposal.then(() => pendingDisposals.delete(disposal), () => pendingDisposals.delete(disposal))
  })

  const page = profileId ? 'browser-profile.html' : picker ? 'pick.html' : 'index.html'
  void win.loadURL(appPageUrl(page, profileId ? { profile: profileId, ...(privateMode ? { private: '1' } : {}) } : {}))
    .then(() => { if (!picker && appSettings.windows?.[profileId ?? 'launcher']?.max) win.maximize(); updatePageBounds(ctx); win.show(); win.focus() })
    .catch(() => { if (!win.isDestroyed()) win.show() })
  if (profileId) { ai.attach(ctx); void createTab(ctx) }
  return ctx
}

async function disposeContext(ctx) {
  if (ctx.closed) return
  ctx.closed = true
  chromeContexts.delete(ctx.chromeId)
  ai.dispose(ctx); passwords.dispose(ctx); usage.dispose(ctx)
  contexts.delete(ctx)
  if (ctx.profileId && !ctx.private && regularWindows.get(ctx.profileId) === ctx) regularWindows.delete(ctx.profileId)
  for (const tab of allPages(ctx)) {
    contentOwners.delete(tab.wcId)
    try { tab.view.webContents?.close() } catch { /* Already disposed with the parent. */ }
  }
  if (ctx.profileId && !ctx.private && !deletingProfiles.has(ctx.profileId)) await clearSitesOnClose(ctx, allPages(ctx))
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

// Keyboard, mouse and touch input count as the person asking for a pop-up (Chromium's
// "user activation"); popupAction uses it to let sign-in pop-ups through the blocker.
const gestureInputs = new Set(['mouseDown', 'mouseUp', 'keyDown', 'rawKeyDown', 'touchStart', 'touchEnd', 'gestureTap'])
function trackUserGesture(wc, record) {
  wc.on('input-event', (_event, input) => { if (gestureInputs.has(input.type)) record.lastGestureAt = Date.now() })
}
/** In split view, the side being used is the one the toolbar works on. */
function useSide(ctx, tab) {
  if (ctx.closed || !tab.pair || tab.id === ctx.activeTabId || ctx.overlay || !isShown(ctx, tab)) return
  activate(ctx, tab); updatePageBounds(ctx); emitTabs(ctx)
}

async function openOutside(wc, url) {
  const win = contentOwners.get(wc.id)?.ctx.win
  if (!win || win.isDestroyed()) return
  let detail = url
  try { detail = decodeURI(url) } catch { /* Shown as the page wrote it. */ }
  const pick = await ask.choose(contentOwners.get(wc.id).ctx, wc, { bar: 'Open another app', title: url.startsWith('tel:') ? 'Open your calling app?' : 'Open your email app?', detail: detail.slice(0, 200), buttons: ['Open', 'Cancel'] })
  if (pick === 0) await shell.openExternal(url)
}

// Right-click menu for pages, tabs and pop-ups alike.
let ecosystemFolder
async function queueLink(ctx, wc, address, vault) {
  if (ctx.private || !ecosystemFolder) return
  const url = new URL(address)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 8192) return
  const name = vault ? 'LEVI Vault' : 'Command Center'
  const accepted = await ask.choose(ctx, wc, {
    bar: name, title: 'Send this URL to ' + name + '?',
    detail: url.href + '\nThe full link will stay in your local inbox until imported. Only share links you trust.',
    buttons: ['Send link', 'Cancel'],
  })
  if (accepted !== 0) return
  const folder = join(ecosystemFolder, vault ? 'vault-inbox' : 'task-inbox')
  await mkdir(folder, { recursive: true })
  const file = join(folder, Date.now() + '-' + randomUUID())
  await writeFile(file + '.pending', url.href, { flag: 'wx' })
  await rename(file + '.pending', file + '.urltxt')
  sendEvent(ctx, 'browser:notice', 'Link queued in the ' + name + ' inbox.')
}

function showContextMenu(wc, params) {
  const owner = contentOwners.get(wc.id)
  if (!owner || owner.ctx.win.isDestroyed()) return
  const { ctx, tab } = owner
  if (params.isEditable) tab.typed = true // It may be used to paste.
  const items = []
  const group = (...rows) => { const shown = rows.filter(Boolean); if (shown.length) items.push(...(items.length ? [{ type: 'separator' }] : []), ...shown) }
  const link = pageUrl(params.linkURL), media = params.mediaType !== 'none' && params.srcURL ? params.srcURL : null
  const mediaName = { image: 'image', video: 'video', audio: 'audio' }[params.mediaType]
  const address = link || wc.getURL()
  if (!ctx.private && process.platform === 'win32' && safeHttpUrl(address)) {
    const queue = vault => queueLink(ctx, wc, address, vault).catch(() => sendEvent(ctx, 'browser:notice', 'Could not save this link.'))
    group({ label: 'Save to LEVI Vault', click: () => void queue(true) },
      { label: 'Send to Command Center', click: () => void queue(false) })
  }
  if (link) group(
    { label: 'Open link in new tab', click: () => void createTab(ctx, link, null, tab) },
    ...(tab.popup || !safeHttpUrl(link) ? [] : [
      { label: 'Open link beside this page', accelerator: 'Alt+Click', registerAccelerator: false, click: () => void views.openBeside(ctx, link, ctx.tabs.includes(tab) ? tab : activeTab(ctx)) },
      { label: 'Preview link', accelerator: 'Alt+Shift+Click', registerAccelerator: false, click: () => void views.openPeek(ctx, link) },
    ]),
    { label: 'Copy link address', click: () => clipboard.writeText(link) },
    { label: 'Save link', click: () => wc.downloadURL(link) },
  )
  if (media && mediaName) group(
    params.mediaType === 'video' && !tab.popup ? { label: 'Float video', click: () => void floatVideo(ctx, tab) } : null,
    params.mediaType === 'image' && params.hasImageContents ? { label: 'Copy image', click: () => wc.copyImageAt(params.x, params.y) } : null,
    { label: `Save ${mediaName}`, click: () => wc.downloadURL(media) },
    safeHttpUrl(media) ? { label: `Open ${mediaName} in new tab`, click: () => void createTab(ctx, media, null, tab) } : null,
  )
  const selection = params.selectionText.trim()
  const askAi = (action, extra = {}) => () => void ai.askInMini(ctx, { action, ...extra })
  if (!tab.popup && selection) group({ label: 'LEVI AI', submenu: [
    ...['explain', 'shorten', 'translateText', 'improve'].map(action => ({ label: aiActions[action].label, click: askAi(action, { selection }) })),
  ] })
  else if (!tab.popup && !link && !media && !params.isEditable && safeHttpUrl(tab.currentUrl)) group({ label: 'LEVI AI', submenu: [
    ...['summary', 'keypoints', 'simple', 'translate', 'safety'].map(action => ({ label: aiActions[action].label, click: askAi(action) })),
  ] })
  if (params.isEditable) group(
    ...params.dictionarySuggestions.slice(0, 4).map(word => ({ label: word, click: () => wc.replaceMisspelling(word) })),
  )
  if (params.isEditable) group(
    { label: 'Undo', enabled: params.editFlags.canUndo, click: () => wc.undo() },
    { label: 'Cut', enabled: params.editFlags.canCut, click: () => wc.cut() },
    { label: 'Copy', enabled: params.editFlags.canCopy, click: () => wc.copy() },
    { label: 'Paste', enabled: params.editFlags.canPaste, click: () => wc.paste() },
    { label: 'Select all', enabled: params.editFlags.canSelectAll, click: () => wc.selectAll() },
  )
  else if (params.selectionText.trim()) group({ label: 'Copy', click: () => wc.copy() })
  if (!link && !media && !params.isEditable && !tab.popup) group(
    { label: 'Back', enabled: tab.index > 0, click: () => void stepTab(ctx, tab, -1) },
    { label: 'Forward', enabled: tab.index !== null && tab.index + 1 < tab.entries.length, click: () => void stepTab(ctx, tab, 1) },
    { label: 'Reload', click: () => void reloadTab(ctx, tab) },
  )
  if (!link && !media && !params.isEditable && !tab.popup && ctx.tabs.includes(tab) && safeHttpUrl(tab.currentUrl)) group(
    { label: 'Add to side panel', click: () => void views.addSite(ctx, { url: tab.currentUrl, name: tab.title, icon: tab.favicon }).catch(error => sendEvent(ctx, 'browser:notice', error.message)) },
  )
  if (!link && !media && !params.isEditable) group({ label: 'Print…', click: () => wc.print() })
  if (!items.length) return
  const options = { window: BrowserWindow.fromWebContents(wc) ?? ctx.win }
  // Opened from the keyboard, it belongs next to the focused item instead of the mouse.
  if (params.menuSourceType === 'keyboard') {
    const area = tab.popup ? { x: 0, y: 0 } : tab.view.getBounds()
    options.x = Math.round(area.x + params.x); options.y = Math.round(area.y + params.y)
  }
  Menu.buildFromTemplate(items).popup(options)
}

function leavePageFullscreen(ctx) {
  ctx.fullscreenTab = null
  if (!ctx.win.isDestroyed()) { ctx.win.setFullScreen(false); updatePageBounds(ctx) }
}

const zoomSteps = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
function zoomPage(ctx, tab, direction) {
  const wc = tab.view.webContents
  if (!tab.currentUrl || !wc || wc.isDestroyed()) return
  const now = wc.getZoomFactor()
  const next = direction === 'reset' ? 1 : direction === 'out' ? zoomSteps.findLast(step => step < now - 0.01) : zoomSteps.find(step => step > now + 0.01)
  if (next) { wc.setZoomFactor(next); sendEvent(ctx, 'browser:notice', `Zoom ${Math.round(next * 100)}%`) }
}
function muteTab(ctx, tab) {
  tab.muted = !tab.muted
  tab.view.webContents?.setAudioMuted(tab.muted || Boolean(tab.quiet))
  emitTabs(ctx)
}
/** A shape drawn on a page with the right mouse button. */
function gesture(event, shape) {
  const owner = contentOwners.get(event.sender.id)
  if (!owner || !appSettings.gestures || owner.ctx.closed || owner.tab.popup) return
  const { ctx, tab } = owner
  const work = {
    L: () => stepTab(ctx, tab, -1), R: () => stepTab(ctx, tab, 1), U: () => reloadTab(ctx, tab),
    D: () => sendEvent(ctx, 'browser:shortcut', 'new-tab'), DL: () => runAction(ctx, 'reopen-tab'),
    DR: () => ctx.tabs.includes(tab) ? closeTab(ctx, tab.id) : null,
  }
  if (Object.hasOwn(work, shape)) void Promise.resolve().then(work[shape]).catch(error => console.error('[LEVI] gesture failed:', error?.message))
}
/** Browser keys that act on the page or window directly, from a page or from the toolbar. */
function pageKey(ctx, input, from = null) {
  if (input.type !== 'keyDown') return false
  // The side panel and a link preview have their own Back, Reload, zoom and print.
  const aside = Boolean(from) && !ctx.tabs.includes(from), tab = aside ? from : activeTab(ctx), wc = tab?.view.webContents, key = input.key.toLowerCase(), mod = input.control || input.meta
  if (!tab || !wc) return false
  const run = work => { void Promise.resolve(work).catch(error => console.error('[LEVI] shortcut failed:', error?.message)); return true }
  if (input.alt && !mod && (key === 'arrowleft' || key === 'arrowright')) return run(stepTab(ctx, tab, key === 'arrowleft' ? -1 : 1))
  if (key === 'f5') return run(reloadTab(ctx, tab))
  if (!aside && (key === 'f12' || (mod && input.shift && key === 'i')) && /^https?:/.test(wc?.getURL() ?? '')) {
    return run(wc.toggleDevTools())
  }
  if (key === 'home' && input.alt && !mod) return run(showLeviPage(ctx, activeTab(ctx)))
  if (key === 'i' && input.alt && !mod) { ai.openMini(ctx, !ctx.ai.open); return true }
  if (key === 'f3' || (key === 'g' && mod && !input.alt)) { sendEvent(ctx, 'browser:shortcut', input.shift ? 'find-previous' : 'find-next'); return true }
  if (key === 'f' && mod && !input.alt && !input.shift) { sendEvent(ctx, 'browser:shortcut', 'find'); return true }
  if (key === 'escape' && ctx.peek && !mod && !input.alt && !input.shift && !ctx.fullscreenTab && !ctx.overlay) { views.closePeek(ctx); return true }
  if (key === 's' && input.alt && !mod && !input.shift) return run(views.split(ctx, { action: activeTab(ctx).pair ? 'separate' : 'open' }))
  if (key === 'p' && input.alt && !mod && !input.shift) return run(views.panelCommand(ctx, { action: 'toggle' }))
  if (key === 'r' && input.alt && !mod && !input.shift && !aside) return run(readerToggle(ctx))
  if (key === 'escape' && !aside && tab.reader && !mod && !input.alt && !input.shift && !ctx.overlay && !ctx.findOpen) return run(readerToggle(ctx))
  if (key === 'f1' && !mod && !input.alt && !input.shift) { if (from) ctx.win.webContents.focus(); sendEvent(ctx, 'browser:shortcut', 'keys'); return true }
  if (key === 'f11') { ctx.win.setFullScreen(!ctx.win.isFullScreen()); return true }
  if (!mod || input.alt) return false
  if (/^[1-9]$/.test(key) && !input.shift) { const next = key === '9' ? ctx.tabs.at(-1) : ctx.tabs[Number(key) - 1]; return next ? run(selectTab(ctx, next.id)) : true }
  if (key === 'n') { if (from) ctx.win.webContents.focus(); sendEvent(ctx, 'browser:shortcut', input.shift ? 'private' : 'spaces'); return true }
  if (key === 'tab') {
    // Folded groups are skipped, like any tab that isn't on screen.
    const list = ctx.tabs.filter(item => isShown(ctx, item) || !ctx.groups.get(item.group)?.collapsed)
    const at = list.indexOf(activeTab(ctx)), next = list[(at + (input.shift ? -1 : 1) + list.length) % list.length]
    return run(selectTab(ctx, next.id))
  }
  if (key === 'w' && aside) { if (tab === ctx.peek) views.closePeek(ctx); else return run(views.panelCommand(ctx, { action: 'close' })); return true }
  if (key === 'r' && aside) return run(reloadTab(ctx, tab))
  if (key === 't' && input.shift) { const url = ctx.closedTabs.pop(); return url ? run(createTab(ctx, url)) : true }
  if (key === 'p' && !input.shift) { if (tab.currentUrl) wc.print(); return true }
  if (['=', '+', '-', '_', '0'].includes(key) && tab.currentUrl) {
    zoomPage(ctx, tab, key === '0' ? 'reset' : key === '-' || key === '_' ? 'out' : 'in')
    return true
  }
  return false
}

// Besides web pages, a frame may hold documents its page wrote itself, and the pages of
// Chromium's built-in PDF viewer (its fixed id).
const frameUrl = /^(about:(blank|srcdoc)|blob:|data:|chrome-extension:\/\/mhjfbmdgcfjbbpaeojofohoefgiehjai\/)/i
function guardNavigation(wc) {
  // Only a page that is itself a file may lead to files, and only in its own folder.
  const fromFile = url => url.startsWith(`${fileScheme}:`) && isFileAddress(contentOwners.get(wc.id)?.tab.currentUrl)
  wc.on('will-navigate', (event, url) => {
    if (pageUrl(url)) return
    if (fromFile(url)) {
      const owner = contentOwners.get(wc.id), next = files.sibling(url)
      if (!next && files.shown(url)) return
      event.preventDefault()
      if (next) void navigateTab(owner.ctx, owner.tab, next).catch(error => console.error('[LEVI] file did not open:', error?.message))
      return
    }
    event.preventDefault()
    if (/^(mailto|tel):/i.test(url)) void openOutside(wc, url)
  })
  wc.on('will-prevent-unload', event => {
    const win = contentOwners.get(wc.id)?.ctx.win
    if (!win || win.isDestroyed()) return
    const leave = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'Leave this page?', message: 'Leave this page?',
      detail: 'Changes you made on it may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 0, cancelId: 1, noLink: true,
    }) === 0
    if (leave) event.preventDefault()
  })
  wc.on('context-menu', (_event, params) => showContextMenu(wc, params))
  wc.on('will-frame-navigate', event => {
    if (pageUrl(event.url) || fromFile(event.url)) return
    const page = contentOwners.get(wc.id)?.tab.currentUrl
    // The PDF viewer and saved pages (MHTML) load their own file, or parts of it, in a frame.
    const ownPart = isFileAddress(page) && (/^cid:/i.test(event.url) || files.shown(event.url)?.split('#')[0] === page.split('#')[0])
    if (event.isMainFrame || !(ownPart || frameUrl.test(event.url))) event.preventDefault()
  })
  wc.on('will-redirect', (event, url) => { if (!safeHttpUrl(url) && !fromFile(url)) event.preventDefault() })
}

// record is a tab or a pop-up window record: { currentUrl, lastGestureAt }.
function installWindowOpenHandler(ctx, wc, record) {
  wc.setWindowOpenHandler(details => {
    if (details.url.startsWith(`${fileScheme}:`)) {
      const next = isFileAddress(record.currentUrl) && record.lastGestureAt && Date.now() - record.lastGestureAt < 5000 ? files.sibling(details.url) : null
      if (next) { record.lastGestureAt = 0; void createTab(ctx, next, null, record).catch(error => console.error('[LEVI] file did not open:', error?.message)) }
      return { action: 'deny' }
    }
    const host = hostKey(record.currentUrl || details.referrer?.url || wc.getURL() || '')
    const action = ctx.closed || ctx.win.isDestroyed() ? 'deny' : popupAction({
      url: details.url,
      disposition: details.disposition,
      sitePopups: ctx.privacy.sites[host]?.popups,
      blockPopups: ctx.privacy.settings.blockPopups,
      msSinceGesture: record.lastGestureAt ? Date.now() - record.lastGestureAt : Infinity,
    })
    if (action === 'deny') {
      const target = safeHttpUrl(details.url)
      if (target) logRequest(ctx, {
        id: `popup-${Date.now()}`, url: `${new URL(target).origin}/`, host: hostKey(target), sourceHost: host,
        type: 'popup', tracker: false, blocked: true, rule: 'Pop-up opened without a click', at: Date.now(),
      })
      return { action: 'deny' }
    }
    record.lastGestureAt = 0 // One pop-up per click, as Chromium consumes the activation.
    if (action === 'window') {
      return { action: 'allow', overrideBrowserWindowOptions: popupWindowOptions(ctx) }
    }
    // Opened as a LEVI tab whose page keeps window.opener, like a Chrome tab.
    return { action: 'allow', outlivesOpener: true, createWindow: options => adoptOpenedTab(ctx, options, record) }
  })
  wc.on('did-create-window', child => attachPopupWindow(ctx, child))
}

function popupWindowOptions(ctx) {
  return {
    parent: ctx.win, autoHideMenuBar: true, backgroundColor: '#ffffff', show: true,
    minWidth: 320, minHeight: 240, title: 'LEVI pop-up',
  }
}

function adoptOpenedTab(ctx, options, opener) {
  const view = new WebContentsView({ webContents: options.webContents, webPreferences: options.webPreferences })
  void createTab(ctx, null, view, opener)
  return view.webContents
}

// A real window for sign-in style pop-ups. It shares the Space's session (so the account
// cookie lands in the Space) and keeps window.opener so the page hears back from it.
// The title bar always shows the site's address, because a pop-up has no address bar.
function attachPopupWindow(ctx, child) {
  const wc = child.webContents
  const wcId = wc.id
  const record = { currentUrl: null, lastGestureAt: 0, popup: true, opened: true, close: () => { if (!child.isDestroyed()) child.close() } }
  contentOwners.set(wcId, { ctx, tab: record })
  child.setMenuBarVisibility(false)
  trackUserGesture(wc, record)
  installWindowOpenHandler(ctx, wc, record)
  guardNavigation(wc)
  const showOrigin = () => {
    if (child.isDestroyed()) return
    const url = safeHttpUrl(wc.getURL())
    const where = url ? new URL(url).host : 'LEVI pop-up'
    const lock = url?.startsWith('https:') ? '' : ' (not secure)'
    const title = String(wc.getTitle() || '').slice(0, 120)
    child.setTitle(title && title !== url ? `${where}${lock} — ${title}` : `${where}${lock}`)
  }
  wc.on('page-title-updated', event => { event.preventDefault(); showOrigin() })
  wc.on('did-navigate', (_event, url) => { record.currentUrl = safeHttpUrl(url); showOrigin() })
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame) { record.currentUrl = safeHttpUrl(url); showOrigin() } })
  wc.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.control || input.meta) && input.key.toLowerCase() === 'w') { event.preventDefault(); child.close() }
  })
  child.on('closed', () => { contentOwners.delete(wcId); passwords.windowClosed(ctx, record) })
  showOrigin()
}

function installPageSecurity(ctx, tab) {
  const wc = tab.view.webContents
  const wcId = wc.id
  tab.wcId = wcId
  tab.close = () => { if (ctx.closed) return; if (ctx.tabs.includes(tab)) void closeTab(ctx, tab.id); else views.closeSidePage(ctx, tab) }
  contentOwners.set(wcId, { ctx, tab })
  // The page closed itself with window.close(), as sign-in tabs do.
  wc.on('destroyed', () => { if (contentOwners.get(wcId)?.tab === tab) tab.close() })
  wc.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || contentOwners.get(wcId)?.tab !== tab || !tab.currentUrl) return
    tab.failedUrl = tab.currentUrl; tab.loading = false
    tab.error = 'This page stopped working. Try again to reload it.'
    updatePageBounds(ctx); emitTabs(ctx)
  })
  wc.on('enter-html-full-screen', () => { ctx.fullscreenTab = tab; ctx.win.setFullScreen(true); updatePageBounds(ctx) })
  wc.on('leave-html-full-screen', () => { if (ctx.fullscreenTab === tab) leavePageFullscreen(ctx) })
  wc.on('page-favicon-updated', (_event, icons) => void loadFavicon(ctx, tab, icons))
  wc.on('found-in-page', (_event, result) => {
    if (result.finalUpdate && tab.id === ctx.activeTabId) sendEvent(ctx, 'browser:find-result', { matches: result.matches, active: result.activeMatchOrdinal })
  })
  for (const name of ['media-started-playing', 'media-paused']) wc.on(name, () => setTimeout(() => void noticeVideo(ctx, tab, wc), 400))
  if (tab.muted) wc.setAudioMuted(true)
  wc.on('audio-state-changed', () => emitTabs(ctx))
  wc.on('zoom-changed', (_event, direction) => zoomPage(ctx, tab, direction)) // Ctrl and the mouse wheel.
  wc.on('dom-ready', () => void calm.dress(ctx, tab))
  wc.on('did-finish-load', () => {
    const address = wc.getURL()
    if (/^https?:/.test(address) && !ctx.private && activeTab(ctx) === tab && !ctx.overlay) {
      void wc.executeJavaScriptInIsolatedWorld(677, [{ code: 'document.documentElement.lang.slice(0,16)' }]).then(lang => {
        if (!wc.isDestroyed() && wc.getURL() === address && activeTab(ctx) === tab && /^[a-z]{2,3}(-|$)/i.test(lang) && !/^(en|und|zxx)(-|$)/i.test(lang)) {
          sendEvent(ctx, 'browser:language', { url: address, id: tab.id, lang })
        }
      }).catch(() => {}) // Navigating away can destroy the isolated world.
    }
    const scroll = tab.scroll
    tab.scroll = null
    if (scroll) void wc.executeJavaScript(`window.scrollTo(${Number(scroll.x) || 0}, ${Number(scroll.y) || 0})`).catch(() => undefined)
  })
  trackUserGesture(wc, tab)
  wc.on('focus', () => useSide(ctx, tab))
  wc.on('input-event', (_event, input) => { if (input.type === 'mouseDown') useSide(ctx, tab) })
  installWindowOpenHandler(ctx, wc, tab)
  guardNavigation(wc)
  wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    const target = isMainFrame && !isInPlace ? shownAddress(url) : null
    if (!target) return
    tab.pendingHistorySnapshot = { entries: [...tab.entries], index: tab.index, title: tab.title }
    tab.downloadStartedNavigationId = null
    tab.downloadStartedUrl = null
    tab.pendingNavigationUrl = target
    tab.failedUrl = null
    tab.error = null
  })
  wc.on('did-start-loading', () => { tab.loading = true; updatePageBounds(ctx); emitTabs(ctx) })
  wc.on('did-stop-loading', () => {
    // Documents such as PDFs announce no title, so the last page's name would stay on the tab.
    if (tab.currentUrl && !tab.error) tab.title = ownTitle(wc.getTitle()) || (isFileAddress(tab.currentUrl) ? null : tab.title)
    tab.loading = false
    if (tab.pendingNavigationUrl && !tab.error) {
      // Chromium also ends a load without committing when a response becomes a download
      // or navigation is canceled. did-fail-load reports concrete network failures.
      const stopped = tab.pendingNavigationUrl
      setTimeout(() => {
        if (tab.lastAttachment?.url === stopped && Date.now() - tab.lastAttachment.at < 2000) return
        console.info('[LEVI_NAV]', hostKey(stopped), 'navigation ended without a page commit')
      }, 500)
      tab.pendingNavigationUrl = null
      tab.pendingTarget = null
    }
    // A history traversal can produce more than one main-frame commit during redirects.
    // Keep its target index until loading stops so later commits update the same entry.
    tab.pendingIndex = null
    emitTabs(ctx)
    void calm.noticeArticle(ctx, tab)
  })
  wc.on('did-navigate', (_event, url) => updateNavigation(ctx, tab, url, false))
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame) updateNavigation(ctx, tab, url, true) })
  wc.on('page-title-updated', (_event, title) => {
    if (tab.page) return
    tab.title = ownTitle(title)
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
    if (pageKey(ctx, input, tab)) { event.preventDefault(); return }
    // Text may have been entered: a character, a paste or an input method ("Process").
    if (input.type === 'keyDown' && (['v', 'process'].includes(input.key.toLowerCase()) || (input.key.length === 1 && !input.control && !input.meta))) tab.typed = true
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
                    : (key === 'f' || key === 'k') && input.shift ? 'command-bar' : null
    if (!shortcut) return
    event.preventDefault()
    // The keyboard follows the cursor: without this, typing would still go to the page.
    if (!['reload', 'bookmark', 'close-tab'].includes(shortcut)) ctx.win.webContents.focus()
    sendEvent(ctx, 'browser:shortcut', shortcut)
  })
}

// Site icons are fetched inside the Space's own session and handed to the tab strip as data.
async function loadFavicon(ctx, tab, icons) {
  const page = tab.currentUrl
  const url = icons.find(icon => icon.startsWith('data:image/')) ?? icons.map(safeHttpUrl).find(Boolean)
  let data = null
  try {
    if (url?.startsWith('data:')) data = url.length < 200_000 ? url : null
    else if (url) {
      const response = await ctx.session.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8000) })
      const type = (response.headers.get('content-type') ?? '').split(';')[0].trim()
      const bytes = response.ok && type.startsWith('image/') ? Buffer.from(await response.arrayBuffer()) : null
      if (bytes?.length && bytes.length < 150_000) data = `data:${type};base64,${bytes.toString('base64')}`
    }
  } catch { /* The tab keeps its letter. */ }
  if (ctx.closed || tab.currentUrl !== page) return
  tab.favicon = data; views.noteIcon(ctx, tab); emitTabs(ctx)
  if (data && data.length<32000 && !ctx.private && ctx.profileId && !deletingProfiles.has(ctx.profileId)) {
    let changed=false
    await updateJson(bookmarksFile(ctx.profileId), [], list=>{
      if (ctx.closed || deletingProfiles.has(ctx.profileId) || !Array.isArray(list)) return
      const mark=list.find(row=>row.url===page)
      if (!mark || mark.favicon===data) return
      mark.favicon=data
      changed=true
      return list
    }).then(()=>{ if(changed)bookmarksChanged(ctx) }).catch(error=>console.warn('Bookmark icon update failed',error.message))
  }
}

/** A page record with its own native view. It shows once it is in ctx.tabs, the side panel or a preview. */
function makeTab(ctx, initialUrl = null, adoptedView = null, deferred = false) {
  const id = randomUUID()
  const tab = {
    id, title: null, currentUrl: null, entries: [], index: null, loading: false, error: null,
    failedUrl: null, pendingTarget: null, pendingIndex: null, pendingNavigationUrl: null,
    pendingHistorySnapshot: null, downloadStartedNavigationId: null, downloadStartedUrl: null,
    navigationId: 0, view: null, lastGestureAt: 0, lastActiveAt: Date.now(), method: 'GET', javascriptEnabled: effectiveJavascript(ctx, initialUrl),
  }
  // Session restores need only history until activation. navigateTab installs
  // the same isolated view and security handlers as a sleeping tab on wake.
  if (deferred) {
    tab.view = { webContents: null }
    return tab
  }
  tab.view = adoptedView ?? new WebContentsView({ webPreferences: {
    session: ctx.session, contextIsolation: true, nodeIntegration: false, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, plugins: true,
    javascript: tab.javascriptEnabled, spellcheck: true, nodeIntegrationInSubFrames: true,
  } })
  ctx.win.contentView.addChildView(tab.view); ai.raise(ctx); passwords.raise(ctx)
  // An adopted view was opened by a page and Chromium is already loading its address.
  if (adoptedView) { tab.loading = true; tab.opened = true }
  return tab
}

/** opener: the tab a link came from; the new one goes beside it and joins its group. */
async function createTab(ctx, initialUrl = null, adoptedView = null, opener = null) {
  const tab = makeTab(ctx, initialUrl, adoptedView), { id } = tab
  ctx.tabs.push(tab); organiser.joinOpener(ctx, opener, tab); activate(ctx, tab)
  installPageSecurity(ctx, tab)
  updatePageBounds(ctx)
  emitTabs(ctx)
  if (initialUrl) await navigateTab(ctx, tab, initialUrl)
  else if (!adoptedView) { ctx.win.webContents.focus(); sendEvent(ctx, 'browser:shortcut', 'address') }
  return id
}

function enginePlace(tab) {
  const { navigationHistory } = tab.view.webContents
  return { index: navigationHistory.getActiveIndex(), length: navigationHistory.length() }
}

function updateNavigation(ctx, tab, rawUrl, inPage) {
  const url = pageUrl(rawUrl) ?? files.shown(rawUrl)
  const before = tab.engine, step = tab.stepping, now = enginePlace(tab), listed = tab.entries[tab.index ?? -1]
  const move = historyMove(before, now, { ahead: tab.entries[(tab.index ?? -1) + 1] === url, same: listed === url })
  tab.engine = now; tab.stepping = null
  if (!url) {
    // The page itself went back to where LEVI's start page or AI page was.
    const direction = before && now.index > before.index ? 1 : -1, own = move === 'step' && leviEntry.exec(tab.entries[(tab.index ?? 0) + direction] ?? '')
    if (own) void showLeviPage(ctx, tab, own[1], tab.index + direction)
    return
  }
  if (!inPage || url.split('#')[0] !== (tab.currentUrl ?? '').split('#')[0]) { tab.readable = false; tab.reader = null }
  googleRefused(ctx, tab, url)
  if (!inPage) { tab.askedLater = null; tab.edited = false; tab.typed = false; tab.usesMedia = false; tab.video = false; tab.floating = null }
  const woke = tab.waking && tab.currentUrl === url // Waking a tab isn't a new visit.
  tab.page = null; tab.waking = false; tab.scam = null; tab.scamHit = null
  if (!inPage && (!tab.currentUrl || !sameSite(tab.currentUrl, url))) tab.favicon = null
  if (tab.pendingIndex !== null) {
    tab.index = tab.pendingIndex
    if (tab.entries[tab.index] !== url) tab.entries[tab.index] = url
  } else if (tab.pendingTarget) {
    tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
    if (tab.entries.at(-1) !== url) tab.entries.push(url)
    tab.index = tab.entries.length - 1; tab.pendingTarget = null
  } else if (move === 'step' && tab.index !== null) {
    const direction = now.index < before.index ? -1 : 1
    let at = step?.engine === now.index ? step.index : -1
    if (at < 0) for (let i = tab.index + direction; i >= 0 && i < tab.entries.length && at < 0; i += direction) if (tab.entries[i] === url) at = i
    tab.index = at >= 0 ? at : Math.max(0, Math.min(tab.entries.length - 1, tab.index + direction))
    tab.entries[tab.index] = url // A redirect may have led somewhere else this time.
  } else if (move === 'replace' && tab.index !== null) tab.entries[tab.index] = url
  else if (listed !== url) {
    tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
    tab.entries.push(url); tab.index = tab.entries.length - 1
  }
  tab.currentUrl = url; tab.failedUrl = null; tab.error = null
  tab.pendingTarget = null; tab.pendingNavigationUrl = null; tab.pendingHistorySnapshot = null
  if (!ctx.private && !woke && safeHttpUrl(url)) void recordVisit(ctx.profileId, url, inPage ? tab.title ?? '' : '')
  updatePageBounds(ctx); emitTabs(ctx)
}

function releaseTabView(ctx, tab) {
  if (!tab.view.webContents) return
  const old = tab.view
  tab.engine = tab.stepping = null
  contentOwners.delete(tab.wcId)
  try { ctx.win.contentView.removeChildView(old) } catch { /* It may already be detached. */ }
  try { old.webContents.close() } catch { /* Already disposed. */ }
  tab.view = { webContents: null }
  tab.wcId = null
}

function replaceTabView(ctx, tab, javascriptEnabled) {
  releaseTabView(ctx, tab)
  tab.javascriptEnabled = javascriptEnabled; tab.quiet = false
  tab.view = new WebContentsView({ webPreferences: {
    session: ctx.session, contextIsolation: true, nodeIntegration: false, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, plugins: true,
    javascript: javascriptEnabled, spellcheck: true, nodeIntegrationInSubFrames: true,
  } })
  ctx.win.contentView.addChildView(tab.view); ai.raise(ctx)
  installPageSecurity(ctx, tab); updatePageBounds(ctx)
}

async function navigateTab(ctx, tab, rawUrl, pendingIndex = null, activating = false) {
  if (tab.view.webContents?.isDestroyed()) throw new Error('The active tab is closed.')
  // Callers that act for a website only ever pass web addresses; files come from the person.
  const target = safeHttpUrl(rawUrl) ?? localFile(rawUrl)
  if (!target) throw new Error('LEVI can’t open this address.')
  const javascriptEnabled = effectiveJavascript(ctx, target)
  if (!tab.view.webContents || tab.javascriptEnabled !== javascriptEnabled) replaceTabView(ctx, tab, javascriptEnabled)
  // A page that moves on behind a preview comes to the front again.
  if (ctx.peek && ctx.peek !== tab && isShown(ctx, tab)) views.closePeek(ctx, false)
  const navigationId = ++tab.navigationId
  tab.pendingHistorySnapshot = { entries: [...tab.entries], index: tab.index, title: tab.title }
  tab.downloadStartedNavigationId = null; tab.downloadStartedUrl = null
  tab.pendingTarget = pendingIndex === null ? target : null
  tab.pendingIndex = pendingIndex
  tab.pendingNavigationUrl = target; tab.plainHttp = null; tab.nothing = false
  tab.failedUrl = null; tab.loading = true; tab.error = null; tab.reader = null
  // activate() callers lay out the newly awakened view in the same turn.
  if (!activating) { updatePageBounds(ctx); emitTabs(ctx) }
  if (isFileAddress(target) && !existsSync(fileURLToPath(target))) { recordNavigationFailure(ctx, tab, -6, 'ERR_FILE_NOT_FOUND', target); return target }
  try { await tab.view.webContents.loadURL(isFileAddress(target) ? files.address(target) : target); return target }
  catch (error) {
    if (navigationId !== tab.navigationId) return target
    const message = String(error?.message || 'Navigation failed')
    const webContents = tab.view.webContents
    if (isDownloadNavigation(tab, target)) {
      restoreTabAfterDownload(ctx, tab)
      return target
    }
    if (tab.nothing) { // "No content": the site answered, and there is no page to show. The old one stays.
      tab.nothing = false
      restoreTabAfterDownload(ctx, tab)
      sendEvent(ctx, 'browser:notice', 'The site answered, but it has no page to show.')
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

/** The tabs from before this window opened. They are kept aside, because the file soon holds today's tabs. */
function previousSession(ctx) { return ctx.previous ??= readJson(sessionFile(ctx.profileId), []) }
async function saveLastSession(ctx) {
  if (ctx.private || !ctx.profileId) return
  const rows = organiser.sessionRows(ctx), key = JSON.stringify(rows.map(row => ({ ...row, at: 0 })))
  if (!rows.length || key === ctx.savedSession) return
  await previousSession(ctx)
  await writeJsonAtomic(sessionFile(ctx.profileId), rows)
  ctx.savedSession = key
}
/** Open tabs are saved as they change, so a crash or a power cut doesn't lose them. */
function keepSession(ctx) {
  if (ctx.sessionTimer || ctx.private || !ctx.profileId || ctx.closed) return
  ctx.sessionTimer = setTimeout(() => {
    ctx.sessionTimer = null
    if (!ctx.closed) void saveLastSession(ctx).catch(error => { ctx.savedSession = null; console.error('[LEVI] open tabs not saved:', error?.message) })
  }, 1500)
}
function forgetSession(ctx) {
  ctx.previous = Promise.resolve([]); ctx.savedSession = null
  return writeJsonAtomic(sessionFile(ctx.profileId), [])
}

async function recordVisit(profileId, url, title) {
  if (!safeHttpUrl(url)) return
  await updateJson(historyFile(profileId), [], history => {
    const rows = Array.isArray(history) ? history : []
    const last = rows.at(-1)
    if (last?.url === url && epochSeconds() - last.visitedAt < 5) { last.title = title || last.title; last.visitedAt = epochSeconds() }
    else rows.push({ url, title, visitedAt: epochSeconds() })
    return rows.slice(-5000)
  }).catch(error => console.error('[LEVI] history not saved:', error?.message))
}

async function updateHistoryTitle(profileId, url, title) {
  await updateJson(historyFile(profileId), [], history => {
    const row = Array.isArray(history) && title ? history.findLast(item => item.url === url) : null
    if (!row) return undefined
    row.title = title.slice(0, 300)
    return history
  }).catch(error => console.error('[LEVI] history title not saved:', error?.message))
}

function broadcast(name, payload) { for (const ctx of contexts) sendEvent(ctx, name, payload) }


async function verifySpace(id, always = false) {
  const profile = profileById(id)
  if (!profile || deletingProfiles.has(id)) throw new Error('Space unavailable.')
  if ((always || profile.locked) && (!await helloReady() || !await helloAsk('LEVI Browser · Verify access to ' + profile.name))) {
    throw new Error('Space Lock requires successful Windows Hello verification.')
  }
  if (profileById(id) !== profile || deletingProfiles.has(id)) throw new Error('Space unavailable.')
  return profile
}

async function addBookmarks(id, incoming) {
  let added = 0
  await updateJson(bookmarksFile(id), [], old => {
    if (!profileById(id) || deletingProfiles.has(id)) throw new Error('Space unavailable.')
    const known = new Set(old.map(b => b.url))
    const next = [...old]
    for (const mark of incoming) {
      const url = safeHttpUrl(mark.url)
      if (!url || known.has(url)) continue
      known.add(url)
      next.push({ url, favicon: mark.favicon?.length<32000 ? mark.favicon : undefined, title: String(mark.title ?? '').slice(0, 300), addedAt: epochSeconds() })
      added++
    }
    if (added) return next
  })
  const target = regularWindows.get(id)
  if (added && target) bookmarksChanged(target)
  return added
}

async function spaceTools(ctx, args) {
  const id = inputString(args.profileId, 'Space', 80)
  const owner = needProfile(ctx, id)
  if (owner.private || regularWindows.get(id) !== owner) throw new Error('Use Tools in a regular Space.')
  const profile = profileById(id)
  if (!profile || deletingProfiles.has(id)) throw new Error('Space unavailable.')
  if (args.action === 'lock') {
    await verifySpace(id, true)
    profile.locked = !profile.locked
    try { await saveProfiles() } catch (error) { profile.locked = !profile.locked; throw error }
    return profile.locked
  }
  if (!owner || owner.closed) throw new Error('Open the Space first, then return to its tools.')
  if (args.action === 'save-bookmark') {
    const url = safeHttpUrl(inputString(args.url, 'Bookmark address'))
    if (!url) throw new Error('Choose a web address.')
    const targets = args.all === true ? [...profiles] : [profile]
    for (const target of targets) if (target !== profile) await verifySpace(target.id)
    if (owner.closed || targets.some(p => profileById(p.id) !== p || deletingProfiles.has(p.id))) throw new Error('Spaces changed. Try again.')
    let added = 0
    for (const target of targets) added += await addBookmarks(target.id, [{ url, favicon: owner.tabs.find(tab=>tab.currentUrl===url)?.favicon, title: args.title }])
    return added
  }
  if (args.action === 'import-space') {
    const sourceId = inputString(args.source, 'Source Space', 80)
    if (sourceId === id) throw new Error('Choose another Space.')
    const source = await verifySpace(sourceId)
    await verifySpace(id)
    const valid = () => !owner.closed && profileById(id) === profile && profileById(sourceId) === source &&
      !deletingProfiles.has(sourceId) && !deletingProfiles.has(id)
    if (!valid()) throw new Error('Space unavailable.')
    if (args.kind === 'passwords') return passwords.importLogins(owner, sourceId, source.name, valid)
    if (args.kind !== 'bookmarks') throw new Error('Choose bookmarks or passwords.')
    const entries = await readJson(bookmarksFile(sourceId), [])
    if (!valid()) throw new Error('Space unavailable.')
    return addBookmarks(id, entries)
  }
  const snapshots = join(pathForProfile(id), 'snapshots.json')
  const marks = () => readBookmarks(owner)
  const rows = () => organiser.sessionRows(owner).filter(row => safeHttpUrl(row.url))
  const siteEntries = Object.entries(owner.privacy.sites)
  if (args.action === 'pulse') {
    const now = usage.measure(), metrics = app.getAppMetrics()
    const requests = requestLogs.get(id) ?? []
    return {
      tabs: owner.tabs.map(tab => ({ title: tab.title || 'New tab', bytes: now.tabs.get(tab)?.bytes ?? 0, sleeping: tab.sleeping })),
      memory: now.spaces.get(owner), cpu: metrics.reduce((sum, item) => sum + item.cpu.percentCPUUsage, 0),
      blocked: requests.filter(r => r.blocked).length, trackers: requests.filter(r => r.blocked && r.tracker).length,
      permissions: siteEntries.flatMap(([site, state]) => Object.entries(state.permissions ?? {}).map(([key, value]) => site + ' · ' + key + ' · ' + value)),
    }
  }
  if (args.action === 'list') return {
    tabs: rows(), bookmarks: await marks(), sites: siteEntries.map(([site]) => site),
    saved: (await readJson(snapshots, [])).map(s => ({ at: s.at, count: s.tabs.length })),
    focus: owner.focus, limit: profile.tabLimit ?? 0,
  }
  if (args.action === 'limit' && [0, 4, 8, 16].includes(args.limit)) {
    profile.tabLimit = args.limit
    await saveProfiles()
    return
  }
  if (args.action === 'focus') {
    const hosts = inputString(args.hosts, 'Websites', 2048).split(/[\s,]+/).filter(Boolean).map(site => {
      const url = safeHttpUrl(site.includes('://') ? site : 'https://' + site)
      const host = url && hostKey(url)
      if (!host) throw new Error('Enter valid website names.')
      return host
    })
    owner.focus = hosts.length ? { hosts, until: Date.now() + 25 * 60000 } : null
    return
  }
  if (args.action === 'islands') return organiser.groupCommand(owner, { action: 'by-site' })
  if (args.action === 'export') {
    const choice = await dialog.showSaveDialog(ctx.win, { title: 'Save unencrypted web tabs and bookmarks', defaultPath: 'LEVI-Space.json', filters: [{ name: 'Space backup', extensions: ['json'] }] })
    if (choice.canceled || !choice.filePath) return false
    if (owner.closed) throw new Error('Space closed.')
    const backup = { format: 'levi-links-1', tabs: rows(), bookmarks: await marks() }
    await writeFile(choice.filePath, JSON.stringify(backup), { flag: 'wx' })
    return true
  }
  if (args.action === 'import') {
    const choice = await dialog.showOpenDialog(ctx.win, { title: 'Import a Space backup as a snapshot', properties: ['openFile'], filters: [{ name: 'Space backup', extensions: ['json'] }] })
    if (choice.canceled) return false
    const file = choice.filePaths[0], info = await lstat(file)
    if (!info.isFile() || info.size > 10 * 1024 ** 2) throw new Error('Choose a backup file of up to 10 MB.')
    const backup = JSON.parse(await readFile(file, 'utf8'))
    if (backup?.format !== 'levi-links-1' || !Array.isArray(backup.tabs) || !Array.isArray(backup.bookmarks)) throw new Error('Invalid Space backup.')
    const clean = row => {
      const url = safeHttpUrl(row?.url)
      if (!url) throw new Error('Backup contains an invalid web address.')
      return { url, title: String(row.title ?? '').slice(0, 300), addedAt: epochSeconds(), pinned: row.pinned === true }
    }
    if (backup.tabs.length > 500 || owner.closed) throw new Error('Open a Space and use a backup with up to 500 tabs.')
    const entry = { at: Date.now(), tabs: backup.tabs.map(clean), bookmarks: backup.bookmarks.map(clean) }
    await updateJson(snapshots, [], old => [entry, ...old].slice(0, 10))
    return true
  }
  if (args.action === 'snapshot') {
    const tabs = rows()
    if (!tabs.length) throw new Error('Open a website first.')
    const entry = { at: Date.now(), tabs, bookmarks: await marks() }
    await updateJson(snapshots, [], old => [entry, ...old].slice(0, 10))
    return
  }
  if (args.action === 'restore') {
    const saved = (await readJson(snapshots, [])).find(s => s.at === args.at)
    if (!saved || owner.closed) throw new Error('Snapshot unavailable.')
    const tabs = organiser.readRows(saved.tabs).filter(row => safeHttpUrl(row.url))
    if (tabs.length) organiser.restore(owner, tabs)
    await updateJson(bookmarksFile(id), [], old => [...old, ...saved.bookmarks.filter(b => safeHttpUrl(b.url) && !old.some(m => m.url === b.url))])
    bookmarksChanged(owner)
    return
  }
  if (args.action === 'copy') {
    const target = await verifySpace(args.target)
    if (target === profile || owner.closed || regularWindows.has(target.id)) throw new Error('Choose a different, closed destination Space.')
    const selected = (items, keys) => items.filter(item => keys.includes(item.url))
    const bookmarks = selected(await marks(), args.bookmarks)
    const tabs = selected(rows(), args.tabs)
    const sites = siteEntries.filter(([site]) => args.sites.includes(site))
    if (regularWindows.has(target.id) || deletingProfiles.has(target.id)) throw new Error('Destination unavailable.')
    if (bookmarks.length) await updateJson(bookmarksFile(target.id), [], old => [...old, ...bookmarks.filter(b => !old.some(m => m.url === b.url))])
    if (tabs.length) await updateJson(join(pathForProfile(target.id), 'snapshots.json'), [], old => [{ at: Date.now(), tabs, bookmarks: [] }, ...old].slice(0, 10))
    if (sites.length) await updateJson(privacyFile(target.id), defaultPrivacy(), state => ({ ...state, sites: { ...Object.fromEntries(sites), ...state.sites } }))
    return
  }
  throw new Error('Unknown Space tool.')
}

const openingSpaces = new Map()
async function openProfile(profileId, privateMode = false) {
  if (privateMode) return openSpaceWindow(profileId, true)
  if (!openingSpaces.has(profileId)) {
    openingSpaces.set(profileId, openSpaceWindow(profileId, false).finally(() => openingSpaces.delete(profileId)))
  }
  return openingSpaces.get(profileId)
}

async function openSpaceWindow(profileId, privateMode) {
  if (!regularWindows.has(profileId)) await verifySpace(profileId)
  if (deletingProfiles.has(profileId)) throw new Error('This Space is being deleted.')
  if (!profileById(profileId)) throw new Error('The selected Space does not exist.')
  if (!privateMode) {
    const existing = regularWindows.get(profileId)
    if (existing && !existing.win.isDestroyed()) { if (existing.win.isMinimized()) existing.win.restore(); existing.win.show(); existing.win.focus(); return { profileId, windowLabel: profileId, dataDirectory: pathForProfile(profileId), reusedWindow: true } }
  }
  const [privacy] = privateMode ? [defaultPrivacy()] : await Promise.all([
    loadPrivacy(profileId),
    loadProfileExtensions(profileId).catch(error => console.error('[LEVI] extensions unavailable', error?.message)),
  ])
  if (deletingProfiles.has(profileId) || !profileById(profileId)) {
    throw new Error('The Space is no longer available.')
  }
  const ctx = createWindow(profileId, privateMode, privacy)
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
  if (ctx.peek && ctx.activeTabId === tabId) views.closePeek(ctx, false)
  const partner = views.unpair(tab)
  if (tabAddress(tab)) { ctx.closedTabs.push(tabAddress(tab)); ctx.closedTabs.splice(0, ctx.closedTabs.length - 25) }
  if (ctx.fullscreenTab === tab) leavePageFullscreen(ctx)
  contentOwners.delete(tab.wcId)
  try { ctx.win.contentView.removeChildView(tab.view) } catch { /* Removed during window close. */ }
  try { tab.view.webContents?.close() } catch { /* Already gone. */ }
  if (!ctx.tabs.length) {
    ctx.activeTabId = null
    await createTab(ctx)
  } else if (ctx.activeTabId === tabId) {
    activate(ctx, partner ?? ctx.tabs[Math.min(index, ctx.tabs.length - 1)])
    updatePageBounds(ctx); emitTabs(ctx); focusPage(ctx)
  } else { updatePageBounds(ctx); emitTabs(ctx) }
  await clearSitesOnClose(ctx, [tab])
}

async function selectTab(ctx, tabId) {
  const tab = ctx.tabs.find(item => item.id === tabId)
  if (!tab) throw new Error('That tab is no longer open.')
  activate(ctx, tab); updatePageBounds(ctx); emitTabs(ctx); focusPage(ctx)
}

// Every change of the tab in front goes through here: it floats the video being left,
// takes a floated one back, and wakes a sleeping tab.
function activate(ctx, tab) {
  const before = activeTab(ctx), left = shownTabs(ctx), now = Date.now()
  if (before && before !== tab) {
    if (ctx.findOpen) before.view.webContents?.stopFindInPage('clearSelection')
    if (ctx.peek && !left.includes(tab)) views.closePeek(ctx, false)
  }
  if (before !== tab) ctx.findOpen = false
  ctx.activeTabId = tab.id
  for (const item of left) if (!isShown(ctx, item)) {
    item.lastActiveAt = now
    if (appSettings.floatOnSwitch && ctx.tabs.includes(item)) void floatVideo(ctx, item, true)
  }
  for (const item of shownTabs(ctx)) {
    item.lastActiveAt = now
    if (item.floating === 'auto') { item.floating = null; void unfloatVideo(item) }
    if (item.sleeping) {
      item.sleeping = false; item.waking = true
      void navigateTab(ctx, item, item.currentUrl, item.index, true).catch(error => console.error('[LEVI] tab did not wake:', error?.message))
    }
  }
}

/** Runs a script in every frame of a tab (videos often sit in one) and returns [frame, result] pairs. */
async function runInFrames(tab, code, gesture = false) {
  const wc = tab.view.webContents
  if (!wc || wc.isDestroyed()) return []
  const results = await Promise.all(wc.mainFrame.framesInSubtree.map(async item => {
    try { return [item, await Promise.race([item.executeJavaScript(code, gesture), new Promise(done => setTimeout(done, 1500))])] }
    catch { return [item, undefined] }
  }))
  return results.filter(([, value]) => value !== undefined)
}

/* ---------- Floating video ---------- */
// The biggest playing video in a frame; tiny and decorative ones don't count.
const findVideo = `[...document.querySelectorAll('video')].filter(v => !v.paused && !v.ended && v.readyState > 1)
  .map(v => ({ v, area: v.clientWidth * v.clientHeight, sound: !v.muted && v.volume > 0 }))
  .filter(x => x.area > 20000).sort((a, b) => b.area - a.area)[0]`

async function noticeVideo(ctx, tab, wc) {
  if (wc.isDestroyed() || tab.view.webContents !== wc || ctx.closed) return
  const found = (await runInFrames(tab, `Boolean(${findVideo})`)).some(([, value]) => value)
  if (ctx.closed || found === Boolean(tab.video) || tab.view.webContents !== wc) return
  tab.video = found; emitTabs(ctx)
}

async function unfloatVideo(tab) {
  const closed = await runInFrames(tab, 'document.pictureInPictureElement ? document.exitPictureInPicture().then(() => true) : false')
  return closed.some(([, value]) => value)
}

/** Pops the tab's video out into a small window above everything, or puts it back. */
async function floatVideo(ctx, tab, automatic = false) {
  if (!tab.currentUrl || tab.sleeping) return
  if (!automatic && await unfloatVideo(tab)) { tab.floating = null; return }
  const videos = await runInFrames(tab, `(() => { const found = ${findVideo}; return found ? { area: found.area, sound: found.sound, out: Boolean(document.pictureInPictureElement) } : null })()`)
  if (automatic && videos.some(([, value]) => value?.out)) return
  const best = videos.filter(([, value]) => value && (!automatic || value.sound)).sort((a, b) => b[1].area - a[1].area)[0]
  if (!best) { if (!automatic) sendEvent(ctx, 'browser:notice', 'Play a video first, then float it.'); return }
  // The person came back before the video was found.
  if (automatic && isShown(ctx, tab)) return
  let problem
  try {
    problem = await best[0].executeJavaScript(`(async () => {
      const found = ${findVideo}
      if (!found) return 'Play a video first, then float it.'
      if (found.v.disablePictureInPicture) return "This site doesn't let its videos float."
      try { await found.v.requestPictureInPicture(); return '' } catch { return "This video can't float." }
    })()`, true)
  } catch { problem = "This video can't float." }
  if (problem) { if (!automatic) sendEvent(ctx, 'browser:notice', problem); return }
  tab.floating = automatic ? 'auto' : 'manual'
  if (automatic && isShown(ctx, tab)) { tab.floating = null; await unfloatVideo(tab) }
}

/* ---------- Sleeping tabs ---------- */
function keepsAwake(ctx, url) {
  const site = ctx.privacy.sites[hostKey(url ?? '')]
  return Boolean(site?.neverSleep || site?.permissions?.notifications === 'allow')
}

/** Frees a background tab's page. Its address, title and history stay; waking loads it again. */
async function sleepTab(ctx, tab, force = false, rank = 0, free = freemem(), excess = false) {
  const original = tab.view
  const navigation = tab.navigationId
  if (tab.sleeping || tab.loading || !tab.currentUrl || original.webContents.isDestroyed()) return false
  const allowed = () => ctx.tabs.includes(tab) && !ctx.closed && tab.view === original && navigation === tab.navigationId && !tab.floating && !tab.reader && !tab.edited && canSleep({
    active: isShown(ctx, tab), sleeping: tab.sleeping, loading: tab.loading, error: tab.error,
    url: tab.currentUrl, method: tab.method, audible: tab.view.webContents.isCurrentlyAudible(),
    usesMedia: tab.usesMedia, keepAwake: !force && keepsAwake(ctx, tab.currentUrl), lastActiveAt: tab.lastActiveAt,
  }, { now: Date.now(), minutes: sleepDelay(appSettings.sleepMinutes, rank, free, totalmem(), excess), force })
  if (!allowed() || [...activeDownloads.values()].some(item => item.ctx === ctx)) return false
  // Text typed into the page, a chosen file or a floating video would be lost.
  const states = await runInFrames(tab, `(() => {
    const fields = [...document.querySelectorAll('input, textarea')]
    const skip = ['hidden', 'submit', 'button', 'checkbox', 'radio', 'file']
    const text = fields.some(f => !skip.includes(f.type) && f.value !== f.defaultValue)
      || [...document.querySelectorAll('[contenteditable]:not([contenteditable="false"])')].some(e => e.textContent.trim())
    const playing = [...document.querySelectorAll('video,audio')].some(e => !e.paused && !e.ended)
    return { text, playing, file: fields.some(f => f.type === 'file' && f.files.length > 0), floating: Boolean(document.pictureInPictureElement), x: scrollX, y: scrollY }
  })()`)
  if (!allowed() || !states.length || states.length !== original.webContents.mainFrame.framesInSubtree.length ||
      states.some(([, state]) => !state || state.playing || state.floating || state.file || (tab.typed && state.text)) ||
      [...activeDownloads.values()].some(item => item.ctx === ctx)) return false
  const main = states.find(([item]) => item === tab.view.webContents.mainFrame)?.[1]
  tab.scroll = main ? { x: main.x, y: main.y } : null
  releaseTabView(ctx, tab)
  Object.assign(tab, { sleeping: true, opened: false, video: false, floating: null, typed: false, readable: false, reader: null })
  emitTabs(ctx)
  return true
}

let sweepingTabs = false
async function sleepIdleTabs(maintenance) {
  if (sweepingTabs || (!maintenance && appSettings.sleepMinutes !== -1)) return
  sweepingTabs = true
  try {
    const candidates = [], ranks = new Map()
    for (const ctx of [...contexts]) {
      if (maintenance) await organiser.tidy(ctx).catch(error => console.error('[LEVI] tabs not tidied:', error?.message))
      if (!ctx.profileId || !appSettings.sleepMinutes || ctx.closed) continue
      if (maintenance) views.restPanel(ctx, sleepDelay(appSettings.sleepMinutes, 0, freemem(), totalmem()), url => keepsAwake(ctx, url))
      for (const tab of ctx.tabs) {
        if (isShown(ctx, tab)) tab.lastActiveAt = Date.now()
        if (!tab.sleeping && tab.currentUrl) candidates.push({ ctx, tab })
      }
    }
    const free = freemem()
    const battery = powerMonitor.isOnBatteryPower()
    candidates.sort((a, b) => b.tab.lastActiveAt - a.tab.lastActiveAt)
    for (const candidate of candidates) {
      const rank = ranks.get(candidate.ctx) ?? 0
      candidate.limit = profileById(candidate.ctx.profileId)?.tabLimit
      const target = candidate.limit || (battery ? 4 : candidate.ctx.tabs.length >= 24 ? 6 : 0)
      candidate.over = target && rank >= target
      ranks.set(candidate.ctx, rank + 1)
    }
    for (let rank = candidates.length - 1; rank >= 0; rank--) {
      const { ctx, tab, over, limit } = candidates[rank]
      const excess = over && !limit && ctx.tabs.length >= 24
      await sleepTab(ctx, tab, false, over ? Math.max(rank, 8) : rank, over ? 0 : free, excess).catch(error => console.error('[LEVI] tab did not sleep:', error?.message))
    }
  } finally { sweepingTabs = false }
}

async function sleepTabs(ctx, tabs) {
  let count = 0
  for (const item of tabs) if (await sleepTab(ctx, item, true)) count++
  sendEvent(ctx, 'browser:notice', count ? `${count} tab${count === 1 ? '' : 's'} put to sleep. Click one to wake it.` : 'Not put to sleep: still in use, or it holds unsaved text.')
}

function showTabMenu(ctx, tab) {
  const address = tabAddress(tab), host = hostKey(tab.currentUrl ?? '')
  const others = ctx.tabs.filter(item => item !== tab)
  const canRest = item => Boolean(item.currentUrl) && !item.sleeping && !isShown(ctx, item)
  const sleep = tabs => sleepTabs(ctx, tabs)
  Menu.buildFromTemplate([
    isShown(ctx, tab) ? { label: 'Split view', submenu: views.splitRows(ctx) }
      : { label: 'Show beside the current page', click: () => { if (ctx.tabs.includes(tab)) views.besideCurrent(ctx, tab) } },
    ...(safeHttpUrl(address) && !tab.error ? [{ label: 'Add to side panel', click: () => void views.addSite(ctx, { url: address, name: tab.title, icon: tab.favicon }).catch(error => sendEvent(ctx, 'browser:notice', error.message)) }] : []),
    { type: 'separator' },
    ...organiser.tabRows(ctx, tab),
    { label: 'Tabs down the side', type: 'checkbox', checked: appSettings.verticalTabs, click: item => void setPreference('verticalTabs', item.checked) },
    ...(organiser.ruleRows(ctx, tab).length ? [{ type: 'separator' }, ...organiser.ruleRows(ctx, tab)] : []),
    { type: 'separator' },
    { label: tab.muted ? 'Unmute tab' : 'Mute tab', click: () => { if (ctx.tabs.includes(tab)) muteTab(ctx, tab) } },
    { label: 'Sleep this tab', enabled: canRest(tab), click: () => void sleep([tab]) },
    { label: 'Sleep other tabs', enabled: others.some(canRest), click: () => void sleep(others.filter(canRest)) },
    ...(tab.currentUrl && safeHost(host) ? [{
      label: `Never sleep ${host}`, type: 'checkbox', checked: Boolean(ctx.privacy.sites[host]?.neverSleep),
      click: item => void setSiteRule(ctx, { profileId: ctx.profileId, host, kind: 'neverSleep', value: item.checked }),
    }] : []),
    { type: 'separator' },
    { label: 'Duplicate tab', enabled: Boolean(shownAddress(address)), click: () => void createTab(ctx, address) },
    { label: 'Close tab', click: () => { if (ctx.tabs.includes(tab)) void closeTab(ctx, tab.id) } },
    {
      label: 'Close other tabs', enabled: others.length > 0, click: async () => {
        if (!ctx.tabs.includes(tab)) return
        if (tab.id !== ctx.activeTabId) await selectTab(ctx, tab.id)
        for (const item of others) if (ctx.tabs.includes(item) && !item.pinned) await closeTab(ctx, item.id)
      },
    },
  ]).popup({ window: ctx.win })
}

/* ---------- Clear one site ---------- */
/** Removes everything one site saved in this Space. LEVI's own history and bookmarks stay. */
async function eraseSite(ctx, site, knownUrls = []) {
  const origins = new Set()
  const add = raw => { const url = safeHttpUrl(raw); if (url && siteOf(url) === site) origins.add(new URL(url).origin) }
  for (const url of [`https://${site}`, `http://${site}`, `https://www.${site}`, ...knownUrls]) add(url)
  const visited = ctx.private ? [] : await readJson(historyFile(ctx.profileId), [])
  for (const row of ensureArray(visited)) add(row?.url)
  for (const cookie of await ctx.session.cookies.get({})) {
    const host = cookie.domain.replace(/^\./, '')
    if (siteOf(`https://${host}`) !== site) continue
    add(`https://${host}`); add(`http://${host}`)
    await ctx.session.cookies.remove(`${cookie.secure ? 'https' : 'http'}://${host}${cookie.path}`, cookie.name)
  }
  await ctx.session.clearData({
    origins: [...origins],
    dataTypes: ['backgroundFetch', 'cache', 'cookies', 'fileSystems', 'indexedDB', 'localStorage', 'serviceWorkers', 'webSQL'],
  })
  await ctx.session.cookies.flushStore()
}

async function clearSite(ctx, host) {
  const site = safeHost(host) ? siteOf(`https://${host}`) : ''
  if (!site) throw new Error('Open a website first.')
  // Its pages go first, or they would save their data again on the way out.
  const open = [...contexts].filter(item => item.session === ctx.session && !item.closed)
    .flatMap(item => allPages(item).map(tab => ({ item, tab, url: tabAddress(tab) })))
    .filter(row => row.url && siteOf(row.url) === site)
  for (const { item, tab } of open) {
    if (!tab.sleeping) replaceTabView(item, tab, tab.javascriptEnabled)
    Object.assign(tab, { scroll: null, typed: false, video: false, floating: null, loading: false })
  }
  try { await eraseSite(ctx, site, open.map(row => row.url)) }
  finally {
    for (const { item, tab, url } of open) {
      if (!allPages(item).includes(tab) || item.closed) continue
      if (!item.tabs.includes(tab) || isShown(item, tab)) { tab.waking = true; void navigateTab(item, tab, url, tab.index).catch(() => undefined) }
      else if (!tab.error) { tab.sleeping = true; emitTabs(item) }
    }
  }
  return { site }
}

function clearsOnClose(ctx, site) {
  return Object.entries(ctx.privacy.sites).some(([host, rule]) => rule.clearOnClose && siteOf(`https://${host}`) === site)
}

/** Sites marked "clear when I close it", once their last tab in the Space is gone. */
async function clearSitesOnClose(ctx, closed) {
  const sites = new Set(closed.map(tab => siteOf(tabAddress(tab) ?? '')).filter(Boolean))
  for (const site of sites) {
    if (!clearsOnClose(ctx, site)) continue
    if (!ctx.closed && allPages(ctx).some(tab => siteOf(tabAddress(tab) ?? '') === site)) continue
    await eraseSite(ctx, site, closed.map(tabAddress).filter(Boolean)).catch(error => console.error('[LEVI] site data not cleared:', error?.message))
  }
}

/* ---------- LEVI's own pages ---------- */
/** Shows LEVI's start page or AI page in this tab. The page before it stays one step back. */
async function showLeviPage(ctx, tab, page = 'home', index = null) {
  const focusSearch = () => {
    if (tab.id !== ctx.activeTabId || ctx.win.isDestroyed()) return
    ctx.win.webContents.focus(); sendEvent(ctx, 'browser:shortcut', page === 'ai' ? 'ai-page' : 'start-page')
  }
  const empty = !tabAddress(tab) && !tab.loading && !tab.opened
  if (empty && (tab.page ?? 'home') === page) { focusSearch(); return }
  if (ctx.peek && isShown(ctx, tab)) views.closePeek(ctx, false)
  const navigationId = ++tab.navigationId, wc = tab.view.webContents
  if (ctx.fullscreenTab === tab) leavePageFullscreen(ctx)
  // Unloading the page stops its sound, and lets it ask about unsaved changes.
  if (!empty) {
    // After a failed navigation the blank document can commit well before load
    // completes. Keep the normal unload checks for pages with editable content.
    let committed
    try {
      if (tab.error && tab.failedUrl) {
        const blank = new Promise(resolve => {
          committed = (_event, url) => { if (url === 'about:blank') resolve() }
          wc.on('did-navigate', committed)
        })
        await Promise.race([blank, wc.loadURL('about:blank')])
      } else await wc.loadURL('about:blank')
    } catch { /* Checked below. */ }
    finally { if (committed && !wc.isDestroyed()) wc.off('did-navigate', committed) }
  }
  if (wc.isDestroyed() || ctx.closed || navigationId !== tab.navigationId) return
  if (!empty && wc.getURL() !== 'about:blank') { tab.loading = false; emitTabs(ctx); return }
  if (index === null) {
    tab.entries = tab.index === null ? [] : tab.entries.slice(0, tab.index + 1)
    if (page !== 'home' || tab.entries.length) tab.entries.push(`levi:${page}`)
    tab.index = tab.entries.length ? tab.entries.length - 1 : null
  } else tab.index = index
  Object.assign(tab, {
    page, currentUrl: null, failedUrl: null, error: null, title: null, favicon: null, loading: false, opened: false,
    video: false, floating: null, typed: false, usesMedia: false, muted: false, scam: null, scamHit: null, readable: false, reader: null,
    pendingTarget: null, pendingIndex: null, pendingNavigationUrl: null, pendingHistorySnapshot: null,
  })
  updatePageBounds(ctx); emitTabs(ctx); focusSearch()
}

/** The AI page: the tab that shows it already, else an empty tab, else a new one. */
async function openAiPage(ctx) {
  const open = ctx.tabs.find(tab => tab.page === 'ai')
  if (open) { if (open.id !== ctx.activeTabId) await selectTab(ctx, open.id); ctx.win.webContents.focus(); return }
  let tab = activeTab(ctx)
  if (!tab || tabAddress(tab) || tab.loading || tab.opened) { const id = await createTab(ctx); tab = ctx.tabs.find(item => item.id === id) }
  if (tab) await showLeviPage(ctx, tab, 'ai')
}

function focusPage(ctx) {
  const tab = ctx.peek ?? activeTab(ctx)
  if (ctx.win.isDestroyed()) return
  if (tab && !ctx.overlay && !tab.error && (tab.currentUrl || tab.loading || tab.opened)) tab.view.webContents?.focus()
  else ctx.win.webContents.focus()
}

async function navigateCommand(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const tab = owner.tabs.find(item => item.id === args.tabId)
  if (!tab) throw new Error('The active tab is no longer open.')
  const target = localFile(inputString(args.input, 'Address')) ?? resolveAddress(inputString(args.input, 'Address'), inputString(args.searchTemplate, 'Search engine', 2048))
  // A site that belongs to another Space opens there; pages LEVI was asked to open here stay.
  if (args.here !== true && await organiser.elsewhere(owner, target)) return tabAddress(tab) ?? ''
  const done = navigateTab(owner, tab, target)
  tab.plainHttp = /^https:/i.test(target) && !/^\s*[a-z][a-z\d+.-]*:\/\//i.test(args.input) && resolveAddressWithIntent(args.input).intent === 'website' ? target : null
  if (tab.id === owner.activeTabId) focusPage(owner)
  await done
  return target
}

async function moveHistory(ctx, profileId, tabId, direction) {
  const owner = needProfile(ctx, profileId)
  const tab = owner.tabs.find(item => item.id === tabId)
  if (!tab) throw new Error('The tab is closed.')
  await stepTab(owner, tab, direction)
}
async function stepTab(ctx, tab, direction) {
  const targetIndex = tab.index + direction
  if (targetIndex < 0 || targetIndex >= tab.entries.length) return
  const own = leviEntry.exec(tab.entries[targetIndex])
  if (own) await showLeviPage(ctx, tab, own[1], targetIndex)
  else if (!stepInPlace(ctx, tab, targetIndex, direction)) await navigateTab(ctx, tab, tab.entries[targetIndex], targetIndex)
}

/** Goes back or forward inside the page engine, which keeps the scroll position, typed text and the page's own state. */
function stepInPlace(ctx, tab, targetIndex, direction) {
  const wc = tab.view.webContents, target = tab.entries[targetIndex]
  if (!tab.engine || wc.isDestroyed() || tab.javascriptEnabled !== effectiveJavascript(ctx, target)) return false
  const history = wc.navigationHistory, addresses = history.getAllEntries().map(entry => entry.url === 'about:blank' ? entry.url : pageUrl(entry.url) ?? files.shown(entry.url))
  const at = engineEntry(addresses, history.getActiveIndex(), direction, target)
  if (at < 0) return false
  if (ctx.peek && ctx.peek !== tab && isShown(ctx, tab)) views.closePeek(ctx, false)
  tab.navigationId++
  Object.assign(tab, { pendingTarget: null, pendingIndex: null, pendingNavigationUrl: null, stepping: { engine: at, index: targetIndex } })
  history.goToIndex(at)
  return true
}

/** Loads the page again. One that answered a form would send the form twice, so that is asked first. */
async function reloadTab(ctx, tab) {
  const wc = tab.view.webContents, sent = tab.posted
  if (tab.failedUrl) return navigateTab(ctx, tab, tab.failedUrl, tab.index)
  if (!tab.currentUrl) return
  if (tab.method !== 'POST' || !sent || sent.url.split('#')[0] !== tab.currentUrl.split('#')[0]) { tab.loading = true; emitTabs(ctx); wc.reload(); return }
  if (!sent.data) { sendEvent(ctx, 'browser:notice', 'This page answers a form and can’t be reloaded. Go back and send the form again.'); return }
  const pick = await ask.choose(ctx, wc, { bar: 'Reload', title: 'Send the form again?', detail: 'This page answers a form you sent. Reloading sends the same information again, which could repeat an order or a message.', buttons: ['Send again', 'Cancel'] })
  if (pick !== 0 || wc.isDestroyed() || tab.posted !== sent) return
  tab.pendingIndex = tab.index
  await wc.loadURL(sent.url, { postData: sent.data, extraHeaders: sent.type ? `Content-Type: ${sent.type}` : undefined }).catch(() => undefined)
}

/** A typed website address. Words that would be searched for are refused. */
function websiteAddress(raw) {
  let found = null
  try { found = resolveAddressWithIntent(String(raw ?? '').slice(0, 4096)) } catch { /* Refused below. */ }
  const url = found?.intent === 'website' ? safeHttpUrl(found.url) : null
  if (!url) throw new Error('Enter a website address, such as example.com.')
  return url
}

async function readerToggle(ctx) {
  try { await calm.readerCommand(ctx, activeTab(ctx), { action: 'toggle' }) } catch (error) { sendEvent(ctx, 'browser:notice', error.message) }
}

/** Is LEVI the browser Windows opens links with? Only the person can change that, in Windows' settings. */
async function defaultBrowser(action) {
  if (action === 'open' && process.platform === 'win32') await shell.openExternal('ms-settings:defaultapps?registeredAppUser=LEVI%20Browser')
  else if (action === 'open') for (const scheme of ['http', 'https']) app.setAsDefaultProtocolClient(scheme)
  const found = await app.getApplicationInfoForProtocol('https://').catch(() => null)
  return { isDefault: Boolean(found?.path) && resolve(found.path).toLowerCase() === resolve(process.execPath).toLowerCase(), current: found?.name ?? null }
}

const saveSettings = () => writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
async function setPreference(key, value) {
  if (key === 'sleepMinutes' && sleepChoices.includes(value)) appSettings.sleepMinutes = value
  else if (key === 'tidyHours' && tidyChoices.includes(value)) appSettings.tidyHours = value
  else if (['floatOnSwitch', 'blockScams', 'blockAdult', 'gestures', 'autoGroup', 'verticalTabs', 'showUsage'].includes(key) && typeof value === 'boolean') appSettings[key] = value
  else throw new Error('Unknown setting.')
  if (key === 'blockAdult') void refreshAdultSites().catch(() => undefined)
  if (key === 'blockScams') void refreshScamSites().catch(() => undefined)
  await saveSettings()
  if (key === 'verticalTabs') for (const ctx of contexts) if (ctx.profileId) { updatePageBounds(ctx); emitTabs(ctx) }
  if (key === 'showUsage') usage.settle()
  broadcast('browser:privacy-changed', {})
}

async function mayAllowAdult(ctx) {
  if (await helloReady()) return await helloAsk('LEVI Browser: stop blocking adult sites')
  return await ask.choose(ctx, null, { bar: 'Adult sites', icon: 'privacy', danger: true, title: 'Stop blocking adult sites?', detail: 'This is for every Space on this PC.', buttons: ['Stop blocking', 'Keep blocking'] }) === 0
}

/** Actions of the command bar that only the main process can do. */
async function runAction(ctx, action) {
  const tab = activeTab(ctx), wc = tab?.view.webContents, live = Boolean(tab?.currentUrl) && !tab.error
  const key = (name, extra = {}) => pageKey(ctx, { type: 'keyDown', key: name, control: true, meta: false, shift: false, alt: false, ...extra })
  switch (action) {
    case 'reopen-tab': if (ctx.closedTabs.length) key('t', { shift: true }); else sendEvent(ctx, 'browser:notice', 'No closed tab to bring back.'); return
    case 'duplicate-tab': if (shownAddress(tabAddress(tab))) await createTab(ctx, tabAddress(tab)); return
    case 'sleep-others': await sleepTabs(ctx, ctx.tabs.filter(item => Boolean(item.currentUrl) && !item.sleeping && !isShown(ctx, item))); return
    case 'print': if (live) wc.print(); return
    case 'zoom-in': key('+'); return
    case 'zoom-out': key('-'); return
    case 'zoom-reset': key('0'); return
    case 'full-screen': ctx.win.setFullScreen(!ctx.win.isFullScreen()); return
    case 'copy-address': if (tabAddress(tab)) { clipboard.writeText(tabAddress(tab)); sendEvent(ctx, 'browser:notice', 'Page address copied.') } return
    case 'ai-chat': ai.openMini(ctx, true); return
    case 'ai-summary': await ai.askInMini(ctx, { action: 'summary' }); return
    case 'side-panel-add': await views.addSite(ctx, { url: tab?.currentUrl, name: tab?.title, icon: tab?.favicon }); return
    default: throw new Error('Unknown action.')
  }
}

async function editBookmark(ctx, args) {
  const from = inputString(args.url, 'Bookmark address'), url = websiteAddress(args.newUrl ?? from)
  const list = await readBookmarks(ctx), mark = list.find(row => row.url === from)
  if (!mark) throw new Error('That bookmark no longer exists.')
  if (url !== from && list.some(row => row.url === url)) throw new Error('That address is already bookmarked.')
  if (url !== from) delete mark.favicon
  mark.url = url; mark.title = inputString(args.title, 'Bookmark name', 2000).trim().slice(0, 300)
  if (!ctx.private) await writeJsonAtomic(bookmarksFile(ctx.profileId), list)
  bookmarksChanged(ctx)
  return { url: mark.url, title: mark.title }
}
/** Every window of the Space shows the same bookmarks; a private one keeps its own copy. */
function bookmarksChanged(ctx) {
  for (const item of contexts) if (item === ctx || (!ctx.private && !item.private && item.profileId === ctx.profileId)) sendEvent(item, 'browser:bookmarks-changed', {})
}

async function setJavascriptForContext(ctx, tab) {
  if (tab.sleeping) return // Waking applies the rule.
  const enabled = effectiveJavascript(ctx, tab.currentUrl)
  if (enabled === tab.javascriptEnabled) return
  const current = tab.currentUrl
  await replaceTabView(ctx, tab, enabled)
  if (current) {
    await navigateTab(ctx, tab, current)
  }
}

async function saveProfiles() { await writeJsonAtomic(profilesFile, profiles); broadcast('browser:profiles-changed', profiles); void prompts.spacesChanged() }

async function readProfileData(file, label, fallback) {
  let text
  try { text = await readFile(file, 'utf8') }
  catch (error) { if (error?.code === 'ENOENT') return fallback; throw new Error(`Could not read ${label}; the Space was left in place.`, { cause: error }) }
  try { return JSON.parse(text) }
  catch (error) { throw new Error(`${label} is damaged; the Space was left in place.`, { cause: error }) }
}

function mergeRows(first, second, keyOf, max = Infinity) {
  const rows = [], seen = new Set()
  for (const row of [...first, ...second]) {
    const key = keyOf(row)
    if (key === null || seen.has(key)) continue
    seen.add(key); rows.push(row)
  }
  return rows.slice(0, max)
}
const rowUrl = row => typeof row === 'string' ? row : typeof row?.url === 'string' ? row.url : null

async function transferProfileRecords(sourceId, targetId) {
  const targetDir = pathForProfile(targetId)
  const read = async (id, name, fallback) => readProfileData(join(pathForProfile(id), name), name, fallback)
  const [sourceHistory, targetHistory, sourceMarks, targetMarks, sourceSession, targetSession, sourcePrivacy, targetPrivacy,
    sourceChats, targetChats, sourceTidy, targetTidy, sourcePanel, targetPanel, sourceDownloads, targetDownloads] = await Promise.all([
    read(sourceId, 'history.json', []), read(targetId, 'history.json', []),
    read(sourceId, 'bookmarks.json', []), read(targetId, 'bookmarks.json', []),
    read(sourceId, 'last-session.json', []), read(targetId, 'last-session.json', []),
    read(sourceId, 'privacy.json', defaultPrivacy()), read(targetId, 'privacy.json', defaultPrivacy()),
    read(sourceId, 'ai-chats.json', []), read(targetId, 'ai-chats.json', []),
    read(sourceId, 'tidied-tabs.json', []), read(targetId, 'tidied-tabs.json', []),
    read(sourceId, 'side-panel.json', null), read(targetId, 'side-panel.json', null),
    read(sourceId, 'downloads.json', []), read(targetId, 'downloads.json', []),
  ])
  for (const [label, value] of [['history', sourceHistory], ['history', targetHistory], ['bookmarks', sourceMarks], ['bookmarks', targetMarks],
    ['saved tabs', sourceSession], ['saved tabs', targetSession], ['AI chats', sourceChats], ['AI chats', targetChats],
    ['tidied tabs', sourceTidy], ['tidied tabs', targetTidy], ['downloads', sourceDownloads], ['downloads', targetDownloads]]) {
    if (!Array.isArray(value)) throw new Error(`The ${label} data could not be combined; the Space was left in place.`)
  }
  if (!sourcePrivacy || typeof sourcePrivacy !== 'object' || Array.isArray(sourcePrivacy) || !targetPrivacy || typeof targetPrivacy !== 'object' || Array.isArray(targetPrivacy)) throw new Error('Privacy settings could not be combined; the Space was left in place.')
  if (sourcePanel !== null && (typeof sourcePanel !== 'object' || Array.isArray(sourcePanel)) || targetPanel !== null && (typeof targetPanel !== 'object' || Array.isArray(targetPanel))) throw new Error('Side panel data could not be combined; the Space was left in place.')

  const histories = mergeRows(sourceHistory, targetHistory, row => row?.url ? `${row.url}\n${row.visitedAt ?? ''}` : null, 5000)
  const bookmarks = mergeBookmarks(targetMarks, sourceMarks, epochSeconds()).list
  const sessions = mergeRows(organiser.readRows([...sourceSession, ...targetSession]), [], rowUrl, 100)
  const tidy = mergeRows(sourceTidy, targetTidy, row => rowUrl(row), 500)
  const chats = mergeRows([...targetChats, ...sourceChats], [], row => row?.id ?? null).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const downloads = mergeRows([...targetDownloads, ...sourceDownloads], [], row => row?.id ?? null, 300)
  const sourceSites = sourcePrivacy.sites && typeof sourcePrivacy.sites === 'object' ? sourcePrivacy.sites : {}
  const targetSites = targetPrivacy.sites && typeof targetPrivacy.sites === 'object' ? targetPrivacy.sites : {}
  const privacy = { ...sourcePrivacy, ...targetPrivacy, settings: { ...(sourcePrivacy.settings ?? {}), ...(targetPrivacy.settings ?? {}) }, sites: { ...sourceSites, ...targetSites } }
  const sourcePanelSites = Array.isArray(sourcePanel?.sites) ? sourcePanel.sites : []
  const targetPanelSites = Array.isArray(targetPanel?.sites) ? targetPanel.sites : []
  const panelSites = mergeRows([...targetPanelSites, ...sourcePanelSites], [], row => row?.url ?? null, 30)
  const panel = sourcePanel || targetPanel ? {
    ...(sourcePanel ?? {}), ...(targetPanel ?? {}), sites: panelSites,
    current: targetPanel?.current && panelSites.some(item => item.id === targetPanel.current) ? targetPanel.current
      : sourcePanel?.current && panelSites.some(item => item.id === sourcePanel.current) ? sourcePanel.current : null,
  } : null

  // Each write is idempotent; if a later operation fails the source remains available for retry.
  await Promise.all([
    writeJsonAtomic(join(targetDir, 'history.json'), histories), writeJsonAtomic(join(targetDir, 'bookmarks.json'), bookmarks),
    writeJsonAtomic(join(targetDir, 'last-session.json'), sessions), writeJsonAtomic(join(targetDir, 'privacy.json'), privacy),
    writeJsonAtomic(join(targetDir, 'ai-chats.json'), chats), writeJsonAtomic(join(targetDir, 'tidied-tabs.json'), tidy),
    ...(panel ? [writeJsonAtomic(join(targetDir, 'side-panel.json'), panel)] : []),
    writeJsonAtomic(join(targetDir, 'downloads.json'), downloads),
  ])
  await passwords.transferSpace(sourceId, targetId)
}

async function copySpaceCookies(cookies, targetSession) {
  for (const cookie of cookies) {
    const domain = String(cookie.domain ?? '').replace(/^\./, '')
    if (!domain) continue
    const url = `${cookie.secure ? 'https' : 'http'}://${domain}${cookie.path || '/'}`
    const details = { url, name: cookie.name, value: cookie.value, path: cookie.path || '/', secure: cookie.secure, httpOnly: cookie.httpOnly, ...(String(cookie.domain ?? '').startsWith('.') ? { domain: cookie.domain } : {}), ...(cookie.sameSite && cookie.sameSite !== 'unspecified' ? { sameSite: cookie.sameSite } : {}), ...(Number.isFinite(cookie.expirationDate) ? { expirationDate: cookie.expirationDate } : {}) }
    await targetSession.cookies.set(details)
  }
}

async function stopProfileDownloads(profileIds) {
  const active = [...activeDownloads.values()].filter(item => profileIds.includes(item.ctx.profileId))
  await Promise.all(active.map(({ item }) => new Promise(resolveDone => {
    let finished = false
    const done = () => { if (finished) return; finished = true; clearTimeout(timer); resolveDone() }
    const timer = setTimeout(done, 5000)
    item.once('done', done)
    try { item.cancel() } catch { done() }
  })))
}

async function eraseTrackedDownloads(profileId) {
  const rows = await readProfileData(downloadsFile(profileId), 'download list', [])
  if (!Array.isArray(rows)) throw new Error('The download list is damaged; the Space was left in place.')
  const root = await realpath(appSettings.downloadDirectory).catch(() => null)
  if (!root) return 0
  let removed = 0
  const paths = [...new Set(rows.map(entry => entry?.path).filter(file => typeof file === 'string' && file))]
  for (let index = 0; index < paths.length; index += 16) {
    const results = await Promise.all(paths.slice(index, index + 16).map(async file => {
      const actual = await realpath(file).catch(() => null)
      if (!actual) return false
      const rel = relative(root, actual)
      if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) return false
      const info = await stat(actual).catch(() => null)
      if (!info?.isFile()) return false
      try { await unlink(actual); return true }
      catch (error) { if (error?.code === 'ENOENT') return false; throw error }
    }))
    removed += results.filter(Boolean).length
  }
  return removed
}

async function deleteProfile(ctx, args) {
  if (ctx.profileId || ctx.picker || ctx.passwordsFor) throw new Error('Manage Spaces from the LEVI launcher to delete a Space.')
  const sourceId = inputString(args.profileId, 'Space identifier', 80), mode = args.mode
  if (!validProfileId(sourceId) || !profileById(sourceId)) throw new Error('That Space no longer exists.')
  if (mode !== 'erase' && mode !== 'transfer') throw new Error('Choose whether to move the data or erase it.')
  if (profiles.length < 2) throw new Error('LEVI must keep at least one Space.')
  const targetId = mode === 'transfer' ? inputString(args.targetProfileId, 'Destination Space', 80) : null
  if (mode === 'transfer' && (!validProfileId(targetId) || targetId === sourceId || !profileById(targetId))) throw new Error('Choose another Space to receive the saved information.')

  const sourceSession = session.fromPartition(`persist:levi-space-${sourceId}`)
  let cookies = []
  const targetSession = mode === 'transfer' ? session.fromPartition(`persist:levi-space-${targetId}`) : null
  const affectedContexts = [...contexts].filter(item => !item.closed && (item.profileId === sourceId || (targetId && item.profileId === targetId)))
  const openBefore = new Set(affectedContexts.map(item => item.profileId))
  const affectedIds = affectedContexts.map(item => item.id)
  let downloadsRemoved = 0
  if (deletingProfiles.size) throw new Error('Another Space is being deleted.')
  deletingProfiles.add(sourceId)
  try {
    await removals.prepare(sourceId)
    await stopProfileDownloads([sourceId, ...(targetId ? [targetId] : [])])
    if (mode === 'transfer') cookies = await sourceSession.cookies.get({})
    // Keep enough state to restore the Space if any later cleanup step fails.
    for (const item of affectedContexts) if (!item.private && !item.closed) await saveLastSession(item)
    const closing = affectedContexts.filter(item => !item.closed)
    await Promise.all(closing.map(ctx => new Promise(resolveClosed => {
      if (ctx.win.isDestroyed()) { resolveClosed(); return }
      ctx.win.once('closed', resolveClosed); ctx.win.close()
    })))
    for (const extension of sourceSession.extensions.getAllExtensions()) sourceSession.extensions.removeExtension(extension.id)
    await Promise.all([...pendingDisposals]); await filesSaved()
    // A live Microsoft Edge companion may still hold its profile files open.
    // Done first, so that a failure here leaves the Space's information untouched.
    await forgetEdgeWindow(pathForProfile(sourceId))
    if (mode === 'transfer') {
      await copySpaceCookies(cookies, targetSession)
      await transferProfileRecords(sourceId, targetId)
      await prompts.changeSpace(sourceId, targetId)
      await organiser.changeSpace(sourceId, targetId)
    } else {
      await prompts.changeSpace(sourceId)
      await organiser.changeSpace(sourceId)
    }
    if (mode === 'erase') downloadsRemoved = await eraseTrackedDownloads(sourceId)
    // The queued folder removal owns Chromium's full cache/site-data cleanup. Waiting for
    // clearStorageData and clearCache here duplicates that work and can stall on Windows locks.
    await removals.queue(sourceId, async () => {
      const remaining = profiles.filter(item => item.id !== sourceId)
      await writeJsonAtomic(profilesFile, remaining)
      profiles = remaining
    })
    broadcast('browser:profiles-changed', profiles)
    void prompts.spacesChanged()
    appSettings.windows = { ...appSettings.windows }; delete appSettings.windows[sourceId]
    if (appSettings.lastSpace === sourceId) appSettings.lastSpace = targetId
    launchQueue.delete(sourceId); requestLogs.delete(sourceId)
    for (const key of [...permissionOnce]) if (affectedIds.some(id => key.startsWith(`${id}|`))) permissionOnce.delete(key)
    for (const key of [...allowOnce.keys()]) if (affectedIds.some(id => key.startsWith(`${id}|`))) allowOnce.delete(key)
    passwords.forgetSpace(sourceId)
    await saveSettings().catch(error => console.error('[LEVI] window settings:', error.message))
    if (targetId && openBefore.has(targetId)) await openProfile(targetId).catch(error => console.error('[LEVI] destination Space could not be reopened:', error?.message))
    return { removed: sourceId, transferred: mode === 'transfer', downloadsRemoved }
  } catch (error) {
    deletingProfiles.delete(sourceId)
    // Restore any windows that were open before an unsuccessful attempt.
    for (const id of openBefore) if (profileById(id)) await openProfile(id).catch(() => undefined)
    throw error
  } finally {
    deletingProfiles.delete(sourceId)
  }
}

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
    siteName: safeHost(host) ? siteOf(`https://${host}`) : '',
    clearsOnClose: safeHost(host) && clearsOnClose(owner, siteOf(`https://${host}`)),
    blockAdult: appSettings.blockAdult, adultSites: adultHosts.size, gestures: appSettings.gestures,
    blockScams: appSettings.blockScams, scamUpdatedAt: appSettings.scamUpdatedAt ?? null, scamSites: scamHosts.size,
    sleepMinutes: appSettings.sleepMinutes, floatOnSwitch: appSettings.floatOnSwitch,
    tidyHours: appSettings.tidyHours, autoGroup: appSettings.autoGroup, verticalTabs: appSettings.verticalTabs, showUsage: appSettings.showUsage,
  }
}

async function applyGlobalPrivacy(ctx, key, value) {
  const owner = needProfile(ctx, ctx.profileId)
  const booleans = new Set(['blockTrackers', 'blockThirdPartyCookies', 'blockPopups', 'javascriptEnabled', 'answerBanners'])
  if (!booleans.has(key) || typeof value !== 'boolean') throw new Error('Unknown privacy setting.')
  owner.privacy.settings[key] = value
  if (!owner.private) await savePrivacy(owner.profileId, owner.privacy)
  if (key === 'javascriptEnabled') for (const tab of allPages(owner)) await setJavascriptForContext(owner, tab)
  broadcast('browser:privacy-changed', { profileId: owner.profileId })
  return privacySnapshot(owner, { profileId: owner.profileId })
}

async function setSiteRule(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const host = hostKey(inputString(args.host ?? currentUrl(owner) ?? '', 'Website', 4096))
  if (!safeHost(host)) throw new Error('A valid website is required for a site rule.')
  const site = getSiteSettings(owner.privacy, host)
  const { kind } = args
  if (['javascript', 'popups', 'thirdPartyCookies', 'neverSleep', 'clearOnClose', 'answerBanners', 'ads'].includes(kind)) {
    if (typeof args.value !== 'boolean') throw new Error('A boolean site rule is required.')
    if (kind === 'javascript') site.javascriptEnabled = args.value
    if (kind === 'popups') site.popups = args.value
    if (kind === 'ads') site.ads = args.value
    if (kind === 'neverSleep') site.neverSleep = args.value
    if (kind === 'answerBanners') site.answerBanners = args.value
    if (kind === 'clearOnClose') site.clearOnClose = args.value
    if (kind === 'thirdPartyCookies') site.thirdPartyCookies = args.value
    if (kind === 'javascript') for (const tab of allPages(owner).filter(item => hostKey(item.currentUrl ?? '') === host)) await setJavascriptForContext(owner, tab)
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

/* ---------- Bookmarks from another browser ---------- */
const importFound = new WeakMap()
async function importCommand(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  if (owner.private) throw new Error('A private window keeps nothing. Import bookmarks in a normal window.')
  const add = async marks => {
    const { list, added } = mergeBookmarks(await readBookmarks(owner), marks, epochSeconds())
    if (added) { await writeJsonAtomic(bookmarksFile(owner.profileId), list); bookmarksChanged(owner) }
    return { added, known: marks.length - added }
  }
  switch (args.action) {
    case 'sources': {
      const sources = process.env.LOCALAPPDATA ? await bookmarkSources(process.env.LOCALAPPDATA) : []
      importFound.set(owner, sources)
      return sources.map(({ id, name, person, marks }) => ({ id, name, person, count: marks.length }))
    }
    case 'add': {
      const source = importFound.get(owner)?.find(item => item.id === args.id)
      if (!source) throw new Error('Choose the browser again.')
      return await add(source.marks)
    }
    case 'file': {
      const { canceled, filePaths } = await dialog.showOpenDialog(owner.win, { title: 'Choose a bookmarks file', properties: ['openFile'], filters: [{ name: 'Bookmarks', extensions: ['html', 'htm'] }] })
      if (canceled || !filePaths[0]) return null
      const marks = readBookmarkFile(await readFile(filePaths[0], 'utf8'))
      if (!marks.length) throw new Error('LEVI found no bookmarks in that file.')
      return await add(marks)
    }
    case 'export': {
      const { canceled, filePath } = await dialog.showSaveDialog(owner.win, { defaultPath: 'LEVI bookmarks.html', filters: [{ name: 'Bookmarks', extensions: ['html'] }] })
      if (canceled || !filePath) return null
      const marks = await readBookmarks(owner)
      await writeFile(filePath, writeBookmarkFile(marks), 'utf8')
      return { saved: marks.length }
    }
    default: throw new Error('Unknown action.')
  }
}

/* ---------- New versions ---------- */
let updates
// Only the installed app can replace itself; a copy unpacked from a zip has no uninstaller beside it.
const canUpdate = () => process.platform === 'win32' && app.isPackaged && existsSync(join(dirname(process.execPath), 'Uninstall LEVI Browser.exe'))
const updateState = () => ({ ...updates.state(), auto: appSettings.autoUpdate, possible: canUpdate() })
function startUpdates() {
  updates = createUpdates({
    folder: join(dataRoot, 'updates'), current: app.getVersion(), fetch, page: releasePage,
    changed: ({ phase, version }) => {
      broadcast('browser:update', updateState())
      if (phase === 'ready') for (const ctx of contexts) if (ctx.profileId) sendEvent(ctx, 'browser:notice', `LEVI ${version} is ready. It is put in place when you close LEVI.`)
    },
  })
}
async function updateCommand(args) {
  if (args.action === 'look') { if (!canUpdate()) throw new Error('This copy of LEVI was not installed, so it can’t update itself.'); await updates.look(true) }
  if (args.action === 'auto' && typeof args.value === 'boolean') { appSettings.autoUpdate = args.value; await saveSettings(); broadcast('browser:update', updateState()) }
  if (args.action === 'restart' && updates.isReady()) { restartAfter = true; app.quit() }
  return updateState()
}

async function clearBrowsingData(ctx, args) {
  const owner = needProfile(ctx, args.profileId)
  const categories = new Set(ensureArray(args.categories))
  const supported = new Set(['cookies', 'cache', 'siteData', 'history', 'downloads', 'aiChats'])
  for (const category of categories) if (!supported.has(category)) throw new Error('Unknown browsing-data category.')
  if (categories.has('cookies')) await owner.session.clearStorageData({ storages: ['cookies'] })
  if ((categories.has('cookies') || categories.has('siteData')) && !owner.private) await forgetEdgeWindow(pathForProfile(owner.profileId))
  if (categories.has('cache')) await owner.session.clearCache()
  if (categories.has('siteData')) await owner.session.clearStorageData({ storages: ['filesystem', 'indexdb', 'localstorage', 'shadercache', 'serviceworkers', 'cachestorage'] })
  if (categories.has('history') && !owner.private) {
    await writeJsonAtomic(historyFile(owner.profileId), [])
    await forgetSession(owner); await writeJsonAtomic(tidyFile(owner.profileId), [])
  }
  if (categories.has('downloads') && !owner.private) {
    for (const item of activeDownloads.values()) if (item.ctx.id === owner.id || (!owner.private && item.ctx.profileId === owner.profileId)) item.item.cancel()
    await writeJsonAtomic(downloadsFile(owner.profileId), [])
  }
  if (categories.has('aiChats')) await ai.clearChats(owner)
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
    if (ctx.question && command !== 'browser_ask') throw new Error('This window only asks one question.')
    if (ctx.passwordsFor && !['passwords', 'list_profiles'].includes(command)) throw new Error('This window only shows passwords.')
    switch (command) {
      case 'browser_ask': return ask.command(ctx, args)
      case 'passwords': needProfile(ctx, args.profileId); return await passwords.command(ctx, args)
      case 'space_tools': return await spaceTools(ctx, args)
      case 'list_profiles': return profiles.map(profile => ({ ...profile, open: Boolean(regularWindows.get(profile.id) && !regularWindows.get(profile.id).win.isDestroyed()) }))
      case 'profile_directory': {
        const id = inputString(args.profileId, 'Space identifier', 80)
        if (ctx.profileId && ctx.profileId !== id) throw new Error('This window cannot inspect another Space directory.')
        if (!profileById(id)) throw new Error('Unknown Space.')
        return pathForProfile(id)
      }
      case 'profile_open_folder': {
        const id = inputString(args.profileId, 'Space identifier', 80)
        if (ctx.profileId && ctx.profileId !== id) throw new Error('This window cannot open another Space folder.')
        if (!profileById(id)) throw new Error('Unknown Space.')
        await verifySpace(id); return shell.openPath(pathForProfile(id))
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
        if (deletingProfiles.size) throw new Error('Wait for Space deletion to finish.')
        const name = inputString(args.name, 'Space name', 40).trim()
        const avatar = inputString(args.avatar, 'Initial', 3).trim()
        const accent = inputString(args.accent, 'Colour', 7).toUpperCase()
        if (!name || !avatar || !/^#[0-9A-F]{6}$/.test(accent)) throw new Error('Enter a name, an initial and a valid colour.')
        if (profiles.some(profile => profile.name.toLowerCase() === name.toLowerCase())) throw new Error('A Space with that name already exists.')
        const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'space'
        let id = removals.has(baseId) ? `${baseId}-${randomUUID().slice(0, 6)}` : baseId
        while (profiles.some(profile => profile.id === id) || removals.has(id) || existsSync(pathForProfile(id)) || existsSync(join(dataRoot, 'session-data', 'Partitions', 'levi-space-' + id))) id = `${baseId}-${randomUUID().slice(0, 6)}`
        const profile = { id, name, avatar, accent }
        profiles.push(profile); await mkdir(pathForProfile(id), { recursive: true }); await saveProfiles()
        return profile
      }
      case 'update_profile': {
        if (deletingProfiles.size) throw new Error('Wait for Space deletion to finish.')
        const id = inputString(args.profileId, 'Space identifier', 80)
        if (ctx.profileId && ctx.profileId !== id) throw new Error('This window cannot change another Space.')
        await verifySpace(id)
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
      case 'delete_profile':
        await verifySpace(args.profileId)
        if (args.mode === 'transfer') await verifySpace(args.targetProfileId)
        return await deleteProfile(ctx, args)
      case 'show_profile_manager': {
        showLauncher()
        return null
      }
      case 'browser_tabs_state': {
        const owner = needProfile(ctx, args.profileId)
        owner.sentLayout = null; updatePageBounds(owner) // A new toolbar page needs the layout once.
        return tabsState(owner)
      }
      case 'browser_state': return navState(activeTab(needProfile(ctx, args.profileId)))
      case 'browser_new_tab': return await createTab(needProfile(ctx, args.profileId))
      case 'browser_select_tab': return await selectTab(needProfile(ctx, args.profileId), inputString(args.tabId, 'Tab identifier', 80))
      case 'browser_close_tab': return await closeTab(needProfile(ctx, args.profileId), inputString(args.tabId, 'Tab identifier', 80))
      case 'browser_navigate': return await navigateCommand(ctx, args)
      case 'browser_back': return await moveHistory(ctx, args.profileId, args.tabId, -1)
      case 'browser_forward': return await moveHistory(ctx, args.profileId, args.tabId, 1)
      case 'browser_bookmark_bar': {
        const owner = needProfile(ctx, args.profileId)
        owner.bookmarkHeight = Number.isInteger(args.height) ? Math.max(40, Math.min(160, args.height)) : 42
        updatePageBounds(owner)
        return null
      }
      case 'browser_tor': {
        const owner = needProfile(ctx,args.profileId)
        if (process.platform === 'win32') {
          const choice = await dialog.showOpenDialog(owner.win, {
            title: 'Launch your installed Tor Browser • select Browser/firefox.exe',
            defaultPath: join(app.getPath('desktop'),'Tor Browser','Browser','firefox.exe'),
            buttonLabel: 'Launch Tor Browser', properties: ['openFile'], filters: [{ name:'Tor Browser', extensions:['exe'] }]
          })
          if (choice.canceled) return null
          const path = choice.filePaths[0]
          if (basename(path).toLowerCase() !== 'firefox.exe' || !(await lstat(join(dirname(path),'TorBrowser','Tor','tor.exe')).catch(() => null))?.isFile()) throw new Error('Choose firefox.exe inside the installed Tor Browser folder.')
          const error = await shell.openPath(path)
          if (error) throw new Error(error)
        } else await createTab(owner, 'https://www.torproject.org/download/')
        return null
      }
      case 'browser_devtools': {
        const tab = activeTab(needProfile(ctx, args.profileId))
        if (!tab?.view || !/^https?:/.test(tab.view.webContents.getURL())) throw new Error('Open a website first.')
        tab.view.webContents.openDevTools({ mode: 'detach' })
        return null
      }
      case 'browser_reload': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (!tab) throw new Error('The tab is closed.')
        await reloadTab(owner, tab)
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
      case 'browser_home': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (!tab) throw new Error('The tab is closed.')
        await showLeviPage(owner, tab)
        return null
      }
      case 'browser_scam_choice': {
        const owner = needProfile(ctx, args.profileId), tab = activeTab(owner)
        if (!tab?.scam || !tab.failedUrl) return null
        if (args.open === true && tab.scam.adult) return null
        if (args.open === true) { owner.scamAllowed.add(tab.scam.host); await navigateTab(owner, tab, tab.failedUrl, tab.index) }
        else if (tab.index > 0) await moveHistory(owner, owner.profileId, tab.id, -1)
        else await showLeviPage(owner, tab)
        return null
      }
      case 'privacy_update_scams': await refreshScamSites(true); return { scamUpdatedAt: appSettings.scamUpdatedAt, scamSites: scamHosts.size }
      case 'ai_status': case 'ai_save': case 'ai_models': case 'ai_chats': case 'ai_chat': case 'ai_ask': case 'ai_ask_mini': case 'ai_stop': case 'ai_retry':
      case 'ai_delete': case 'ai_screen': case 'ai_tabs': case 'ai_mini': case 'ai_drag': case 'ai_page': case 'ai_link': case 'ai_copy': case 'ai_button':
        return await ai.command(needProfile(ctx, args.profileId), command, args)
      case 'browser_find': {
        const owner = needProfile(ctx, args.profileId), tab = activeTab(owner), text = inputString(args.text, 'Search text', 500)
        if (!tab?.currentUrl) return null
        // Electron's findNext starts a new search when true and steps through matches when false.
        if (text) tab.view.webContents.findInPage(text, { forward: args.forward !== false, findNext: Boolean(args.fresh) })
        else tab.view.webContents.stopFindInPage('clearSelection')
        return null
      }
      case 'browser_find_bar': {
        const owner = needProfile(ctx, args.profileId), tab = activeTab(owner)
        if (args.open && owner.peek) sendEvent(owner, 'browser:notice', 'Keep the preview as a tab to search in it.')
        owner.findOpen = Boolean(args.open) && Boolean(tab?.currentUrl) && !tab.error && !owner.peek
        updatePageBounds(owner)
        if (owner.findOpen) owner.win.webContents.focus() // Typing goes to the bar, not the page.
        else if (!args.open) { tab?.view.webContents?.stopFindInPage('keepSelection'); if (args.focusPage) focusPage(owner) }
        return owner.findOpen
      }
      case 'browser_float_video': {
        const owner = needProfile(ctx, args.profileId), tab = activeTab(owner)
        if (tab) await floatVideo(owner, tab)
        return null
      }
      case 'browser_tab_menu': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (tab) showTabMenu(owner, tab)
        return null
      }
      case 'browser_mute_tab': {
        const owner = needProfile(ctx, args.profileId), tab = owner.tabs.find(item => item.id === args.tabId)
        if (tab) muteTab(owner, tab)
        return null
      }
      case 'browser_set_preference': {
        needProfile(ctx, args.profileId)
        if (args.key === 'blockAdult' && args.value === false && appSettings.blockAdult && !await mayAllowAdult(ctx)) return null
        await setPreference(args.key, args.value)
        return null
      }
      case 'privacy_clear_site': return await clearSite(needProfile(ctx, args.profileId), hostKey(inputString(args.host, 'Website', 300)))
      case 'browser_set_overlay': {
        const owner = needProfile(ctx, args.profileId)
        return await setPageOverlay(owner, Boolean(args.open))
      }
      case 'browser_history': {
        const owner = needProfile(ctx, args.profileId), query = String(args.query ?? '').toLowerCase()
        const rows = owner.private ? [] : await readJson(historyFile(owner.profileId), [])
        return (Array.isArray(rows) ? [...rows].reverse() : []).filter(row => !query || `${row.url} ${row.title}`.toLowerCase().includes(query)).slice(0, 500)
      }
      case 'browser_clear_history': {
        const owner = needProfile(ctx, args.profileId)
        if (!owner.private) { await forgetSession(owner); for (const file of [historyFile, tidyFile]) await writeJsonAtomic(file(owner.profileId), []) }
        return null
      }
      case 'browser_bookmarks': {
        const owner = needProfile(ctx, args.profileId)
        return [...await readBookmarks(owner)].reverse()
      }
      case 'browser_suggest_local': {
        const owner = needProfile(ctx, args.profileId)
        const input = inputString(args.input, 'Suggestion text', 1024)
        const template = inputString(args.searchTemplate, 'Search engine', 2048)
        const history = owner.private ? [] : await readJson(historyFile(owner.profileId), [])
        const bookmarks = await readBookmarks(owner)
        return localSuggestionRows(input, template, Array.isArray(history) ? [...history].reverse() : [], bookmarks)
      }
      case 'browser_suggest_remote': {
        const owner = needProfile(ctx, args.profileId)
        if (owner.private) return []
        return await remoteSuggestionRows(
          inputString(args.input, 'Suggestion text', 1024),
          inputString(args.searchTemplate, 'Search engine', 2048),
        )
      }
      case 'browser_toggle_bookmark': {
        const owner = needProfile(ctx, args.profileId), url = safeHttpUrl(inputString(args.url, 'Bookmark address'))
        if (!url) throw new Error('Only HTTP and HTTPS pages can be bookmarked.')
        const list = await readBookmarks(owner)
        const index = list.findIndex(row => row.url === url)
        if (index >= 0) list.splice(index, 1)
        else list.push({ url, title: String(args.title ?? '').slice(0, 300), addedAt: epochSeconds() })
        if (!owner.private) await writeJsonAtomic(bookmarksFile(owner.profileId), list)
        bookmarksChanged(owner)
        return index < 0
      }
      case 'browser_edit_bookmark': return await editBookmark(needProfile(ctx, args.profileId), args)
      case 'browser_bookmark_menu': {
        const owner = needProfile(ctx, args.profileId), mark = (await readBookmarks(owner)).find(row => row.url === args.url)
        if (!mark) return null
        const fail = error => sendEvent(owner, 'browser:notice', error.message)
        Menu.buildFromTemplate([
          { label: 'Edit name or address…', click: () => sendEvent(owner, 'browser:edit-bookmark', { url: mark.url, title: mark.title }) },
          { type: 'separator' },
          { label: 'Open in new tab', click: () => void createTab(owner, mark.url) },
          { label: 'Preview', click: () => void views.openPeek(owner, mark.url) },
          { label: 'Add to side panel', click: () => void views.addSite(owner, { url: mark.url, name: mark.title }).catch(fail) },
        ]).popup({ window: owner.win })
        return null
      }
      case 'browser_split': return await views.split(needProfile(ctx, args.profileId), args)
      case 'browser_peek': return await views.peekCommand(needProfile(ctx, args.profileId), args)
      case 'browser_panel': return await views.panelCommand(needProfile(ctx, args.profileId), args)
      case 'browser_run': await runAction(needProfile(ctx, args.profileId), args.action); return null
      case 'browser_is_bookmarked': {
        const owner = needProfile(ctx, args.profileId), rows = await readBookmarks(owner)
        return rows.some(row => row.url === args.url)
      }
      case 'browser_last_session': {
        const owner = needProfile(ctx, args.profileId); return owner.private ? [] : organiser.readRows(await previousSession(owner)).map(row => row.url)
      }
      case 'browser_restore': {
        const owner = needProfile(ctx, args.profileId)
        if (!owner.private) { const rows = await previousSession(owner); owner.previous = Promise.resolve([]); organiser.restore(owner, rows) }
        return null
      }
      case 'browser_group': return await organiser.groupCommand(needProfile(ctx, args.profileId), args)
      case 'browser_tidied': return await organiser.tidiedCommand(needProfile(ctx, args.profileId), args)
      case 'browser_rules': return await organiser.rulesCommand(ctx, args)
      case 'browser_pick': return await organiser.pickCommand(ctx, args)
      case 'browser_import': return await importCommand(ctx, args)
      case 'browser_update': return await updateCommand(args)
      case 'browser_usage': if (ctx.profileId) needProfile(ctx, args.profileId); return await usage.command(ctx, args)
      case 'browser_extensions_list': {
        const owner = needProfile(ctx, args.profileId)
        if (owner.private) return []
        return extensionRowsFor(owner, await readExtensionRegistry(owner.profileId))
      }
      case 'browser_extensions_choose': return await chooseExtensionFolder(needProfile(ctx, args.profileId), args.fromChrome === true, args.chromeId)
      case 'browser_extensions_cancel': return await discardExtensionCandidate(needProfile(ctx, args.profileId), args.token)
      case 'browser_extensions_install': return await installExtensionCandidate(needProfile(ctx, args.profileId), args.token)
      case 'browser_extensions_toggle': return await setExtensionEnabled(needProfile(ctx, args.profileId), args.id, args.enabled === true)
      case 'browser_extensions_remove': return await removeExtension(needProfile(ctx, args.profileId), args.id)
      case 'browser_prompts': return await prompts.command(needProfile(ctx, args.profileId), args)
      case 'browser_google': { const owner = needProfile(ctx, args.profileId); await edgeWindow(owner, 'https://www.google.com/'); return null }
      case 'browser_default': return await defaultBrowser(args.action)
      case 'browser_calm': { const owner = needProfile(ctx, args.profileId); return await calm.command(owner, activeTab(owner), args) }
      case 'browser_reader': { const owner = needProfile(ctx, args.profileId); return await calm.readerCommand(owner, activeTab(owner), args) }
      case 'browser_look': {
        const owner = needProfile(ctx, args.profileId), site = cleanHost(activeTab(owner)?.currentUrl ?? '')
        if (!safeHost(site)) throw new Error('Open a website first.')
        getSiteSettings(owner.privacy, site).look = looks.includes(args.look) ? args.look : null
        if (!owner.private) await savePrivacy(owner.profileId, owner.privacy)
        await calm.redress(site); emitTabs(owner)
        return null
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
        const owner = needProfile(ctx, args.profileId), key = owner.private ? owner.id : owner.profileId, queued = launchQueue.get(key) ?? []
        launchQueue.delete(key); return queued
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
        const owner = needProfile(ctx, args.profileId), rows = owner.private ? owner.privateDownloads ?? [] : await readJson(downloadsFile(owner.profileId), [])
        // Anything saved as running but no longer active was cut off when LEVI closed.
        const merged = new Map((Array.isArray(rows) ? rows : []).map(row => [row.id, activeDownloads.has(row.id) || !['progressing', 'paused', 'interrupted'].includes(row.state) ? row : { ...row, state: 'stopped' }]))
        for (const [id, item] of activeDownloads) if (item.ctx.id === owner.id || (!owner.private && item.ctx.profileId === owner.profileId && !item.ctx.private)) merged.set(id, item.entry)
        return [...merged.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 300)
      }
      case 'downloads_choose_directory': {
        const result = await dialog.showOpenDialog(ctx.win, { title: 'Choose download folder', defaultPath: appSettings.downloadDirectory, properties: ['openDirectory', 'createDirectory'] })
        if (result.canceled || !result.filePaths[0]) return appSettings.downloadDirectory
        appSettings.downloadDirectory = result.filePaths[0]; await writeJsonAtomic(join(dataRoot, 'settings.json'), appSettings)
        return appSettings.downloadDirectory
      }
      case 'downloads_open': case 'downloads_show': {
        const entry = (ctx.private ? ctx.privateDownloads ?? [] : await readJson(downloadsFile(ctx.profileId), [])).find(item => item.id === args.id)
        if (!entry || entry.state !== 'completed' || !existsSync(entry.path)) throw new Error('The completed download file is unavailable.')
        if (command === 'downloads_show') { shell.showItemInFolder(entry.path); return '' }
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
  let space = null, rawUrl = null, prompt = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--space') space = argv[++i] ?? null
    else if (argv[i] === '--open') rawUrl = argv[++i] ?? null
    else if (argv[i] === '--prompt') prompt = argv[++i] ?? null
  }
  if (!validProfileId(space) || !profileById(space)) return null
  if (/^[a-z0-9-]{8,64}$/.test(prompt ?? '')) return { space, prompt }
  if (!rawUrl) return null
  try { return { space, url: resolveAddress(rawUrl) } } catch { return null }
}

function showLauncher() {
  const launcher = [...contexts].find(item => !item.profileId && !item.picker && !item.win.isDestroyed())
  if (!launcher) { createWindow(); return }
  if (launcher.win.isMinimized()) launcher.win.restore()
  launcher.win.show(); launcher.win.focus()
}

async function handleLaunchArgs(argv) {
  const request = launchRequest(argv)
  if (!request) {
    // A link clicked in another app, with LEVI as the default browser.
    const link = outsideLink(argv, safeHttpUrl) ?? argv.map(localFile).find(file => file && existsSync(fileURLToPath(file)))
    if (link) await organiser.openOutside(link)
    return Boolean(link)
  }
  if (request.prompt) {
    // LEVI Command Center names a prompt of the shared list; its text never travels on the command line.
    await prompts.openPrompt(request.space, request.prompt).catch(async error => { await openProfile(request.space); sendEvent(regularWindows.get(request.space), 'browser:notice', error.message) })
    return true
  }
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
// Pages see a stock Chrome user agent; see chromeUserAgent in core.mjs.
app.userAgentFallback = chromeUserAgent(process.versions.chrome)
app.setPath('userData', dataRootPath)
app.setPath('sessionData', join(dataRootPath, 'session-data'))
dataRoot = dataRootPath
profilesFile = join(dataRoot, 'profiles.json')

let ready
const started = new Promise(done => { ready = done })
// Before the app is ready, Chromium has to know that these addresses work like a website's.
protocol.registerSchemesAsPrivileged([{ scheme: fileScheme, privileges: { standard: true, secure: true, corsEnabled: true, stream: true } }])
// Chromium reorders the arguments a second start hands over, which parts '--space' from its name, so they travel as data too.
const instanceLock = app.requestSingleInstanceLock({ argv: process.argv.slice(1) })
if (!instanceLock) app.quit()
else app.on('second-instance', (_event, argv, _folder, sent) => {
  const given = Array.isArray(sent?.argv) && sent.argv.every(item => typeof item === 'string') ? sent.argv : argv.slice(1)
  // A link can arrive while LEVI is still starting.
  void started.then(() => handleLaunchArgs(given)).then(handled => { if (!handled) showLauncher() })
    .catch(error => console.error('[LEVI] could not open what another app sent:', error?.message))
})

let finishingQuit = false
let restartAfter = false
app.on('before-quit', event => {
  if (finishingQuit) return
  event.preventDefault(); finishingQuit = true
  void Promise.all([
    ...[...contexts].filter(ctx => ctx.profileId && !ctx.private).map(saveLastSession),
    ...pendingDisposals,
    ...[...contexts].filter(ctx => ctx.profileId && !ctx.private).map(ctx => clearSitesOnClose({ ...ctx, closed: true }, allPages(ctx))),
  ])
    .catch(error => console.error('[LEVI] closing:', error?.message))
    .then(() => filesSaved()).then(() => updates?.isReady() && (appSettings.autoUpdate || restartAfter) ? updates.install(restartAfter) : null)
    .catch(error => console.error('[LEVI] closing:', error?.message)).finally(() => app.quit())
})

// An error nothing caught would put up a box that freezes every window until it is closed.
process.on('uncaughtException', error => console.error('[LEVI] unexpected:', error?.stack ?? String(error)))

/**
 * LEVI's own downloads (lists, updates, suggestions, AI) use the page engine's network. The one
 * built into Node can throw where nothing catches it when a server hangs up at the wrong moment.
 * Their session is kept in memory only and has no cookies and nothing to do with any Space.
 */
function useEngineNetwork() {
  const own = session.fromPartition('levi-own-requests', { cache: false })
  own.setUserAgent('LEVI Browser')
  globalThis.fetch = (address, options = {}) => own.fetch(String(address), { credentials: 'omit', ...options })
}

app.whenReady().then(async () => {
  useEngineNetwork()
  if (!instanceLock) return
  app.setAppUserModelId(shellId)
  Menu.setApplicationMenu(null)
  await mkdir(dataRoot, { recursive: true })
  await initializeProfiles()
  removals = createRemovals(dataRoot)
  await removals.sweep(profiles.map(profile => profile.id)).catch(error => console.error('[LEVI] Space folders:', error?.message))
  for (const directory of [dataRoot, ...profiles.map(profile => pathForProfile(profile.id))]) await clearLeftovers(directory)
  await initializeSettings()
  if (!/^[a-f\d]{64}$/.test(appSettings.fileKey ?? '')) { appSettings.fileKey = randomBytes(32).toString('hex'); await saveSettings() }
  files = createFiles(appSettings.fileKey)
  await loadFilterEngine()
  views = createViews({
    activate, activeTab, areaOf, clearSitesOnClose, closeTab, contentOwners, covered: tab => calm.covered(tab), createTab, emitTabs, focusPage, install: installPageSecurity,
    keepStills, leaveFullscreen: leavePageFullscreen, makeTab, navigateTab, panelFile, reloadTab, sendEvent, stepTab, tabAddress, updatePageBounds, websiteAddress,
  })
  organiser = createOrganiser({
    activate, announceLaunch: id => { const ctx = regularWindows.get(id); if (ctx) sendEvent(ctx, 'browser:open-request', { profileId: id }) }, broadcast, closeTab, contexts, createTab, dataRoot, emitTabs,
    keepsAwake, makeSleepingTab: (ctx, url) => makeTab(ctx, url, null, true), openPicker: () => createWindow(null, false, null, true), openProfile, profiles: () => profiles,
    queueLaunch: (key, url) => launchQueue.set(key, [...(launchQueue.get(key) ?? []), url]), saveSettings, sendEvent, settings: () => appSettings, sleepTab, tabAddress, tidyFile, updatePageBounds, websiteAddress,
  })
  calm = createCalm({
    broadcast, contexts, emitTabs, focusPage, fontFile: look => join(rendererRoot, `look-${look}.woff2`), navigateTab, profileById, readerFile: join(rendererRoot, 'reader.js'),
    saveSettings, sendEvent, settings: () => appSettings, showLeviPage, stepTab, unfloatVideo, updatePageBounds, websiteAddress,
  })
  calm.load(); await organiser.load()
  ai = createAiPanel({
    dataRoot, preloadPath, chromeContexts, pageKey, activeTab, broadcast, focusPage, settings: () => appSettings,
    saveSettings,
    send: sendEvent, pageUrlFor: appPageUrl, chatsFile: aiChatsFile, openTab: createTab, showPage: openAiPage,
    chromeTop: ctx => chromeHeight + (ctx.bookmarkHeight ?? 42) + (ctx.findOpen ? findBarHeight : 0),
    contexts: () => [...contexts].filter(ctx => ctx.ai && !ctx.closed),
  })
  await Promise.all([
    ai.load(), loadScamSites(), loadAdultSites(),
    loadConsentRules().catch(error => console.error('[LEVI] cookie banner rules not loaded:', error?.message)),
  ])
  ask = createAsk({ contentOwners, chromeContexts, pageUrlFor: appPageUrl, preloadPath, isChromeUrl, isShown, hostKey })
  ask.start()
  usage = createUsage({
    preloadPath, pageUrlFor: appPageUrl, chromeContexts, contexts, allPages,
    enabled: () => appSettings.showUsage, metrics: () => app.getAppMetrics(), profileIds: () => profiles.map(profile => profile.id),
    foldersOf: id => [pathForProfile(id), session.fromPartition(`persist:levi-space-${id}`).storagePath].filter(Boolean),
    sendEvent,
  })
  // Tests use their own folder; only the installed app tells other LEVI apps where it is.
  const shared = process.env.LEVI_ECOSYSTEM_DIR ? resolve(process.env.LEVI_ECOSYSTEM_DIR) : process.env.LEVI_DATA_DIR ? join(dataRoot, 'ecosystem')
    : join(process.platform === 'win32' ? process.env.LOCALAPPDATA || app.getPath('appData') : app.getPath('appData'), 'LEVI', 'ecosystem')
  ecosystemFolder = shared
  installCounts(ipcMain,contentOwners,shared,()=>appSettings.countAI)
  prompts = createPrompts({
    folder: shared, share: app.isPackaged || Boolean(process.env.LEVI_ECOSYSTEM_DIR), version: app.getVersion(), executable: process.execPath,
    contexts, allPages, regularWindows, openProfile, createTab, activeTab, navigateTab, sendEvent, profiles: () => profiles, settings: () => appSettings, saveSettings,
  })
  await prompts.start()
  passwords = createPasswords({
    ask: ask.ask, choose: ask.choose, chromeContexts, contentOwners, createTab, isChromeUrl, isShown, pageUrlFor: appPageUrl, preloadPath, sendEvent, fileFor: passwordsFile,
    chromeTop: ctx => chromeHeight + (ctx.bookmarkHeight ?? 42) + (ctx.findOpen ? findBarHeight : 0), cursor: () => screen.getCursorScreenPoint(),
  })
  passwords.start(ipcMain)
  usage.settle()
  ipcMain.on('levi:prompt', (event, message) => void ask.prompt(event, message).catch(() => null).then(answer => { try { event.returnValue = answer } catch { /* The page is gone. */ } }))
  ipcMain.on('levi:permission', (event, name) => {
    const owner = contentOwners.get(event.sender.id), url = event.senderFrame?.url ?? ''
    event.returnValue = owner && /^https?:/i.test(url) ? permissionState(owner.ctx, hostKey(url), String(name)) : 'denied'
  })
  ipcMain.on('levi:gestures', event => { event.returnValue = Boolean(appSettings.gestures) })
  ipcMain.on('levi:edited', event => {
    const owner = contentOwners.get(event.sender.id)
    if (owner?.tab) owner.tab.edited = true
  })
  ipcMain.on('levi:gesture', gesture)
  ipcMain.on('levi:protected', protectedVideo)
  ipcMain.on('levi:ads', event => { try { event.returnValue = adRules(event) } catch { event.returnValue = null } })
  ipcMain.handle('levi:ads-more', (event, found) => adRules(event, found ?? {}) ?? '')
  ipcMain.handle('levi:consent', answerConsent)
  ipcMain.on('levi:link', (event, message) => {
    const owner = contentOwners.get(event.sender.id), url = safeHttpUrl(message?.url)
    // Only a click the person just made on the page counts.
    if (!owner || !url || owner.ctx.closed || Date.now() - owner.tab.lastGestureAt > 1500) return
    const { ctx, tab } = owner, from = ctx.tabs.includes(tab) ? tab : activeTab(ctx)
    void (message.preview === true ? views.openPeek(ctx, url) : views.openBeside(ctx, url, from)).catch(error => console.error('[LEVI] link did not open:', error?.message))
  })
  registerIpc()
  let sleepTick = 0
  setInterval(() => void sleepIdleTabs(++sleepTick % 6 === 0).catch(error => console.error('[LEVI] sleep scan:', error.message)), 5000)
  const refreshLists = () => { for (const work of [refreshScamSites, refreshAdultSites, refreshAds]) void work().catch(error => console.error('[LEVI] lists:', error?.message)) }
  startUpdates()
  let retryUpdate
  const lookForUpdate = async () => {
    clearTimeout(retryUpdate)
    if (!appSettings.autoUpdate || !canUpdate()) return
    const state = await updates.look()
    if (state.problem) retryUpdate = setTimeout(lookForUpdate, 30 * 60000)
  }
  setTimeout(lookForUpdate, 20_000)
  setInterval(lookForUpdate, 6 * 3_600_000)
  setTimeout(refreshLists, 5000)
  setInterval(refreshLists, 600_000)
  const handled = await handleLaunchArgs(process.argv.slice(1))
  if (!handled) createWindow()
  ready()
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
