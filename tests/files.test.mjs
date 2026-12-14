import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createFiles, localFile } from '../electron/files.mjs'

test('only files LEVI can show become file addresses', () => {
  const path = join(tmpdir(), 'My report.pdf')
  assert.equal(localFile(path), pathToFileURL(path).href)
  assert.equal(localFile(`"${path}"`), pathToFileURL(path).href)
  for (const raw of ['report.pdf', join(tmpdir(), 'a.exe'), join(tmpdir(), 'notes.txt'), tmpdir(), 'https://example.com/a.pdf', '--flag', '', null]) assert.equal(localFile(raw), null, String(raw))
})

test('an opened page is served alone, and its neighbours only as unreadable parts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'levi-files-'))
  try {
    const folder = join(root, 'site')
    await mkdir(folder)
    for (const [name, text] of [['a b.html', 'page'], ['s.css', 'css'], ['private.txt', 'no'], ['next.html', 'next']]) await writeFile(join(folder, name), text)
    await writeFile(join(root, 'outside.css'), 'outside')
    const files = createFiles('test'), page = pathToFileURL(join(folder, 'a b.html')).href, open = [page]
    const get = (url, opened = open) => files.serve(new Request(url), opened)
    const address = files.address(`${page}#x`), origin = address.slice(0, address.indexOf('/', 13))
    assert.match(address, /^levi-file:\/\/[a-f0-9]{40}\/a%20b\.html#x$/)
    assert.equal(files.shown(address), `${page}#x`)
    assert.equal(await (await get(address)).text(), 'page')
    const moved = await get(`${origin}/s.css`)
    assert.equal(moved.status, 302)
    const part = moved.headers.get('location')
    assert.notEqual(new URL(part).hostname, new URL(address).hostname)
    const served = await get(part)
    assert.equal(await served.text(), 'css')
    assert.equal(served.headers.get('access-control-allow-origin'), null)
    const base = part.slice(0, part.lastIndexOf('/'))
    for (const name of ['private.txt', '..%2Foutside.css', '..%5Coutside.css', '%2e%2e/outside.css', 'C%3A/x.css', 's.css%3Ax.css']) assert.equal((await get(`${base}/${name}`)).status, 404, name)
    // Nothing is served once the page is closed, or for an address that was never opened.
    assert.equal((await get(address, [])).status, 404)
    assert.equal((await get(part, [])).status, 404)
    assert.equal((await get(`levi-file://${'0'.repeat(40)}/a.html`)).status, 404)
    assert.equal(files.sibling(`${origin}/next.html`), pathToFileURL(join(folder, 'next.html')).href)
    assert.equal(files.sibling(address), null)
  } finally { await rm(root, { recursive: true, force: true }) }
})
