/* LEVI AI may read a page only after the person taps a page action. */
/* global browser */
const levi = browser.runtime.connectNative('levi-reader')
const styleId = 'levi-page-look'
function setLook(look) {
  document.getElementById(styleId)?.remove()
  if (!['a', 'b', 'c'].includes(look)) return
  const dark = look === 'c'
  const page = look === 'a' ? '#f5f1e8' : '#efeaf8'
  const card = look === 'a' ? '#fffdf7' : '#ffffff'
  const ink = dark ? '#f5f1e8' : '#17141b'
  const accent = look === 'a' ? '#d94f45' : '#6945c8'
  const style = document.createElement('style')
  style.id = styleId
  style.textContent = `
    :root { color-scheme: ${dark ? 'dark' : 'light'} !important; --levi-page: ${dark ? '#0e0e13' : page}; --levi-card: ${dark ? '#1b1b24' : card}; --levi-ink: ${ink}; --levi-accent: ${accent}; }
    html, body { background-color: var(--levi-page) !important; color: var(--levi-ink) !important; }
    body { background-image: radial-gradient(ellipse at 10% 0%, ${dark ? '#5440a822' : '#b7a6ff24'}, transparent 48%) !important; }
    main, article, [role="main"], dialog, aside, nav, section, [role="dialog"], [role="article"] { color: var(--levi-ink); }
    a { color: ${dark ? '#b7a6ff' : '#4d37ad'} !important; }
    button, input:not([type=checkbox]):not([type=radio]), select, textarea { border-radius: ${look === 'a' ? '4px' : '9px'} !important; }
    ${look === 'a' ? 'button, input:not([type=checkbox]):not([type=radio]), select, textarea { border-color: #17141b !important; box-shadow: 3px 3px 0 #17141b !important; }' : ''}
    ${dark ? 'img, video, canvas, iframe { color-scheme: light; }' : ''}
  `
  document.documentElement.append(style)
}
levi.onMessage.addListener(message => { if (message?.type === 'set-look') setLook(message.look) })
levi.onMessage.addListener(message => {
  if (message?.type !== 'read-page' || typeof message.requestId !== 'string') return
  const main = [...document.querySelectorAll('article, main, [role="main"]')]
    .sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0]
  const text = String(main && (main.innerText || '').length > 600 ? main.innerText : document.body?.innerText || '')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim().slice(0, 60_000)
  levi.postMessage({ type: 'page-text', requestId: message.requestId, title: document.title, url: location.href, text })
})
let selectionTimer = 0
document.addEventListener('selectionchange', () => {
  clearTimeout(selectionTimer)
  selectionTimer = setTimeout(() => {
    const text = String(window.getSelection()?.toString() || '').trim().slice(0, 8_000)
    levi.postMessage({ type: 'selection', text, url: location.href })
  }, 200)
})
