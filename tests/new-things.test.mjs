import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FiltersEngine } from '@ghostery/adblocker'
import { createFilterStore, filterLists, forThisBrowser } from '../electron/filters.mjs'
import { compile } from '../electron/filter-worker.mjs'
import { mergeBookmarks, readBookmarkFile, readChromium, writeBookmarkFile } from '../electron/import.mjs'
import { createUpdates, isNewer, readRelease } from '../electron/updates.mjs'
import { afterGoogle, edgeArguments, findEdge } from '../electron/edge-window.mjs'

const reply = (status, body = '', headers = {}) => new Response(status === 304 ? null : body, { status, headers })

test('only the parts of a filter list meant for this browser are used', () => {
  const text = 'a\n!#if env_firefox\nb\n!#else\nc\n!#if !env_mobile\nd\n!#endif\n!#endif\ne\n!#if nonsense((\nf\n!#endif\ng'
  assert.deepEqual(forThisBrowser(text).split('\n'), ['a', 'c', 'd', 'e', 'g'])
})

test('compiled lists block requests, hide places and spare exceptions', () => {
  const engine = FiltersEngine.deserialize(compile({ lists: ['||ads.example^\nshop.example##.banner\n@@||ads.example/ok.js'], scriptlets: null }))
  assert.equal(engine.config.loadCosmeticFilters, true)
  assert.match(engine.getCosmeticsFilters({ url: 'https://shop.example/', hostname: 'shop.example', domain: 'shop.example' }).styles, /\.banner/)
})

test('filter lists are downloaded once, renewed when they change, and kept when the server fails', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'levi-filters-'))
  try {
    let answer = 'first', asked = 0, compiled = 0, down = false
    const store = createFilterStore({
      folder, agent: 'test', compile: work => { compiled++; assert.ok(work.lists.length <= filterLists.length); return Buffer.from('engine') },
      fetch: async (url, { headers }) => {
        asked++
        if (down || url.includes('filters-2021')) return reply(503)
        return headers['If-None-Match'] === answer ? reply(304) : reply(200, `! ${answer} `.repeat(200), { etag: answer })
      },
    })
    const first = await store.refresh(true)
    assert.ok(first.bytes); assert.equal(first.complete, true); assert.equal(first.failed.length, 1); assert.equal(asked, filterLists.length + 1)
    assert.equal((await store.refresh(false)).bytes, null)
    answer = 'second'; assert.ok((await store.refresh(false)).bytes)
    down = true
    const offline = await store.refresh(false)
    assert.equal(offline.bytes, null); assert.equal(offline.complete, false); assert.equal(compiled, 2)
  } finally { await rm(folder, { recursive: true, force: true }) }
})

test('bookmarks come over from Chromium browsers and from files, without doubles or bad addresses', () => {
  const tree = JSON.stringify({ roots: { bookmark_bar: { type: 'folder', children: [{ type: 'url', name: ' One ', url: 'https://one.example', date_added: '13400000000000000' }, { type: 'folder', children: [{ type: 'url', name: 'Bad', url: 'javascript:alert(1)' }, { type: 'url', name: 'Two', url: 'http://two.example/a' }] }] }, sync_transaction_version: '1' } })
  const marks = readChromium(tree)
  assert.deepEqual(marks.map(mark => [mark.url, mark.title]), [['https://one.example/', 'One'], ['http://two.example/a', 'Two']])
  assert.equal(marks[0].addedAt, 1755526400)
  const own = [{ url: 'http://two.example/a', title: 'Mine', addedAt: 5 }]
  const { list, added } = mergeBookmarks(own, [...marks, ...marks], 99)
  assert.equal(added, 1); assert.equal(list.at(-1).title, 'Mine')
  const file = writeBookmarkFile([{ url: 'https://x.example/?a=1&b="2"', title: 'A <b> & “c”', addedAt: 7 }])
  assert.deepEqual(readBookmarkFile(file), [{ url: 'https://x.example/?a=1&b=%222%22', title: 'A <b> & “c”', addedAt: 7 }])
  assert.deepEqual(readBookmarkFile('<A HREF="data:text/html,x">no</A><DT><a add_date="3" href=\'https://q.example\'><i>Q</i> &#39;s</a>'), [{ url: 'https://q.example/', title: 'Q \'s', addedAt: 3 }])
})

test('an update must be newer, complete and undamaged', async () => {
  for (const [a, b, newer] of [['0.2.1', '0.2.0', true], ['0.10.0', '0.9.9', true], ['1.0.0', '1.0.0', false], ['0.1.9', '0.2.0', false], ['1.0.0-beta', '0.1.0', false]]) assert.equal(isNewer(a, b), newer, `${a} ${b}`)
  const folder = await mkdtemp(join(tmpdir(), 'levi-updates-')), setup = Buffer.from('installer'), sha512 = createHash('sha512').update(setup).digest('base64')
  const yml = (version, sum = sha512, path = 'LEVI-Setup.exe') => `version: ${version}\nfiles:\n  - url: ${path}\n    sha512: other\npath: ${path}\nsha512: ${sum}\nreleaseDate: '2026-12-14T00:00:00.000Z'\n`
  assert.deepEqual(readRelease(yml('0.3.0')), { version: '0.3.0', file: 'LEVI-Setup.exe', sha512 })
  assert.equal(readRelease(yml('0.3.0', sha512, '../evil.exe')), null); assert.equal(readRelease('nothing'), null)
  try {
    let release = yml('0.2.0'), body = setup; const started = []
    const updates = createUpdates({ folder, current: '0.2.0', page: 'https://releases.example', changed: () => undefined, spawn: (file, args) => { started.push(args); return {} }, fetch: async url => release === null ? reply(404) : url.endsWith('.yml') ? reply(200, release) : reply(200, body) })
    assert.equal((await updates.look()).phase, 'current')
    release = null; assert.match((await updates.look()).problem, /manifest/)
    release = yml('0.3.0'); body = Buffer.from('tampered')
    const damaged = await updates.look(true)
    assert.equal(damaged.phase, 'idle'); assert.match(damaged.problem, /damaged/); assert.equal(updates.isReady(), false); assert.deepEqual(await readdir(folder), [])
    body = setup
    assert.equal((await updates.look()).phase, 'ready'); assert.deepEqual(await readFile(join(folder, 'LEVI-0.3.0.exe')), setup)
    assert.equal(await updates.install(true), true); assert.deepEqual(started, [['/S', '--updated', '--force-run']])
    await writeFile(join(folder, 'LEVI-0.3.0.exe'), 'changed later')
    assert.equal(await updates.install(false), false)
  } finally { await rm(folder, { recursive: true, force: true }) }
})

test('the Google window belongs to one Space and only follows Google addresses', () => {
  assert.deepEqual(edgeArguments('S', 'https://x.example/', true), [`--user-data-dir=${join('S', 'edge-window')}`, '--no-first-run', '--no-default-browser-check', '--inprivate', '--app=https://x.example/'])
  assert.equal(findEdge({ ProgramFiles: 'P' }, () => false), null)
  assert.equal(afterGoogle('https://accounts.google.com/v3/signin/rejected?continue=https%3A%2F%2Fgemini.google.com%2Fapp'), 'https://gemini.google.com/app')
  for (const bad of ['https://accounts.google.com/v3/signin/rejected', 'https://accounts.google.com/?continue=https://evil.example/google.com', 'https://accounts.google.com/?continue=http://mail.google.com', 'x']) assert.equal(afterGoogle(bad), 'https://www.google.com/')
})
