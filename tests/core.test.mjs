import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromeUserAgent, describeNavigationError, hostnameOf, pageUrl, popupAction, readJson, resolveAddress, safeHttpUrl, sameSite, updateJson, validProfileId, writeJsonAtomic, canSleep, siteOf, filesSaved, clearLeftovers,
} from '../electron/core.mjs'

test('address resolution accepts only safe HTTP and HTTPS targets', () => {
  assert.equal(resolveAddress('example.com'), 'https://example.com/')
  assert.equal(resolveAddress('localhost:4173'), 'http://localhost:4173/')
  assert.equal(resolveAddress('http://example.com/a'), 'http://example.com/a')
  assert.equal(resolveAddress('hello world', 'https://duckduckgo.com/?q={query}'), 'https://duckduckgo.com/?q=hello%20world')
  assert.equal(resolveAddress('google'), 'https://www.google.com/search?q=google')
  assert.equal(resolveAddress('google', 'https://duckduckgo.com/?q={query}'), 'https://duckduckgo.com/?q=google')
  assert.equal(resolveAddress('claude'), 'https://www.google.com/search?q=claude')
  assert.equal(resolveAddress('claude', 'https://duckduckgo.com/?q={query}'), 'https://duckduckgo.com/?q=claude')
  assert.equal(resolveAddress('claude', ''), 'https://www.google.com/search?q=claude')
  assert.equal(resolveAddress('claude.ai'), 'https://claude.ai/')
  assert.equal(resolveAddress('GitHub'), 'https://www.google.com/search?q=GitHub')
  assert.equal(resolveAddress('YouTube'), 'https://www.google.com/search?q=YouTube')
  assert.equal(resolveAddress('best laptops', 'https://www.google.com/search?q={query}'), 'https://www.google.com/search?q=best%20laptops')
  assert.equal(resolveAddress('best laptops', 'https://www.bing.com/search?q={query}'), 'https://www.bing.com/search?q=best%20laptops')
  assert.equal(resolveAddress('google.com'), 'https://google.com/')
  assert.equal(resolveAddress('google.com:443/path'), 'https://google.com/path')
  assert.equal(resolveAddress('script.py'), 'https://script.py/')
  assert.equal(resolveAddress('münchen.de').startsWith('https://xn--'), true)
  assert.equal(resolveAddress('node.js'), 'https://www.google.com/search?q=node.js')
  assert.equal(resolveAddress('main.go'), 'https://www.google.com/search?q=main.go')
  assert.equal(resolveAddress('report.pdf'), 'https://www.google.com/search?q=report.pdf')
  assert.equal(resolveAddress('3.5'), 'https://www.google.com/search?q=3.5')
  assert.equal(resolveAddress('example.test'), 'https://www.google.com/search?q=example.test')
  assert.equal(resolveAddress('a..b'), 'https://www.google.com/search?q=a..b')
  assert.equal(resolveAddress('person@example.com'), 'https://www.google.com/search?q=person%40example.com')
  assert.throws(() => resolveAddress(''))
})

test('address resolution handles localhost, IPs, and invalid ports', () => {
  assert.equal(resolveAddress('localhost'), 'http://localhost/')
  assert.equal(resolveAddress('localhost:3000/path'), 'http://localhost:3000/path')
  assert.equal(resolveAddress('dev.localhost:5173'), 'http://dev.localhost:5173/')
  assert.equal(resolveAddress('127.0.0.1:4173'), 'http://127.0.0.1:4173/')
  assert.equal(resolveAddress('[::1]:3000'), 'http://[::1]:3000/')
  assert.equal(resolveAddress('localhost:0'), 'https://www.google.com/search?q=localhost%3A0')
  assert.equal(resolveAddress('google.com:65536'), 'https://www.google.com/search?q=google.com%3A65536')
  assert.equal(resolveAddress('google.com:abc'), 'https://www.google.com/search?q=google.com%3Aabc')
  assert.equal(resolveAddress('data:8080'), 'https://www.google.com/search?q=data%3A8080')
})

test('search-template fallback and validation do not block direct URLs', () => {
  assert.equal(resolveAddress('search me', ''), 'https://www.google.com/search?q=search%20me')
  assert.equal(resolveAddress('example.com', 'not a search template'), 'https://example.com/')
  assert.throws(() => resolveAddress('search me', 'http://search.example/?q={query}'), /safe HTTPS search URL/)
  assert.throws(() => resolveAddress('search me', 'https://user:pass@example.com/?q={query}'), /safe HTTPS search URL/)
  assert.throws(() => resolveAddress('search me', 'https://search.example/'), /safe HTTPS search URL/)
})

