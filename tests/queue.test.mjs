import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { browserCard, changePrompts, commandCenter, edits, limitNotice, limitOver, nextPrompt, readLimits, readPrompts, resetTime, usageMeters, writeLimits } from '../electron/queue.mjs'

const folder = async t => { const made = await mkdtemp(join(tmpdir(), 'levi-queue-')); t.after(() => rm(made, { recursive: true, force: true })); return made }
const at = new Date(2026, 11, 15, 13, 30) // A Tuesday.
const local = (...parts) => Math.floor(new Date(...parts).getTime() / 1000)

test('reads when a limit ends', () => {
  assert.equal(resetTime('Usage limit reached ∙ Resets 3:00 PM', at), local(2026, 11, 15, 15, 0))
  assert.equal(resetTime('limit reached, resets 1am', at), local(2026, 11, 16, 1, 0))
  assert.equal(resetTime('You are out of messages until 12 PM', at), local(2026, 11, 16, 12, 0))
  assert.equal(resetTime('Resets Thu 11:00 AM', at), local(2026, 11, 17, 11, 0))
  assert.equal(resetTime('Resets Tue 10:00 AM', at), local(2026, 11, 22, 10, 0))
  assert.equal(resetTime('resets Jan 2, 9am', at), local(2027, 0, 2, 9, 0))
  assert.equal(resetTime('resets at 18:45', at), local(2026, 11, 15, 18, 45))
  assert.equal(resetTime('Resets in 2 hr 14 min', at), local(2026, 11, 15, 15, 44))
  assert.equal(resetTime('resets in 3 days', at), local(2026, 11, 18, 13, 30))
  for (const other of ['limit reached', 'resets soon', 'resets 25:00', '', null]) assert.equal(resetTime(other, at), null, String(other))
})

test('only a limit that stops the work counts', () => {
  assert.deepEqual(limitNotice('Usage limit reached \n∙ Resets 3:00 PM', at), { message: 'Usage limit reached ∙ Resets 3:00 PM', resetAtUnix: local(2026, 11, 15, 15, 0) })
  assert.equal(limitNotice('You’ve hit your limit', at).resetAtUnix, null)
  for (const other of ['', null, 42, 'The speed limit is 50', 'You reached the end', 'Approaching usage limit ∙ resets 3 PM', 'You’ve used 90% of your session limit ∙ resets 3 PM', `limit reached ${'x'.repeat(300)}`]) assert.equal(limitNotice(other, at), null, String(other))
  assert.equal(limitOver({ seenAtUnix: 100, resetAtUnix: 500 }, 499), false)
  assert.equal(limitOver({ seenAtUnix: 100, resetAtUnix: null }, 100 + 5 * 3600), true)
})

test('reads the bars of the usage page', () => {
  const page = ['Plan usage limits', 'Max', 'Current session', 'Resets in 2 hr 14 min', '43% used', 'Weekly limits', 'Learn more about usage limits', 'All models', 'Resets Thu 11:00 AM', '12% used', 'Last updated: just now', 'Extra', '0% used']
  assert.deepEqual(usageMeters(page, at), [
    { name: 'Current session', used: 43, resetAtUnix: local(2026, 11, 15, 15, 44) },
    { name: 'All models', used: 12, resetAtUnix: local(2026, 11, 17, 11, 0) },
    { name: 'Extra', used: 0, resetAtUnix: null },
  ])
  assert.deepEqual(usageMeters('nope'), [])
})

