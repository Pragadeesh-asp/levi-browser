import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'

// Generate a self-contained page. Only fixed error codes and local assets enter it.
const js = stripTypeScriptTypes(readFileSync('src/tide.ts', 'utf8')).replace('export function mountTide', 'function mountTide')
const css = readFileSync('src/neo/tide.css','utf8').replace(/\/fonts\/[\w-]+\.woff2/g, path =>
  'data:font/woff2;base64,' + readFileSync('public'+path,'base64'))
const dir = process.argv[2]
mkdirSync(dir,{recursive:true})
writeFileSync(join(dir,'beach.html'),`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:">
<style>
*{box-sizing:border-box}body{margin:0;background:#91e0ee}
section{position:absolute;inset:0;overflow:auto}
${css}
@media(max-width:600px){
.tide .navigation-error-card h1{font-size:clamp(32px,11vw,54px)}
.tide .navigation-error-card p{width:76%;max-height:16cqh;font-size:15px}
.tide .navigation-error-card{padding-top:4cqh}
.tide .navigation-error-actions button{min-height:44px}
.tide-dock button{width:46px;height:46px}
.tide-dock{bottom:2cqh}
}
</style>
<section class="navigation-error"><article class="navigation-error-card">
<div class="eyebrow" id="navigation-error-kind"></div><h1>Lost at sea</h1><p></p>
<div class="navigation-error-actions"><button id="navigation-error-retry">Try again</button><button class="tide-home">Home</button></div>
</article></section>
<script>
${js}
const word='__CODE__'
document.querySelector('p').textContent={DNS:'We couldn’t find this address. Check the spelling and try again.',OFF:'You’re offline. Reconnect and try again.',SOS:'This site didn’t respond. Check your connection and try again.','408':'The connection timed out. Try again in a moment.'}[word]
document.querySelector('#navigation-error-retry').onclick=()=>location.href='https://beach.invalid/retry'
document.querySelector('.tide-home').onclick=()=>location.href='https://beach.invalid/home'
mountTide(document.querySelector('section'),word,()=>__PAUSED__||matchMedia('(prefers-reduced-motion: reduce)').matches)
</script></html>`)
