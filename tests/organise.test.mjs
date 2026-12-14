import test from 'node:test'
import assert from 'node:assert/strict'
import { breakStep, focusCovers, orderTabs, outsideLink, ruleFor, siteCovers, tidyDue, engineEntry, historyMove } from '../electron/tabs.mjs'
import { clampRatio, pageLayout, peekLayout, railWidth, ratioAt, tabColumn } from '../electron/layout.mjs'
import { safeHttpUrl } from '../electron/core.mjs'
import { score } from '../src/command-search.ts'

const tab = (id, more = {}) => ({ id, pinned: false, group: null, pair: null, ...more })
const ids = tabs => orderTabs(tabs).map(item => item.id).join('')

test('tabs keep pins first and groups and split pairs together', () => {
  assert.equal(ids([tab('a'), tab('b', { pinned: true }), tab('c')]), 'bac')
  const group = { id: 'g' }
  assert.equal(ids([tab('a', { group }), tab('b'), tab('c', { group })]), 'acb')
  const left = tab('l', { group }), right = tab('r')
  left.pair = right.pair = { left, right }
  assert.equal(ids([right, tab('x'), left]), 'lrx')
  assert.equal(right.group, group)
  assert.equal(ids([tab('p', { pinned: true, group }), tab('q', { group })]), 'pq')
})

test('a site rule covers its subdomains, and the most exact rule wins', () => {
  assert.equal(siteCovers('github.com', 'https://gist.github.com/x'), true)
  assert.equal(siteCovers('github.com', 'https://www.github.com/'), true)
  assert.equal(siteCovers('github.com', 'https://notgithub.com/'), false)
  assert.equal(siteCovers('github.com', 'https://github.com.example.net/'), false)
  const rules = [{ site: 'google.com', profileId: 'a' }, { site: 'mail.google.com', profileId: 'b' }]
  assert.equal(ruleFor(rules, 'https://mail.google.com/').profileId, 'b')
  assert.equal(ruleFor(rules, 'https://docs.google.com/').profileId, 'a')
  assert.equal(ruleFor(rules, 'not a url'), null)
})

test('only old tabs nobody needs are tidied away', () => {
  const now = 100 * 3_600_000, old = { currentUrl: 'https://a.test/', lastActiveAt: now - 73 * 3_600_000 }
  const due = (more, options = {}) => tidyDue({ ...tab('a'), ...old, ...more }, { now, hours: 72, shown: false, ...options })
  assert.equal(due({}), true)
  assert.equal(due({ lastActiveAt: now - 71 * 3_600_000 }), false)
  assert.equal(due({ pinned: true }), false)
  assert.equal(due({ pair: {} }), false)
  assert.equal(due({ currentUrl: null }), false)
  assert.equal(due({}, { shown: true }), false)
  assert.equal(due({}, { hours: 0 }), false)
})

test('focus covers its sites until it ends, except while one is allowed', () => {
  const focus = { until: 1000, sites: ['x.com'], allowed: {} }
  assert.equal(focusCovers(focus, 'https://x.com/a', 500), true)
  assert.equal(focusCovers(focus, 'https://netflix.com.test/', 500), false)
  assert.equal(focusCovers(focus, 'https://x.com/a', 1000), false)
  assert.equal(focusCovers({ ...focus, allowed: { 'x.com': 700 } }, 'https://x.com/a', 500), false)
  assert.equal(focusCovers({ ...focus, allowed: { 'x.com': 700 } }, 'https://x.com/a', 800), true)
})

test('break time counts use only, and time away starts it again', () => {
  assert.equal(breakStep(60, { seconds: 30, idle: 0, inUse: true }), 90)
  assert.equal(breakStep(60, { seconds: 30, idle: 0, inUse: false }), 60)
  assert.equal(breakStep(600, { seconds: 30, idle: 300, inUse: true }), 0)
})

test('only a web address passed by Windows counts as an outside link', () => {
  assert.equal(outsideLink(['levi.exe', '--', 'https://example.com/a'], safeHttpUrl), 'https://example.com/a')
  assert.equal(outsideLink(['levi.exe', '--space', 'https://example.com/'], safeHttpUrl), null)
  assert.equal(outsideLink(['levi.exe', 'file:///C:/a.html'], safeHttpUrl), null)
  assert.equal(outsideLink(['levi.exe', 'javascript:alert(1)'], safeHttpUrl), null)
  assert.equal(outsideLink(['levi.exe'], safeHttpUrl), null)
})

test('pages, side panel, side tabs and split halves never overlap', () => {
  for (const tabs of [0, tabColumn]) for (const panel of [null, 100, 900]) for (const ratio of [null, 0, 0.5, 1]) for (const width of [1000, 1920]) {
    const layout = pageLayout({ width, height: 800, top: 102, edge: 4, tabs, panel, ratio })
    let x = tabs
    if (panel !== null) { assert.ok(layout.panel.page.x >= x + railWidth); x += layout.panel.width }
    for (const page of layout.pages) {
      assert.ok(page.x >= x && page.width > 60, JSON.stringify({ tabs, panel, ratio, width, page }))
      x = page.x + page.width
    }
    assert.ok(x <= width)
    const { frame, page } = peekLayout(layout.area)
    assert.ok(frame.x >= layout.area.x && page.x >= frame.x && page.x + page.width <= frame.x + frame.width)
  }
  assert.equal(clampRatio(2), 0.8)
  assert.equal(clampRatio(NaN), 0.5)
  assert.equal(ratioAt(505, { x: 0, width: 1010 }), 0.5)
})

test('the command bar ranks exact names first and needs every word', () => {
  assert.ok(score('reading', 'Reading mode') > score('mode', 'Reading mode'))
  assert.ok(score('split', 'Split view') > score('split', 'Open beside', 'split two pages'))
  assert.equal(score('reading zebra', 'Reading mode'), 0)
  assert.equal(score('', 'Anything'), 1)
})

test('history follows what the page engine did', () => {
  const at = (index, length) => ({ index, length })
  assert.equal(historyMove(null, at(0, 1)), 'push')
  assert.equal(historyMove(at(0, 1), at(1, 2)), 'push')
  assert.equal(historyMove(at(2, 3), at(1, 3)), 'step')
  assert.equal(historyMove(at(1, 3), at(2, 3), { ahead: true }), 'step')
  assert.equal(historyMove(at(0, 2), at(1, 2), { ahead: false }), 'push') // a new page replaced what was ahead
  assert.equal(historyMove(at(1, 2), at(1, 2)), 'replace')
  assert.equal(historyMove(at(49, 50), at(49, 50)), 'push')
  assert.equal(historyMove(at(49, 50), at(49, 50), { same: true }), 'replace')
})

test('Back uses the engine only for the very page LEVI wants', () => {
  const list = ['https://a/', 'about:blank', 'https://b/', 'https://c/']
  assert.equal(engineEntry(list, 3, -1, 'https://b/'), 2)
  assert.equal(engineEntry(list, 2, -1, 'https://a/'), 0)
  assert.equal(engineEntry(list, 3, -1, 'https://a/'), -1)
  assert.equal(engineEntry(list, 0, 1, 'https://b/'), 2)
  assert.equal(engineEntry(list, 3, 1, 'https://d/'), -1)
})
