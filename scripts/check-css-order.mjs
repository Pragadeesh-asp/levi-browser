// Fails the build when a page would load more than one stylesheet: with several, the
// bundler's order can put the old base styles after the current design.
import { readdirSync, readFileSync } from 'node:fs'

const pages = readdirSync('dist').filter(name => name.endsWith('.html'))
const bad = pages.filter(name => (readFileSync(`dist/${name}`, 'utf8').match(/rel="stylesheet"/g) ?? []).length !== 1)
if (!pages.length || bad.length) {
  console.error(`Each page must load exactly one stylesheet. Check: ${bad.join(', ') || 'no pages were built'}`)
  process.exit(1)
}
console.log(`css order: ${pages.length} pages, one stylesheet each`)
