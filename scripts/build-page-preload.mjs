// Bundles the script that runs beside website code, plus the cookie-banner rules the main
// process hands to it. Sandboxed preloads can't import packages, so it has to be one file.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { build } from 'rolldown'

const source = dirname(dirname(createRequire(import.meta.url).resolve('@duckduckgo/autoconsent')))
await mkdir('dist', { recursive: true })
await build({
  input: 'electron/page/preload.mjs', external: ['electron'], platform: 'browser',
  output: { file: 'dist/page-preload.cjs', format: 'cjs', minify: true },
})
await build({
  input: 'electron/page/consent-rules.mjs', platform: 'browser',
  output: { file: 'dist/consent-rules.mjs', format: 'esm', minify: true },
})
await build({
  input: 'electron/page/reader.mjs', platform: 'browser',
  output: { file: 'dist/reader.js', format: 'iife', minify: true },
})
// Headings of a website shown in a LEVI theme use that theme's display font.
const fonts = { a: 'bricolage-grotesque', b: 'bricolage-grotesque', c: 'unbounded' }
for (const [look, name] of Object.entries(fonts)) await copyFile(`node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`, `dist/look-${look}.woff2`)
await copyFile(join(source, 'rules', 'compact-rules.json'), 'dist/consent-rules.json')
// MPL-2.0 asks that the licence and a link to the source travel with the app.
await writeFile('dist/autoconsent-LICENSE.txt', `Cookie banner rules: @duckduckgo/autoconsent, unmodified.\nSource: https://github.com/duckduckgo/autoconsent\n\n${await readFile(join(source, 'LICENSE'), 'utf8')}`)
console.log('page preload: built')
