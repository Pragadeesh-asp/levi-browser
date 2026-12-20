import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRemovals } from '../electron/removals.mjs'

test('a locked Space folder is queued and removed at the next start', async () => {
  const root = await mkdtemp(join(tmpdir(), 'levi-'))
  const partition = join(root, 'session-data', 'Partitions', 'levi-space-work')
  await mkdir(partition, { recursive: true })
  const locked = async () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }) }
  assert.equal(await createRemovals(root, locked).queue('work'), true)
  await new Promise(resolve => setTimeout(resolve, 0))
  const next = createRemovals(root)
  await next.sweep(['alpha'])
  assert.equal(existsSync(partition), false)
  assert.equal(next.has('work'), false)
  await rm(root, { recursive: true, force: true })
})

test('a live Space is never swept', async () => {
  const root = await mkdtemp(join(tmpdir(), 'levi-'))
  const folder = join(root, 'profiles', 'alpha')
  await mkdir(folder, { recursive: true })
  await createRemovals(root, async () => {}).queue('alpha')
  await createRemovals(root).sweep(['alpha'])
  assert.equal(existsSync(folder), true)
  await rm(root, { recursive: true, force: true })
})

test('queue returns after persisting even when folder removal is slow', async () => {
  const root = await mkdtemp(join(tmpdir(), 'levi-'))
  let release
  const held = new Promise(resolve => { release = resolve })
  let started = false
  const removals = createRemovals(root, async () => { started = true; await held })
  const result = await Promise.race([
    removals.queue('slow').then(() => 'queued'),
    new Promise(resolve => setTimeout(() => resolve('blocked'), 1000)),
  ])
  release()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(result, 'queued')
  assert.equal(started, true)
  await rm(root, { recursive: true, force: true })
})

test('failed catalog commit keeps folders and protects the live Space on restart', async t => {
  const root = await mkdtemp(join(tmpdir(), 'levi-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, 'profiles', 'alpha')
  await mkdir(folder, { recursive: true })
  await assert.rejects(createRemovals(root).queue('alpha', async () => {
    assert.ok(existsSync(join(root, 'pending-removals.json')))
    throw new Error('catalog failure')
  }), /catalog failure/)
  await createRemovals(root).sweep(['alpha'])
  assert.ok(existsSync(folder))
})

test('failed queue writes block deletion even on retry', async t => {
  const root = await mkdtemp(join(tmpdir(), 'levi-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'pending-removals.json'))
  const removals = createRemovals(root)
  let committed = false
  for (let i = 0; i < 2; i++) await assert.rejects(removals.queue('alpha', async () => { committed = true }))
  assert.equal(committed, false)
})
