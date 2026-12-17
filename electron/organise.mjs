// Keeping tabs and Spaces in order: tab groups and pins, the last session, old tabs that tidy
// themselves away, which site belongs to which Space, and the picker for links from other apps.
import { Menu } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { getDomainWithoutSuffix } from 'tldts'
import { readJson, safeHttpUrl, updateJson, writeJsonAtomic } from './core.mjs'
import { cleanHost, orderTabs, ruleFor, tidyDue } from './tabs.mjs'
import { localFile } from './files.mjs'
import { isShown } from './views.mjs'

// The colours offered for Spaces; all carry black text at 7:1 or better once lightened.
const colours = [['Coral', '#FF7A6B'], ['Teal', '#6ED3C5'], ['Violet', '#B7A6FF'], ['Yellow', '#FFD84D'], ['Blue', '#8CC4FF'], ['Pink', '#F7A8C8'], ['Green', '#A6E36E'], ['Orange', '#FFB067']]
const openable = raw => safeHttpUrl(raw) ?? localFile(raw)
const isColour = value => colours.some(([, colour]) => colour === value)
/** A group's first name: "Github" for gist.github.com, "Bbc" for bbc.co.uk. */
const siteName = url => { const host = cleanHost(url), name = getDomainWithoutSuffix(host) || host; return name ? name[0].toUpperCase() + name.slice(1) : 'Group' }
export const tidyChoices = [0, 12, 24, 72, 168]