test('unsafe protocols, malformed web URLs, and URL credentials are rejected', () => {
  assert.throws(() => resolveAddress('javascript:alert(1)'))
  assert.throws(() => resolveAddress('data:text/html,<h1>unsafe</h1>'))
  assert.throws(() => resolveAddress('https://user:pass@example.com'))
  assert.throws(() => resolveAddress('ftp://example.com'))
  assert.throws(() => resolveAddress('https://example.com:0'))
})

test('safe URL parsing and host extraction reject non-web protocols', () => {
  assert.equal(safeHttpUrl('https://example.org/path'), 'https://example.org/path')
  assert.equal(safeHttpUrl('file:///C:/secret'), null)
  assert.equal(safeHttpUrl('https://u:p@example.org'), null)
  assert.equal(hostnameOf('https://www.example.org/path'), 'www.example.org')
})

test('profile IDs and same-site comparison are scoped safely', () => {
  assert.equal(validProfileId('alpha-2'), true)
  assert.equal(validProfileId('../alpha'), false)
  assert.equal(sameSite('https://shop.example.co.uk', 'https://cdn.example.co.uk/a.js'), true)
  assert.equal(sameSite('https://example.co.uk', 'https://example.com'), false)
  assert.equal(sameSite('https://localhost:4173', 'http://localhost:3000'), true)
})

test('navigation failures explain DNS and certificate errors without weakening security', () => {
  assert.equal(
    describeNavigationError(-105, 'ERR_NAME_NOT_RESOLVED', 'https://www.example.com/'),
    "LEVI couldn't find www.example.com. Check the address and your internet or DNS connection. (ERR_NAME_NOT_RESOLVED)",
  )
  assert.match(describeNavigationError(-202, 'ERR_CERT_AUTHORITY_INVALID', 'https://example.com/'), /certificate could not be verified/)
  assert.match(describeNavigationError(-118, 'ERR_TIMED_OUT', 'https://example.com/'), /timed out/)
})

test('pop-ups the person caused open; others follow the pop-up setting', () => {
  const signIn = { url: 'https://accounts.google.com/o/oauth2/auth?x=1', disposition: 'new-window' }
  assert.equal(popupAction({ ...signIn, blockPopups: true, msSinceGesture: 300 }), 'window')
  assert.equal(popupAction({ ...signIn, blockPopups: true, msSinceGesture: 9000 }), 'deny')
  assert.equal(popupAction({ ...signIn, blockPopups: true, msSinceGesture: Infinity }), 'deny')
  assert.equal(popupAction({ ...signIn, blockPopups: false, msSinceGesture: Infinity }), 'window')
  assert.equal(popupAction({ ...signIn, sitePopups: true, blockPopups: true, msSinceGesture: Infinity }), 'window')
  assert.equal(popupAction({ ...signIn, sitePopups: false, blockPopups: false, msSinceGesture: Infinity }), 'deny')
  assert.equal(popupAction({ ...signIn, sitePopups: false, blockPopups: false, msSinceGesture: 100 }), 'window')
  assert.equal(popupAction({ url: 'https://example.com/', disposition: 'foreground-tab', blockPopups: true, msSinceGesture: 50 }), 'tab')
  assert.equal(popupAction({ url: 'about:blank', disposition: 'new-window', blockPopups: true, msSinceGesture: 50 }), 'window')
  assert.equal(popupAction({ url: 'javascript:alert(1)', disposition: 'new-window', blockPopups: false, msSinceGesture: 0 }), 'deny')
  assert.equal(popupAction({ url: 'file:///C:/x', disposition: 'foreground-tab', blockPopups: false, msSinceGesture: 0 }), 'deny')
})

