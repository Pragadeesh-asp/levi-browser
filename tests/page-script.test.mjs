import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { pageScript } from '../electron/filters.mjs'

// Shaped like the filter lists' scripts: each keeps the untouched function, then wraps it.
const wrap = name => `if (typeof scriptletGlobals === 'undefined') { var scriptletGlobals = {}; };function safeSelf(){ return scriptletGlobals.safeSelf ??= { stringify: JSON.stringify } };(function(){ const safe = safeSelf(), before = JSON.stringify; JSON.stringify = function(...a){ safe.stringify('${name}'); return before.apply(JSON, a) } })()`
function run(code) {
  const page = vm.createContext({})
  vm.runInContext('var calls = 0; { const real = JSON.stringify; JSON.stringify = (...a) => { calls++; return real(...a) } }', page)
  vm.runInContext(code, page)
  vm.runInContext('calls = 0; JSON.stringify({})', page)
  return page
}

test('the scripts of a page share the untouched functions, so their work does not double', () => {
  const names = Array.from({ length: 8 }, (_, i) => `s${i}`)
  assert.equal(run(names.map(name => `(() => { ${wrap(name)} })()`).join(';')).calls, 256) // Each on its own.
  assert.equal(run(pageScript(names.map(wrap))).calls, 9)
})
test('the same script runs once, a broken one is left out, and the page sees none of it', () => {
  const page = run(pageScript([wrap('a'), wrap('a'), 'this is ( not a script', 'throw new Error("no")', 'globalThis.last = true']))
  assert.equal(page.calls, 2)
  assert.equal(page.last, true)
  assert.equal(vm.runInContext('typeof scriptletGlobals', page), 'undefined')
  assert.equal(pageScript([]), '')
})
