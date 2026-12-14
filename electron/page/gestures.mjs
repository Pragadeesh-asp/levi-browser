// Mouse gestures: hold the right button, draw, let go. The shape goes to LEVI, which decides what
// it does. Pages that use the right button themselves (maps, drawing apps) keep it.
import { ipcRenderer } from 'electron'

const names = { L: 'Back', R: 'Forward', D: 'New tab', U: 'Reload', DR: 'Close tab', DL: 'Reopen closed tab' }
const step = 28
let stroke = null, spoiled = false

function layer() {
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' })
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important'
  const canvas = document.createElement('canvas'), label = document.createElement('div')
  canvas.width = innerWidth; canvas.height = innerHeight
  canvas.style.cssText = 'position:absolute;inset:0'
  label.style.cssText = 'position:absolute;left:50%;top:45%;transform:translate(-50%,-50%);padding:12px 20px;border:3px solid #121212;border-radius:14px;background:#FFD84D;color:#121212;font:800 20px/1.1 system-ui,sans-serif;box-shadow:5px 5px 0 #121212'
  root.append(canvas, label); document.documentElement.append(host)
  return { host, label, pen: canvas.getContext('2d') }
}
function draw(x, y) {
  const { pen } = stroke.layer
  for (const [width, colour] of [[8, '#121212'], [4, '#FFD84D']]) {
    pen.beginPath(); pen.lineCap = 'round'; pen.lineWidth = width; pen.strokeStyle = colour
    pen.moveTo(stroke.px, stroke.py); pen.lineTo(x, y); pen.stroke()
  }
  stroke.px = x; stroke.py = y
}
function drop() { stroke?.layer?.host.remove(); stroke = null }

// Last in line, so a page that handles the press itself has already said so.
window.addEventListener('mousedown', event => {
  spoiled = false
  if (event.button !== 2) { if (stroke) { drop(); spoiled = true } return }
  if (!event.isTrusted || event.defaultPrevented || event.ctrlKey || event.shiftKey || event.altKey || event.composedPath()[0]?.tagName === 'CANVAS') return
  let on = false
  try { on = ipcRenderer.sendSync('levi:gestures') } catch { /* LEVI is closing. */ }
  if (on) stroke = { x: event.clientX, y: event.clientY, px: event.clientX, py: event.clientY, shape: '', layer: null }
})
window.addEventListener('mousemove', event => {
  if (!stroke || !event.isTrusted) return
  if (!(event.buttons & 2)) { drop(); return } // Let go outside the window.
  const dx = event.clientX - stroke.x, dy = event.clientY - stroke.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= step) {
    const way = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'R' : 'L' : dy > 0 ? 'D' : 'U'
    if (stroke.shape.at(-1) !== way) stroke.shape += way
    stroke.x = event.clientX; stroke.y = event.clientY
    stroke.layer ??= layer()
    stroke.layer.label.textContent = names[stroke.shape] ?? 'No action'
  }
  if (stroke.layer) draw(event.clientX, event.clientY)
}, true)
window.addEventListener('mouseup', event => {
  if (event.button !== 2 || !stroke || !event.isTrusted) return
  const { shape } = stroke
  drop()
  if (!shape) return
  spoiled = true
  if (names[shape]) ipcRenderer.send('levi:gesture', shape)
}, true)
// Windows shows the page menu when the button is let go; after a drawing it stays closed.
window.addEventListener('contextmenu', event => {
  if (!spoiled || !event.isTrusted) return
  event.preventDefault(); event.stopImmediatePropagation(); spoiled = false
}, true)
window.addEventListener('blur', drop)
