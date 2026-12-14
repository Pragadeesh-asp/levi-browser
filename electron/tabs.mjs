// Decisions about tabs and sites, without any windows, so they can be tested on their own.

/** Pinned tabs first, then everything in order, with each group and each split pair kept together. */
export function orderTabs(tabs) {
  // The right half of a split follows the left one in everything.
  for (const tab of tabs) if (tab.pair && tab.pair.right === tab) { tab.group = tab.pair.left.group; tab.pinned = tab.pair.left.pinned }
  for (const tab of tabs) if (tab.pinned) tab.group = null
  const pairs = list => {
    const out = []
    for (const tab of list) if (!out.includes(tab)) {
      if (tab.pair && tab.pair.right === tab && list.includes(tab.pair.left)) { if (!out.includes(tab.pair.left)) out.push(tab.pair.left); out.push(tab) }
      else { out.push(tab); if (tab.pair && tab.pair.left === tab && list.includes(tab.pair.right)) out.push(tab.pair.right) }
    }
    return out
  }
  const rest = tabs.filter(tab => !tab.pinned), placed = []
  for (const tab of rest) {
    if (placed.includes(tab)) continue
    placed.push(...(tab.group ? rest.filter(item => item.group === tab.group) : [tab]))
  }
  return [...pairs(tabs.filter(tab => tab.pinned)), ...pairs(placed)]
}

export function cleanHost(raw) {
  try { return new URL(raw).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' }
}
/** A site covers its own address and everything below it: github.com also means gist.github.com. */
export function siteCovers(site, rawUrl) {
  const host = cleanHost(rawUrl)
  return Boolean(site && host) && (host === site || host.endsWith(`.${site}`))
}
/** The most exact rule wins, so mail.google.com can differ from google.com. */
export function ruleFor(rules, url) {
  return rules.filter(rule => siteCovers(rule.site, url)).sort((a, b) => b.site.length - a.site.length)[0] ?? null
}

export const defaultFocusSites = ['youtube.com', 'instagram.com', 'facebook.com', 'x.com', 'reddit.com', 'tiktok.com', 'netflix.com', 'twitch.tv']
/** Is this page set aside by focus mode right now? */
export function focusCovers(focus, url, now) {
  if (!focus || !(focus.until > now) || !url) return false
  const site = focus.sites.find(item => siteCovers(item, url))
  return Boolean(site) && !((focus.allowed?.[site] ?? 0) > now)
}

export function tidyDue(tab, { now, hours, shown }) {
  return hours > 0 && !shown && !tab.pinned && !tab.pair && Boolean(tab.currentUrl) && !tab.error && !tab.loading && now - tab.lastActiveAt >= hours * 3_600_000
}

/** Counts active minutes towards a break. Five quiet minutes away from the computer are a break. */
export function breakStep(active, { seconds, idle, inUse }) { return idle >= 300 ? 0 : inUse ? active + seconds : active }

/** The web address among a program's arguments, as Windows passes it for a clicked link. */
export function outsideLink(argv, safeUrl) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--space') { i++; continue }
    if (/^https?:\/\//i.test(argv[i])) { const url = safeUrl(argv[i]); if (url) return url }
  }
  return null
}

/**
 * What a page change did to the page engine's own history. before/now: { index, length } of that
 * history. ahead: LEVI's next entry is this very address. same: the address did not change. The
 * engine keeps 50 entries, so at that limit a new page leaves both numbers as they were.
 */
export function historyMove(before, now, { ahead = false, same = false } = {}) {
  if (!before || now.index < 0) return 'push'
  if (now.index < before.index) return 'step'
  if (now.index > before.index) return now.length === before.length && ahead ? 'step' : 'push'
  return same || now.length < 50 || now.index < now.length - 1 ? 'replace' : 'push'
}

/** The engine's entry for LEVI's neighbouring one, or -1 when that page has to load afresh. LEVI's own pages are blank there. */
export function engineEntry(addresses, active, direction, target) {
  for (let i = active + direction; i >= 0 && i < addresses.length; i += direction) {
    if (addresses[i] !== 'about:blank') return addresses[i] === target ? i : -1
  }
  return -1
}
