import test from 'node:test'
import assert from 'node:assert/strict'
import { extensionCompatibility } from '../electron/compatibility.mjs'

test('reports extension dependencies without promising compatibility', () => {
  assert.match(extensionCompatibility({})[0], /unverified/)
  const notes = extensionCompatibility({ permissions: ['proxy', 'webRequestBlocking'], action: { default_popup: 'ui.html' } }).join(' ')
  for (const flag of ['toolbar', 'proxy', 'Network']) assert.ok(notes.includes(flag))
})