test('prompts keep their order, their Space and their state', async t => {
  const dir = await folder(t)
  await changePrompts(dir, edits.add(' First \r\nline ', 'alpha'))
  await changePrompts(dir, edits.add('Second', '../bad'))
  let rows = await changePrompts(dir, edits.add('Third', 'beta'))
  assert.deepEqual(rows.map(row => [row.text, row.spaceId]), [['First \nline', 'alpha'], ['Second', null], ['Third', 'beta']])
  const [first, second, third] = rows.map(row => row.id)
  assert.equal(nextPrompt(rows, 'beta').id, second)
  rows = await changePrompts(dir, edits.move(third, -1))
  assert.deepEqual(rows.map(row => row.id), [first, third, second])
  rows = await changePrompts(dir, edits.move(first, -1))
  assert.equal(rows[0].id, first)
  await changePrompts(dir, edits.state(first, 'sent'))
  rows = await changePrompts(dir, edits.edit(second, 'Changed', 'beta'))
  assert.equal(nextPrompt(rows, 'alpha'), null)
  assert.equal(nextPrompt(rows, 'beta').id, third)
  await assert.rejects(changePrompts(dir, edits.add('   ', null)), /Write the prompt/)
  await assert.rejects(changePrompts(dir, edits.edit('gone-gone', 'x', null)), /no longer/)
  rows = await changePrompts(dir, edits.remove(third))
  assert.deepEqual((await readPrompts(dir)).map(row => row.id), [first, second])
  assert.deepEqual(await readdir(dir), ['prompts.json'])
})

test('changes made at the same time all stay', async t => {
  const dir = await folder(t)
  await Promise.all(Array.from({ length: 25 }, (_, n) => changePrompts(dir, edits.add(`Prompt ${n}`, null))))
  assert.equal((await readPrompts(dir)).length, 25)
})

test('a lock left by a crash is ignored, a damaged list is kept beside the new one', async t => {
  const dir = await folder(t)
  await writeFile(join(dir, 'prompts.lock'), ''); const old = new Date(Date.now() - 60_000); await utimes(join(dir, 'prompts.lock'), old, old)
  await writeFile(join(dir, 'prompts.json'), '{"schema":1,"prom')
  await assert.rejects(readPrompts(dir), /damaged/)
  assert.equal((await changePrompts(dir, edits.add('Fresh', null))).length, 1)
  assert.ok((await readdir(dir)).some(name => name.startsWith('prompts.damaged-')))
  await writeFile(join(dir, 'prompts.json'), '{"schema":2,"prompts":[]}')
  await assert.rejects(changePrompts(dir, edits.add('x', null)), /newer LEVI/)
  assert.equal(await readFile(join(dir, 'prompts.json'), 'utf8'), '{"schema":2,"prompts":[]}')
})

test('limits come back after a restart', async t => {
  const dir = await folder(t)
  assert.deepEqual(await readLimits(dir), { signals: [], usage: [] })
  const kept = { signals: [{ spaceId: 'alpha', spaceName: 'Alpha', message: 'limit reached', seenAtUnix: 5, resetAtUnix: 9 }], usage: [{ spaceId: 'alpha', spaceName: 'Alpha', seenAtUnix: 5, meters: [{ name: 'Session', used: 40, resetAtUnix: null }] }] }
  await writeLimits(dir, kept)
  assert.deepEqual(await readLimits(dir), { signals: [{ spaceId: 'alpha', spaceName: 'Alpha', seenAtUnix: 5, message: 'limit reached', resetAtUnix: 9 }], usage: kept.usage })
})

test('finds Command Center only where it really is', async t => {
  const dir = await folder(t), exe = join(dir, 'levi-command-center.exe')
  assert.equal(await commandCenter(dir), null)
  const card = executable => writeFile(join(dir, 'command-center.json'), JSON.stringify({ schema: 1, app: 'command-center', version: '0.3.0', executable }))
  await card(exe); assert.equal(await commandCenter(dir), null)
  await writeFile(exe, ''); assert.equal((await commandCenter(dir)).executable, exe)
  await mkdir(join(dir, 'x')); await writeFile(join(dir, 'x', 'calc.exe'), ''); await card(join(dir, 'x', 'calc.exe')); assert.equal(await commandCenter(dir), null)
  const own = browserCard({ version: '1', executable: 'C:\\x.exe', profiles: [{ id: 'a', name: 'A', avatar: 'A', accent: '#000000', secret: 1 }] })
  assert.deepEqual(own.spaces, [{ id: 'a', name: 'A', avatar: 'A', accent: '#000000' }])
})
