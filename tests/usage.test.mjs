import assert from 'node:assert/strict'
import test from 'node:test'
import { memoryOf, processMemory } from '../electron/usage-sums.mjs'

test('a process shared by pages is split, so the tabs add up to what is used', () => {
  const memory = processMemory([{ pid: 1, memory: { privateBytes: 300, workingSetSize: 900 } }, { pid: 2, memory: { privateBytes: 100 } }, { pid: 3, memory: { workingSetSize: 50 } }])
  const each = memoryOf(new Map([['a', [1, 2]], ['b', [1]], ['asleep', []]]), memory.of)
  assert.deepEqual(each.get('a'), { bytes: 250 * 1024, shared: 1 })
  assert.deepEqual(each.get('b'), { bytes: 150 * 1024, shared: 1 })
  assert.deepEqual(each.get('asleep'), { bytes: 0, shared: 0 })
  assert.equal(memory.all, 450 * 1024)
})
test('a frame in the same process counts once, and a process that is gone counts as nothing', () => {
  const each = memoryOf(new Map([['a', [7, 7, 9]]]), pid => pid === 7 ? 10 : 0)
  assert.deepEqual(each.get('a'), { bytes: 10, shared: 0 })
})
