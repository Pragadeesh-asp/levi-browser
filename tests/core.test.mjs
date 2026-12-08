import test from 'node:test'
import assert from 'node:assert/strict'
import { describeNavigationError, hostnameOf, resolveAddress, safeHttpUrl, sameSite, validProfileId } from '../electron/core.mjs'

test('address resolution accepts only safe HTTP and HTTPS targets', () => {
  assert.equal(resolveAddress('example.com'), 'https://example.com/')
  assert.equal(resolveAddress('localhost:4173'), 'https://localhost:4173/')
  assert.equal(resolveAddress('http://example.com/a'), 'http://example.com/a')
  assert.equal(resolveAddress('hello world', 'https://duckduckgo.com/?q={query}'), 'https://duckduckgo.com/?q=hello%20world')
  assert.equal(resolveAddress('google'), 'https://www.google.com/search?q=google')
  assert.equal(resolveAddress('google', 'https://duckduckgo.com/?q={query}'), 'https://duckduckgo.com/?q=google')
  assert.equal(resolveAddress('best laptops', 'https://www.google.com/search?q={query}'), 'https://www.google.com/search?q=best%20laptops')
  assert.equal(resolveAddress('google.com'), 'https://google.com/')
  assert.throws(() => resolveAddress('javascript:alert(1)'))
  assert.throws(() => resolveAddress('https://user:pass@example.com'))
  assert.throws(() => resolveAddress('ftp://example.com'))
})

test('safe URL parsing and host extraction reject non-web protocols', () => {
  assert.equal(safeHttpUrl('https://example.org/path'), 'https://example.org/path')
  assert.equal(safeHttpUrl('file:///C:/secret'), null)
  assert.equal(safeHttpUrl('https://u:p@example.org'), null)
  assert.equal(hostnameOf('https://www.example.org/path'), 'www.example.org')
})

test('profile IDs and same-site comparison are scoped safely', () => {
  assert.equal(validProfileId('alpha-2'), true)
  assert.equal(validProfileId('../alpha'), false)
  assert.equal(sameSite('https://shop.example.co.uk', 'https://cdn.example.co.uk/a.js'), true)
  assert.equal(sameSite('https://example.co.uk', 'https://example.com'), false)
  assert.equal(sameSite('https://localhost:4173', 'http://localhost:3000'), true)
})

test('navigation failures explain DNS and certificate errors without weakening security', () => {
  assert.equal(
    describeNavigationError(-105, 'ERR_NAME_NOT_RESOLVED', 'https://www.example.com/'),
    "LEVI couldn't find www.example.com. Check the address and your internet or DNS connection. (ERR_NAME_NOT_RESOLVED)",
  )
  assert.match(describeNavigationError(-202, 'ERR_CERT_AUTHORITY_INVALID', 'https://example.com/'), /certificate could not be verified/)
  assert.match(describeNavigationError(-118, 'ERR_TIMED_OUT', 'https://example.com/'), /timed out/)
})
