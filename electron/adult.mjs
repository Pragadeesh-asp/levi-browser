// Adult sites. Like the scam lists, whole lists are downloaded and compared on this computer, so
// no service learns which sites are opened.
import { listedScam } from './scam.mjs'

export const adultLists = [
  'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/nsfw-onlydomains.txt',
  'https://nsfw-small.oisd.nl/domainswild2',
]

// Works before the lists have arrived, and for sites too new to be listed. Whole words only:
// Pornic is a town and Siriporn is a name.
const endings = /\.(xxx|porn|sex|adult)$/
const words = /(^|[.-])((free|xxx|gay|best|my|you|red)?porn(hub|tube|os?|videos?|sites?|pics|stars?|hd|zone)?\d*|xvideos\d*|xnxx\d*|xhamster\d*|redtube|youjizz|spankbang|hentai(haven)?)([.-]|$)/
const helping = /(^|[.-])(anti|stop|quit|no|end|fight|beat)-?porn/

// On a list, but not what people mean by an adult site.
const fine = /(^|\.)bumble\.com$/

export function isAdultHost(host, listed) {
  if (helping.test(host) || fine.test(host)) return false
  return endings.test(host) || words.test(host) || Boolean(listedScam(host, listed))
}

// The strict setting each search engine offers in its address.
const strict = [
  [/^(www\.)?google\.[a-z.]{2,6}$/, /^\/(search|images|imghp|videohp)/, 'safe', 'active'],
  [/^([a-z]+\.)?bing\.com$/, /^\/(search|images|videos)/, 'adlt', 'strict'],
  [/^(www\.|html\.|lite\.)?duckduckgo\.com$/, /^\/(html|lite)?\/?$/, 'kp', '1'],
  [/^search\.brave\.com$/, /^\/(search|images|videos)/, 'safesearch', 'strict'],
  [/search\.yahoo\.com$/, /^\/search/, 'vm', 'r'],
]
/** The same search with adult results turned off, or null when nothing needs to change. */
export function safeSearch(raw) {
  let url
  try { url = new URL(raw) } catch { return null }
  const rule = strict.find(([host, path]) => host.test(url.hostname) && path.test(url.pathname))
  if (!rule || !(url.searchParams.has('q') || url.searchParams.has('p')) || url.searchParams.get(rule[2]) === rule[3]) return null
  url.searchParams.set(rule[2], rule[3])
  return url.href
}
