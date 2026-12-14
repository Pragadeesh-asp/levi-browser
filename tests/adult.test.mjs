import test from 'node:test'
import assert from 'node:assert/strict'
import { isAdultHost, safeSearch } from '../electron/adult.mjs'

test('adult sites are found by list, name and ending, not by parts of other words', () => {
  const listed = new Set(['listed.example', 'co.uk'])
  for (const host of ['listed.example', 'www.listed.example', 'pornhub.com', 'www.xvideos.com', 'anything.xxx', 'free-porn.net', 'm.youporn.com']) assert.equal(isAdultHost(host, listed), true, host)
  for (const host of ['notlisted.example', 'example.co.uk', 'pornic.fr', 'siriporn.com', 'antiporn.org', 'stop-porn.org', 'essex.ac.uk', 'google.com']) assert.equal(isAdultHost(host, listed), false, host)
})

test('searches are made strict once, and other pages are left alone', () => {
  const google = safeSearch('https://www.google.co.in/search?q=a+b&udm=2')
  assert.equal(new URL(google).searchParams.get('safe'), 'active')
  assert.equal(new URL(google).searchParams.get('udm'), '2')
  assert.equal(safeSearch(google), null)
  assert.match(safeSearch('https://duckduckgo.com/?q=x'), /kp=1/)
  assert.match(safeSearch('https://www.bing.com/search?q=x&adlt=off'), /adlt=strict/)
  for (const url of ['https://www.google.com/', 'https://mail.google.com/search?q=x', 'https://example.com/search?q=x', 'nonsense']) assert.equal(safeSearch(url), null, url)
})