export function createOrganiser(host) {
  const { activate, closeTab, contexts, createTab, dataRoot, emitTabs, install, keepsAwake, makeTab, openProfile, profiles, sendEvent, settings, sleepTab, tabAddress, tidyFile, updatePageBounds, websiteAddress } = host
  const rulesFile = join(dataRoot, 'site-spaces.json')
  let rules = []
  let pending = []

  /* ---------- Groups and pins ---------- */
  /** Brings the tab strip into order and forgets groups without tabs. */
  function settle(ctx) {
    ctx.tabs.splice(0, ctx.tabs.length, ...orderTabs(ctx.tabs))
    for (const group of ctx.groups.values()) {
      const members = ctx.tabs.filter(tab => tab.group === group.id)
      // A group LEVI made by itself is only useful while it holds several tabs.
      if (!members.length || (group.auto && members.length < 2)) { for (const tab of members) tab.group = null; ctx.groups.delete(group.id) }
    }
  }
  function addGroup(ctx, name, auto = false, colour = null) {
    const used = [...ctx.groups.values()].map(group => group.colour)
    const group = { id: randomUUID(), name: String(name).slice(0, 40), colour: isColour(colour) ? colour : (colours.find(([, value]) => !used.includes(value)) ?? colours[ctx.groups.size % colours.length])[1], collapsed: false, auto }
    ctx.groups.set(group.id, group)
    return group
  }
  /** A tab opened from a page goes next to it, and the two form a group. */
  function joinOpener(ctx, opener, tab) {
    if (!opener || !ctx.tabs.includes(opener) || opener === tab) return
    const from = opener.pair?.right ?? opener
    const last = opener.group ? ctx.tabs.findLast(item => item !== tab && item.group === opener.group) : from
    ctx.tabs.splice(ctx.tabs.indexOf(tab), 1); ctx.tabs.splice(ctx.tabs.indexOf(last) + 1, 0, tab)
    if (opener.pinned) return
    if (opener.group) tab.group = opener.group
    else if (settings().autoGroup) opener.group = tab.group = addGroup(ctx, siteName(tabAddress(opener)), true).id
  }
  const askName = (ctx, group) => sendEvent(ctx, 'browser:edit-group', { id: group.id, name: group.name })
  function tabRows(ctx, tab) {
    const move = id => () => { if (!ctx.tabs.includes(tab)) return; tab.group = id; tab.pinned = false; const group = ctx.groups.get(id); if (group) group.auto = false; emitTabs(ctx) }
    return [
      { label: 'Pin tab', type: 'checkbox', checked: Boolean(tab.pinned), click: item => { tab.pinned = item.checked; emitTabs(ctx) } },
      { label: 'Tab group', submenu: [
        { label: 'New group…', click: () => { const group = addGroup(ctx, siteName(tabAddress(tab))); move(group.id)(); askName(ctx, group) } },
        ...[...ctx.groups.values()].filter(group => group.id !== tab.group).map(group => ({ label: `Move to ${group.name}`, click: move(group.id) })),
        ...(tab.group ? [{ type: 'separator' }, { label: 'Take out of the group', click: move(null) }] : []),
      ] },
    ]
  }
  async function groupCommand(ctx, args) {
    const group = ctx.groups.get(args.id)
    if (args.action === 'by-site') {
      // Sites with at least two loose tabs each get a group.
      const sites = new Map()
      for (const tab of ctx.tabs) if (!tab.group && !tab.pinned && !tab.pair && tab.currentUrl) { const site = cleanHost(tab.currentUrl); sites.set(site, [...(sites.get(site) ?? []), tab]) }
      let made = 0
      for (const tabs of sites.values()) if (tabs.length > 1) { const { id } = addGroup(ctx, siteName(tabs[0].currentUrl)); for (const tab of tabs) tab.group = id; made++ }
      sendEvent(ctx, 'browser:notice', made ? `${made} tab group${made === 1 ? '' : 's'} made.` : 'No site has two or more loose tabs.')
    } else if (args.action === 'expand-all') for (const item of ctx.groups.values()) item.collapsed = false
    if (group) switch (args.action) {
      case 'toggle': group.collapsed = !group.collapsed; break
      case 'rename': { const name = String(args.name ?? '').trim(); if (name) { group.name = name.slice(0, 40); group.auto = false } break }
      case 'ungroup': for (const tab of ctx.tabs) if (tab.group === group.id) tab.group = null; break
      case 'menu': {
        const members = () => ctx.tabs.filter(tab => tab.group === group.id)
        Menu.buildFromTemplate([
          { label: 'Rename…', click: () => askName(ctx, group) },
          { label: 'Colour', submenu: colours.map(([label, colour]) => ({ label, type: 'radio', checked: group.colour === colour, click: () => { group.colour = colour; group.auto = false; emitTabs(ctx) } })) },
          { label: 'New tab in this group', click: async () => { const id = await createTab(ctx); const tab = ctx.tabs.find(item => item.id === id); if (tab && ctx.groups.has(group.id)) { tab.group = group.id; group.collapsed = false; emitTabs(ctx) } } },
          { type: 'separator' },
          { label: 'Ungroup', click: () => void groupCommand(ctx, { action: 'ungroup', id: group.id }) },
          { label: members().length === 1 ? 'Close this tab' : `Close ${members().length} tabs`, click: async () => { for (const tab of members()) if (ctx.tabs.includes(tab)) await closeTab(ctx, tab.id) } },
        ]).popup({ window: ctx.win })
        return null
      }
    }
    emitTabs(ctx); return null
  }

  /* ---------- The last session ---------- */
  const sessionRows = ctx => ctx.tabs.filter(tab => openable(tabAddress(tab))).slice(0, 100).map(tab => {
    const group = ctx.groups.get(tab.group)
    return { url: tabAddress(tab), title: tab.title ?? '', at: tab.lastActiveAt, ...(tab.pinned ? { pinned: true } : {}), ...(group ? { group: { id: group.id, name: group.name, colour: group.colour, auto: group.auto, collapsed: group.collapsed } } : {}) }
  })
  /** Older LEVI versions saved plain addresses. */
  const readRows = list => (Array.isArray(list) ? list : []).map(row => typeof row === 'string' ? { url: row } : row).filter(row => row && openable(row.url)).slice(0, 100)
  /** Brings tabs back asleep: they load when they are opened, so a big session costs little. */
  function restore(ctx, list) {
    const rows = readRows(list), made = new Map()
    if (!rows.length) return
    const now = Date.now(), hours = settings().tidyHours
    const front = ctx.tabs.find(tab => tab.id === ctx.activeTabId), empty = front && !tabAddress(front) && !front.loading && !front.page && !front.pair ? front : null
    const tabs = rows.map(row => {
      const tab = makeTab(ctx, row.url)
      Object.assign(tab, { currentUrl: row.url, title: String(row.title ?? '').slice(0, 300) || null, entries: [row.url], index: 0, sleeping: true, pinned: row.pinned === true })
      // Tabs keep their age over a restart, with an hour to look through them before old ones tidy away.
      if (Number(row.at) > 0 && row.at < now) tab.lastActiveAt = hours ? Math.max(row.at, now - hours * 3_600_000 + 3_600_000) : row.at
      if (row.group?.id) {
        if (!made.has(row.group.id)) { const group = addGroup(ctx, row.group.name ?? 'Group', row.group.auto === true, row.group.colour); group.collapsed = row.group.collapsed === true; made.set(row.group.id, group.id) }
        tab.group = made.get(row.group.id)
      }
      install(ctx, tab); ctx.tabs.push(tab)
      return tab
    })
    activate(ctx, tabs[0]); updatePageBounds(ctx); emitTabs(ctx)
    if (empty) void closeTab(ctx, empty.id)
  }

  /* ---------- Old tabs tidy themselves away ---------- */
  async function tidy(ctx) {
    const hours = settings().tidyHours
    if (!ctx.profileId || ctx.private || ctx.closed || !hours) return
    const away = []
    for (const tab of [...ctx.tabs]) {
      const due = () => ctx.tabs.includes(tab) && tidyDue(tab, { now: Date.now(), hours, shown: isShown(ctx, tab) })
      // Putting it to sleep first checks for typed text, sound, calls and downloads.
      if (!due() || keepsAwake(ctx, tab.currentUrl) || (!tab.sleeping && !await sleepTab(ctx, tab, true)) || !due()) continue
      away.push({ url: tab.currentUrl, title: tab.title ?? '', at: Math.floor(Date.now() / 1000) })
      await archive(ctx, away.slice(-1)); await closeTab(ctx, tab.id)
    }
    if (away.length) sendEvent(ctx, 'browser:notice', `${away.length === 1 ? 'An old tab was' : `${away.length} old tabs were`} tidied away. Find ${away.length === 1 ? 'it' : 'them'} in the library under Tidied.`)
  }
  async function archive(ctx, rows) {
    await updateJson(tidyFile(ctx.profileId), [], list => [...rows, ...(Array.isArray(list) ? list : []).filter(row => !rows.some(item => item.url === row.url))].slice(0, 500))
  }
  async function tidiedCommand(ctx, args) {
    if (ctx.private) return []
    const file = tidyFile(ctx.profileId)
    if (args.action === 'remove' || args.action === 'open') {
      await updateJson(file, [], list => (Array.isArray(list) ? list : []).filter(row => row.url !== args.url))
      if (args.action === 'open' && openable(args.url)) void createTab(ctx, openable(args.url))
    } else if (args.action === 'clear') await writeJsonAtomic(file, [])
    const rows = await readJson(file, []), query = String(args.query ?? '').toLowerCase()
    return (Array.isArray(rows) ? rows : []).filter(row => openable(row?.url) && (!query || `${row.url} ${row.title}`.toLowerCase().includes(query)))
  }

  /* ---------- Sites and their Spaces ---------- */
  async function load() {
    const list = await readJson(rulesFile, [])
    rules = (Array.isArray(list) ? list : []).filter(rule => typeof rule?.site === 'string' && typeof rule.profileId === 'string')
  }
  const ruled = url => { const rule = safeHttpUrl(url) && ruleFor(rules, url); return rule && profiles().some(profile => profile.id === rule.profileId) ? rule : null }
  async function setRule(raw, profileId) {
    const site = cleanHost(websiteAddress(raw))
    rules = rules.filter(rule => rule.site !== site)
    if (profileId) {
      if (!profiles().some(profile => profile.id === profileId)) throw new Error('That Space no longer exists.')
      rules.push({ site, profileId })
    }
    rules.sort((a, b) => a.site.localeCompare(b.site))
    await writeJsonAtomic(rulesFile, rules)
    host.broadcast('browser:rules-changed', rules)
    return site
  }
  async function changeSpace(sourceId, targetId = null) {
    const before = JSON.stringify(rules)
    const targetSites = new Set(targetId ? rules.filter(rule => rule.profileId === targetId).map(rule => rule.site) : [])
    rules = rules.flatMap(rule => {
      if (rule.profileId !== sourceId) return [rule]
      return targetId && !targetSites.has(rule.site) ? [{ ...rule, profileId: targetId }] : []
    })
    if (JSON.stringify(rules) !== before) {
      await writeJsonAtomic(rulesFile, rules)
      host.broadcast('browser:rules-changed', rules)
    }
  }
  async function rulesCommand(_ctx, args) {
    if (args.action === 'set') await setRule(args.site, args.profileId || null)
    return rules
  }
  function ruleRows(ctx, tab) {
    const url = safeHttpUrl(tabAddress(tab)), site = cleanHost(url)
    if (!url || ctx.private || profiles().length < 2) return []
    const now = ruled(url)
    return [
      { label: 'Open in another Space', submenu: profiles().filter(profile => profile.id !== ctx.profileId).map(profile => ({ label: profile.name, click: () => void openIn(profile.id, url) })) },
      { label: `Always open ${site} in`, submenu: [
        { label: 'Wherever I am', type: 'radio', checked: !now, click: () => void setRule(now?.site ?? site, null) },
        ...profiles().map(profile => ({ label: profile.name, type: 'radio', checked: now?.profileId === profile.id, click: () => void setRule(site, profile.id).then(() => sendEvent(ctx, 'browser:notice', `${site} now opens in ${profile.name}.`)) })),
      ] },
    ]
  }
  async function openIn(profileId, urls, privateMode = false) {
    const list = [urls].flat()
    if (privateMode) { const { windowLabel } = await openProfile(profileId, true); for (const url of list) host.queueLaunch(windowLabel, url); return }
    for (const url of list) host.queueLaunch(profileId, url)
    await openProfile(profileId)
    host.announceLaunch(profileId)
  }
  /** An address typed or a bookmark opened in one Space may belong to another. Returns its Space. */
  async function elsewhere(ctx, url) {
    const rule = ctx.private ? null : ruled(url)
    if (!rule || rule.profileId === ctx.profileId) return null
    await openIn(rule.profileId, url)
    const name = profiles().find(profile => profile.id === rule.profileId)?.name
    sendEvent(ctx, 'browser:notice', `${rule.site} opens in ${name}. Change this from the tab's right-click menu.`)
    return name
  }

  /* ---------- Links from other apps ---------- */
  const picker = () => [...contexts].find(ctx => ctx.picker && !ctx.closed) ?? null
  async function openOutside(url) {
    const rule = ruled(url), only = profiles().length === 1 ? profiles()[0].id : null
    if (rule || only) { await openIn(rule?.profileId ?? only, url); return }
    if (!pending.includes(url)) pending = [...pending, url].slice(-20)
    const open = picker() ?? host.openPicker()
    sendEvent(open, 'browser:pick-changed', pickState())
    if (open.win.isVisible()) { open.win.show(); open.win.focus() }
  }
  const pickState = () => ({
    urls: pending, last: settings().lastSpace ?? null,
    profiles: profiles().map(profile => ({ ...profile, tabs: [...contexts].filter(ctx => ctx.profileId === profile.id && !ctx.private).reduce((sum, ctx) => sum + ctx.tabs.filter(tab => tabAddress(tab)).length, 0) })),
  })
  async function pickCommand(ctx, args) {
    if (!ctx.picker) throw new Error('This window cannot choose a Space.')
    if (args.action === 'open') {
      const profile = profiles().find(item => item.id === args.profileId)
      if (!profile) throw new Error('That Space no longer exists.')
      const urls = pending
      pending = []
      if (args.remember === true) for (const url of urls) if (safeHttpUrl(url)) await setRule(url, profile.id)
      settings().lastSpace = profile.id; void host.saveSettings()
      if (urls.length) await openIn(profile.id, urls, args.private === true)
      if (!ctx.win.isDestroyed()) ctx.win.close()
    } else if (args.action === 'cancel') { pending = []; ctx.win.close() }
    return pickState()
  }
  const forgetPending = () => { pending = [] }

  return { settle, joinOpener, tabRows, groupCommand, sessionRows, readRows, restore, tidy, tidiedCommand, load, rulesCommand, ruleRows, elsewhere, openOutside, pickCommand, changeSpace, forgetPending }
}