test('content pages get a stock Chrome user agent without Electron or app tokens', () => {
  const ua = chromeUserAgent('140.0.7339.80', 'win32')
  assert.equal(ua, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36')
  assert.doesNotMatch(ua, /Electron|LEVI|levi-browser/i)
  assert.match(chromeUserAgent('140.1', 'darwin'), /Macintosh/)
  assert.match(chromeUserAgent('140.1', 'linux'), /X11; Linux x86_64/)
})

test('tabs may show web pages and documents those pages made, nothing else', () => {
  assert.equal(pageUrl('https://example.com/a'), 'https://example.com/a')
  assert.equal(pageUrl('blob:https://example.com/123'), 'blob:https://example.com/123')
  for (const url of ['blob:file:///C:/x', 'blob:null/1', 'file:///C:/x', 'javascript:alert(1)', 'data:text/html,x', 'about:blank', '', null]) assert.equal(pageUrl(url), null)
})

test('overlapping saves to one file keep every entry', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'levi-json-'))
  const file = join(folder, 'list.json')
  try {
    await Promise.all(Array.from({ length: 40 }, (_, n) => updateJson(file, [], list => [...list, n])))
    assert.deepEqual(await readJson(file, []), Array.from({ length: 40 }, (_, n) => n))
    await Promise.all(Array.from({ length: 20 }, (_, n) => writeJsonAtomic(file, { n })))
    assert.deepEqual(await readJson(file, null), { n: 19 })
    await assert.rejects(updateJson(file, {}, () => { throw new Error('bad change') }))
    await updateJson(file, {}, () => undefined)
    assert.deepEqual(await readJson(file, null), { n: 19 })
    assert.deepEqual(await readdir(folder), ['list.json'])
  } finally { await rm(folder, { recursive: true, force: true }) }
})

test('siteOf groups subdomains, and keeps hosts without a public suffix', () => {
  assert.equal(siteOf('https://mail.example.co.uk/inbox'), 'example.co.uk')
  assert.equal(siteOf('http://localhost:8765/'), 'localhost')
  assert.equal(siteOf('https://127.0.0.1/'), '127.0.0.1')
  assert.notEqual(siteOf('https://notexample.com/'), siteOf('https://example.com/'))
  assert.equal(siteOf('not an address'), '')
})

test('canSleep only lets idle, finished background pages sleep', () => {
  const now = 100 * 60_000
  const tab = { url: 'https://example.com/', method: 'GET', lastActiveAt: now - 31 * 60_000 }
  const rule = { now, minutes: 30 }
  assert.equal(canSleep(tab, rule), true)
  for (const change of [
    { active: true }, { sleeping: true }, { loading: true }, { error: 'x' }, { audible: true }, { usesMedia: true },
    { keepAwake: true }, { method: 'POST' }, { url: null }, { url: 'blob:https://example.com/1' }, { lastActiveAt: now - 60_000 },
  ]) assert.equal(canSleep({ ...tab, ...change }, rule), false, JSON.stringify(change))
  assert.equal(canSleep(tab, { now, minutes: 0 }), false)
  assert.equal(canSleep({ ...tab, lastActiveAt: now }, { now, minutes: 0, force: true }), true)
  assert.equal(canSleep({ ...tab, audible: true }, { now, minutes: 0, force: true }), false)
})

test('quitting waits for saves in progress, and leftovers of cut-off saves are removed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'levi-quit-'))
  try {
    const file = join(directory, 'last-session.json')
    for (let i = 0; i < 20; i++) void writeJsonAtomic(file, [i])
    await filesSaved()
    assert.deepEqual(await readJson(file, null), [19])
    await writeFile(join(directory, 'history.json.2012.1797093334884.64.tmp'), '[')
    await writeFile(join(directory, 'notes.tmp'), 'x')
    await clearLeftovers(directory)
    assert.deepEqual((await readdir(directory)).sort(), ['last-session.json', 'notes.tmp'])
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('automatic sleeping protects recent tabs and respects manual timers', async () => {
  const { sleepDelay } = await import('../electron/core.mjs')
  assert.equal(sleepDelay(-1, 7, 10, 100), 5)
  assert.equal(sleepDelay(-1, 8, 50, 100, true) * 60, 5)
  assert.equal(sleepDelay(0, 8, 50, 100, true), 0)
  assert.equal(sleepDelay(15, 8, 50, 100, true), 15)
  assert.equal(sleepDelay(-1, 8, 10, 100), 0.25)
  assert.equal(sleepDelay(-1, 16, 50, 100), 1)
  for (const timer of [0, 5, 15, 30, 60, 120]) assert.equal(sleepDelay(timer, 100, 1, 100), timer)
})
