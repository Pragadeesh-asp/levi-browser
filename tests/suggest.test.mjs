import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isRemoteSuggestionQuery,
  localSuggestionRows,
  parseSearchSuggestions,
  remoteSuggestionRows,
  searchSuggestionEndpoint,
  SUGGESTION_BODY_LIMIT,
} from '../electron/suggest.mjs'

const GOOGLE = 'https://www.google.com/search?q={query}'
const DDG = 'https://duckduckgo.com/?q={query}'

const visit = (url, title) => ({ url, title, visitedAt: 1 })
const bookmark = (url, title) => ({ url, title, addedAt: 1 })

test('local suggestions put the action Enter will take first', () => {
  const search = localSuggestionRows('weather in Chennai', GOOGLE)
  assert.equal(search[0].kind, 'search')
  assert.equal(search[0].url, 'https://www.google.com/search?q=weather%20in%20Chennai')

  const website = localSuggestionRows('github.com/rust-lang', GOOGLE)
  assert.deepEqual(website.map(row => row.kind), ['site', 'search'])
  assert.equal(website[0].url, 'https://github.com/rust-lang')
  assert.equal(website[0].title, 'github.com/rust-lang')

  const local = localSuggestionRows('localhost:3000', GOOGLE)
  assert.equal(local[0].kind, 'site')
  assert.equal(local[0].url, 'http://localhost:3000/')

  assert.deepEqual(localSuggestionRows('javascript:alert(1)', GOOGLE), [])
})

test('this Space history and bookmarks appear below the primary row', () => {
  const history = [
    visit('https://github.com/rust-lang/rust', 'GitHub Rust'),
    visit('https://news.example.com/today', 'Example daily news'),
  ]
  const bookmarks = [
    bookmark('https://example.com/news', 'Saved news'),
    bookmark('https://example.com/news/', 'Duplicate saved news'),
  ]

  const exact = localSuggestionRows('github', GOOGLE, history, bookmarks)
  assert.deepEqual(exact.slice(0, 2).map(row => row.kind), ['site', 'search'])
  assert.equal(exact[0].url, 'https://github.com/')

  const prefix = localSuggestionRows('gith', GOOGLE, history, bookmarks)
  assert.deepEqual(prefix.slice(0, 2).map(row => row.kind), ['search', 'history'])
  assert.equal(prefix[1].title, 'GitHub Rust')

  const news = localSuggestionRows('news', GOOGLE, history, bookmarks)
  assert.equal(news[0].kind, 'search')
  assert.deepEqual(news.slice(1).map(row => row.kind), ['history', 'bookmark'])
  assert.equal(news[2].title, 'Duplicate saved news')
  const saved = localSuggestionRows('saved', GOOGLE, history, bookmarks)
  assert.deepEqual(saved.slice(1).map(row => row.kind), ['bookmark'])
  assert.equal(saved[1].title, 'Duplicate saved news')
  assert.ok(news.length <= 1 + 4)
})

test('short matches and subdomain names never replace the default search action', () => {
  const pages = [visit('https://news.example.com/story', 'News today')]
  assert.equal(localSuggestionRows('ne', GOOGLE, pages)[0].kind, 'search')
  assert.equal(localSuggestionRows('news', GOOGLE, pages)[0].kind, 'search')
  assert.equal(localSuggestionRows('news', GOOGLE, pages)[1].kind, 'history')
})

test('invalid search settings do not block a website row', () => {
  const rows = localSuggestionRows('example.com', 'javascript:{query}')
  assert.deepEqual(rows.map(row => row.kind), ['site'])
  assert.deepEqual(localSuggestionRows('search words', 'javascript:{query}'), [])
})

test('remote suggestions only accept ordinary, non-address search text', () => {
  for (const input of [
    'github.com', 'node.js', 'https://github.com/a', 'localhost:3000', 'me@example.com',
    'C:\\Users\\me\\secret', 'my bank 123456789012', '4111 1111 1111 1111 5',
    'javascript:alert(1)', 'a', '   ', 'x'.repeat(40), 'ghp_1234567890abcdefghijklmnop',
  ]) assert.equal(isRemoteSuggestionQuery(input), false, `${input} should stay local`)

  for (const input of ['github', 'weather in Chennai', 'what is rust?', 'c++ tutorial', 'iphone 15 price', 'எப்படி']) {
    assert.equal(isRemoteSuggestionQuery(input), true, `${input} should be eligible`)
  }
})

test('suggestion endpoint selection is limited to built-in providers and encodes the query', () => {
  const google = new URL(searchSuggestionEndpoint('Google', 'a&b c'))
  assert.equal(google.hostname, 'suggestqueries.google.com')
  assert.equal(google.searchParams.get('q'), 'a&b c')
  assert.equal(new URL(searchSuggestionEndpoint('DuckDuckGo', 'rust')).hostname, 'ac.duckduckgo.com')
  assert.equal(new URL(searchSuggestionEndpoint('Bing', 'rust')).hostname, 'api.bing.com')
  assert.equal(searchSuggestionEndpoint('custom', 'rust'), null)
})

test('parser supports OpenSearch and DuckDuckGo formats and bounds results', () => {
  assert.deepEqual(
    parseSearchSuggestions('["rust",["rust","rust lang","Rust Book","rust lang","bad\\nline"]]', 'Rust'),
    ['rust lang', 'Rust Book'],
  )
  assert.deepEqual(
    parseSearchSuggestions('[{"phrase":"github"},{"phrase":"github login"}]', 'gith'),
    ['github', 'github login'],
  )
  assert.deepEqual(parseSearchSuggestions('not json', 'term'), [])
  const list = Array.from({ length: 20 }, (_, index) => `"term ${index}"`).join(',')
  assert.equal(parseSearchSuggestions(`["term",[${list}]]`, 'term').length, 6)
})

test('remote requests use only an allowlisted engine and omit credentials and redirects', async () => {
  const calls = []
  const fetcher = async (url, options) => {
    calls.push({ url: new URL(url), options })
    return new Response('["git",["github","gitlab"]]', {
      headers: { 'content-type': 'application/json' },
    })
  }

  const rows = await remoteSuggestionRows('git', DDG, fetcher)
  assert.deepEqual(rows.map(row => row.title), ['github', 'gitlab'])
  assert.equal(new URL(rows[1].url).searchParams.get('q'), 'gitlab')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url.hostname, 'ac.duckduckgo.com')
  assert.equal(calls[0].options.credentials, 'omit')
  assert.equal(calls[0].options.redirect, 'manual')
  assert.equal(calls[0].options.cache, 'no-store')

  await remoteSuggestionRows('github', 'https://duckduckgo.com.evil.example/?q={query}', fetcher)
  await remoteSuggestionRows('github.com', DDG, fetcher)
  await remoteSuggestionRows('me@example.com', DDG, fetcher)
  assert.equal(calls.length, 1)
})

test('remote suggestions ignore redirects, invalid content, and oversized bodies', async () => {
  const redirect = async () => new Response(null, { status: 302, headers: { location: 'https://example.com/' } })
  assert.deepEqual(await remoteSuggestionRows('git', DDG, redirect), [])

  const wrongType = async () => new Response('["git",["github"]]', { headers: { 'content-type': 'text/html' } })
  assert.deepEqual(await remoteSuggestionRows('git', DDG, wrongType), [])

  const huge = async () => new Response('x'.repeat(SUGGESTION_BODY_LIMIT + 1), { headers: { 'content-type': 'application/json' } })
  assert.deepEqual(await remoteSuggestionRows('git', DDG, huge), [])
})
