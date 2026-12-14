// Scam and phishing check. Lists are downloaded whole and compared on this computer, so no
// service learns which sites are opened.
import { getDomain, getPublicSuffix } from 'tldts'

export const scamLists = [
  'https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt',
  'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt',
  'https://hole.cert.pl/domains/v2/domains.txt',
]

export function parseScamList(text) {
  const hosts = []
  for (const line of String(text).split('\n')) {
    const host = line.trim().toLowerCase().replace(/\.$/, '')
    if (host && !/^[#!]/.test(host) && host.includes('.') && /^[a-z0-9._-]{3,253}$/.test(host)) hosts.push(host)
  }
  return hosts
}

/** The listed name that covers a host: the host itself or a parent domain, never a bare suffix. */
export function listedScam(host, listed) {
  const stop = getPublicSuffix(host)
  for (let name = host; name.includes('.') && name !== stop; name = name.slice(name.indexOf('.') + 1)) if (listed.has(name)) return name
  return listed.has(host) ? host : null
}

// Names that fake pages imitate most, with the site each belongs to.
const brands = new Map([
  'google.com', 'gmail.com', 'youtube.com', 'facebook.com', 'instagram.com', 'whatsapp.com', 'microsoft.com', 'apple.com', 'icloud.com',
  'amazon.com', 'paypal.com', 'netflix.com', 'linkedin.com', 'twitter.com', 'telegram.org', 'discord.com', 'github.com', 'dropbox.com',
  'binance.com', 'coinbase.com', 'metamask.io', 'steampowered.com', 'steamcommunity.com', 'roblox.com', 'spotify.com', 'ebay.com',
  'flipkart.com', 'paytm.com', 'phonepe.com', 'hdfcbank.com', 'icicibank.com', 'onlinesbi.sbi', 'axisbank.com', 'chase.com',
  'bankofamerica.com', 'wellsfargo.com', 'hsbc.com', 'dhl.com', 'fedex.com', 'usps.com',
].map(domain => [domain.split('.')[0], domain]))
const plain = label => label.replace(/0/g, 'o').replace(/[1|]/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w')
// Cyrillic and Greek letters that look like Latin ones.
const twins = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ӏ: 'l', һ: 'h', к: 'k', м: 'm', т: 't', в: 'b', н: 'h', ο: 'o', α: 'a', ν: 'v', ι: 'i', ρ: 'p' }

/** The well-known site an address imitates, or null. toUnicode turns xn-- names into letters. */
export function imitatedSite(raw, toUnicode = host => host) {
  let url
  try { url = new URL(raw) } catch { return null }
  const host = url.hostname.toLowerCase(), domain = getDomain(host)
  if (!domain || !/[a-z]/.test(domain)) return null
  const label = domain.split('.')[0], own = new Set(brands.values())
  if (own.has(domain)) return null
  // paypal.com.account-check.top: the real name is only decoration in front of another site.
  const front = host.slice(0, -domain.length - 1)
  for (const brand of own) if (front === brand || front.startsWith(`${brand}.`) || front.endsWith(`.${brand}`) || front.includes(`.${brand}.`)) return brand
  // paypa1.com, rnicrosoft.com
  if (/[0-9|]|rn|vv/.test(label) && !brands.has(label) && brands.has(plain(label))) return brands.get(plain(label))
  // раypal.com written with look-alike letters
  if (label.startsWith('xn--')) {
    const shown = toUnicode(label).normalize('NFD').replace(/[̀-ͯ]/g, '')
    const latin = [...shown].map(letter => twins[letter] ?? letter).join('')
    if (brands.has(latin)) return brands.get(latin)
  }
  return null
}
