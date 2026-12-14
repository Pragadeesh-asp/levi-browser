import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanEntry, fitsSite, health, isWeak, loginsFor, makePassword, mergeEntries, parseCsv, readExport, siteOrigin, toCsv, weigh } from '../electron/vault.mjs'

const entry = (origin, username, password) => cleanEntry({ origin, username, password })

test('a password only fits the site it was saved for', () => {
  const yes = [['https://a.com', 'https://a.com/login'], ['https://www.a.com', 'https://a.com'], ['http://a.com', 'https://a.com'], ['https://a.com:8443', 'https://a.com:8443/x']]
  const no = [['https://a.com', 'http://a.com'], ['https://a.com', 'https://b.a.com'], ['https://b.a.com', 'https://a.com'], ['https://a.com', 'https://a.com.evil.com'], ['https://a.com', 'https://evil.com/a.com'],
    ['https://a.com', 'https://a.com@evil.com'], ['https://a.com', 'https://a.com:8443'], ['https://a.com', 'https://аa.com'], ['https://a.com', 'file:///a.com'], ['https://a.com', 'about:blank'], ['https://a.com', '']]
  for (const [a, b] of yes) assert.equal(fitsSite(a, b), true, `${a} ${b}`)
  for (const [a, b] of no) assert.equal(fitsSite(a, b), false, `${a} ${b}`)
})

test('site addresses are cleaned', () => {
  assert.equal(siteOrigin('Example.com/login?x=1'), 'https://example.com')
  assert.equal(siteOrigin('localhost:8080/x'), 'https://localhost:8080')
  for (const bad of ['android://abc@com.app/', 'javascript:alert(1)', 'file:///c:/x', '', null]) assert.equal(siteOrigin(bad), null, String(bad))
})

test('a typed login is saved, updated or already known', () => {
  const list = [entry('https://a.com', 'asha', 'one'), entry('https://b.com', 'asha', 'two')]
  assert.equal(weigh(list, { origin: 'https://a.com', username: 'Asha', password: 'one' }).what, 'known')
  assert.equal(weigh(list, { origin: 'https://a.com', username: 'asha', password: 'new' }).entry, list[0])
  assert.equal(weigh(list, { origin: 'https://a.com', username: 'ravi', password: 'one' }).what, 'save')
  assert.equal(weigh(list, { origin: 'https://a.com', username: '', password: 'new' }).what, 'update')
  assert.equal(weigh(list, { origin: 'https://c.com', username: 'asha', password: 'one' }).what, 'save')
  assert.deepEqual(loginsFor(list, 'https://a.com/x').map(item => item.password), ['one'])
})

test('weak and reused passwords are found', () => {
  for (const weak of ['short1!', 'Password123', 'P@ssw0rd!', 'aaaaaaaaaaaa', 'qwerty123', 'abcdefghijkl', 'sunshine2024']) assert.equal(isWeak(weak), true, weak)
  assert.equal(isWeak('ashakumar99', { username: 'ashakumar@mail.com' }), true)
  for (const strong of ['correct horse battery', 'T7#vLq9!wZ2p', makePassword(), makePassword({ length: 14, symbols: false })]) assert.equal(isWeak(strong), false, strong)
  const list = [entry('https://a.com', 'x', 'T7#vLq9!wZ2p'), entry('https://b.com', 'x', 'T7#vLq9!wZ2p'), entry('https://www.a.com', 'y', 'T7#vLq9!wZ2p')]
  assert.equal(health(list).get(list[0].id).reused, 1)
})

test('made passwords use every kind of character', () => {
  for (let i = 0; i < 200; i++) assert.match(makePassword({ length: 8 }), /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[-_.!*#@+=]).{8}$/)
  assert.equal(makePassword({ length: 500 }).length, 64)
  assert.match(makePassword({ symbols: false }), /^[a-zA-Z\d]{20}$/)
})

test('exports from other browsers are read', () => {
  const chrome = readExport('\uFEFFname,url,username,password,note\r\nShop,https://shop.com/login,me@x.com,"a,""b""\nc",hi\r\nApp,android://k@com.app/,me,pw,\r\nEmpty,https://e.com/,me,,\r\n')
  assert.equal(chrome.skipped, 2)
  assert.deepEqual([chrome.entries[0].origin, chrome.entries[0].username, chrome.entries[0].password, chrome.entries[0].note], ['https://shop.com', 'me@x.com', 'a,"b"\nc', 'hi'])
  const firefox = readExport('"url","username","password","httpRealm","formActionOrigin","guid"\n"https://f.org","u","p1",,"https://f.org","{1}"')
  assert.equal(firefox.entries[0].password, 'p1')
  assert.throws(() => readExport('a,b\n1,2'))
})

test('importing keeps saved passwords unless told to replace them', () => {
  const list = [entry('https://a.com', 'x', 'old')], incoming = [entry('https://a.com', 'X', 'new'), entry('https://b.com', 'x', '1'), entry('https://b.com', 'x', '1')]
  const kept = mergeEntries(list, incoming)
  assert.deepEqual([kept.added, kept.same, kept.different, kept.entries[0].password], [1, 1, 1, 'old'])
  assert.equal(mergeEntries(list, incoming, true).entries[0].password, 'new')
  assert.equal(list[0].password, 'old')
})

test('an export comes back unchanged', () => {
  const list = [entry('https://a.com', 'x,"y"', '=1+1 "q",\n z'), entry('http://b.com:81', '', ' spaces ')]
  assert.deepEqual(readExport(toCsv(list)).entries.map(item => [item.origin, item.username, item.password]), list.map(item => [item.origin, item.username, item.password]))
  assert.equal(parseCsv(toCsv(list)).length, 3)
})
