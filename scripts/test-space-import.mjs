// Run with Electron on Windows. Only generated data and simulated prompt responses are used.
import { app, safeStorage } from 'electron'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createPasswords } from '../electron/passwords.mjs'

const root = await mkdtemp(join(tmpdir(), 'levi-import-test-'))
app.setPath('userData', root)
const fileFor = id => join(root, id + '.json')
const login = (username, password) => ({ username, password, origin: 'https://example.org' })
async function fixture(id, entries) {
  const salt = randomBytes(16)
  const hash = scryptSync(id, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  const gate = { salt: salt.toString('base64'), hash: hash.toString('base64') }
  const data = safeStorage.encryptString(JSON.stringify({ entries, gate })).toString('base64')
  await writeFile(fileFor(id), JSON.stringify({ v: 1, data }))
}
async function test() {
  await app.whenReady()
  await fixture('source', [login('first', 'source-only'), login('second', 'new-entry')])
  await fixture('target', [login('first', 'keep-this')])
  const answers = []
  const passwords = createPasswords({ fileFor, ask: async () => answers.shift() })
  const run = (...words) => {
    answers.push(...words.map(word => word ? { word } : null))
    return passwords.importLogins({ profileId: 'target' }, 'source', 'Source', () => true)
  }
  const original = await readFile(fileFor('target'))
  await assert.rejects(run('incorrect'), /not confirmed/)
  await assert.rejects(run('source', null), /Not confirmed/)
  assert.deepEqual(await readFile(fileFor('target')), original)
  assert.equal(await run('source', 'target'), 1)
  assert.equal(await run('source', 'target'), 0)
  const saved = JSON.parse(await readFile(fileFor('target'), 'utf8'))
  const result = JSON.parse(safeStorage.decryptString(Buffer.from(saved.data, 'base64')))
  assert.deepEqual(result.entries.map(entry => entry.password), ['keep-this', 'new-entry'])
  console.log('PASS encrypted import, wrong password, cancellation, conflict and repeat import')
}
test().finally(async () => {
  for (const file of ['source.json', 'target.json', 'target.json.bak']) await rm(join(root, file), { force: true })
}).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
