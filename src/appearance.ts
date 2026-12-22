
/* Theme, motion and Space colour for every LEVI Browser page.
 * The choice is saved in localStorage. The launcher and every Space's toolbar share one
 * WebView2 profile, so a change in one window reaches the others through the
 * `storage` event. */
import { scenes } from './scenes'

// Leave page content and functional loading indicators alone.
function syncWindowMotion() {
  document.documentElement.classList.toggle('window-resting', document.hidden || !document.hasFocus())
}
window.addEventListener('blur', syncWindowMotion)
window.addEventListener('focus', syncWindowMotion)
document.addEventListener('visibilitychange', syncWindowMotion)
syncWindowMotion()

export type ThemeId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f'
export const themes: { id: ThemeId; name: string; detail: string }[] = [
  { id: 'b', name: 'Frosted Brutal', detail: 'Frosted panels over your Space colour' },
  { id: 'a', name: 'Sticker Lab', detail: 'Cream, bold outlines, hard shadows' },
  { id: 'c', name: 'Night Glass', detail: 'Dark smoked glass, coloured shadows' },
  { id: 'd', name: 'Night Watch', detail: 'A sleeping city and its quiet hero' },
  { id: 'e', name: 'Last Dawn', detail: 'The morning after the world ended' },
  { id: 'f', name: 'Neon Arcade', detail: 'A coin-op sunset that never sets' },
]
const themeKey = 'levi-theme'
const motionKey = 'levi-motion'

/** Colours offered for a Space. All are light enough for black text at 7:1 or better. */
export const spacePalette = ['#FF7A6B', '#6ED3C5', '#B7A6FF', '#FFD84D', '#8CC4FF', '#F7A8C8', '#A6E36E', '#FFB067']

function stored(key: string) { try { return localStorage.getItem(key) } catch { return null } }
function store(key: string, value: string) { try { localStorage.setItem(key, value) } catch { /* storage unavailable */ } }

export function currentTheme(): ThemeId {
  const value = stored(themeKey)
  return themes.find(theme => theme.id === value)?.id ?? 'b'
}
export function motionOn() { return stored(motionKey) !== 'off' }
export function reducedMotion() { return !motionOn() || window.matchMedia('(prefers-reduced-motion: reduce)').matches }

const listeners = new Set<() => void>()
export function onAppearanceChange(callback: () => void) { listeners.add(callback) }

export function applyAppearance() {
  document.documentElement.dataset.theme = currentTheme()
  document.documentElement.toggleAttribute('data-dark', !['a', 'b'].includes(currentTheme()))
  document.documentElement.dataset.motion = motionOn() ? 'on' : 'off'
  for (const callback of listeners) callback()
}
export function setTheme(id: ThemeId) { store(themeKey, id); applyAppearance() }
export function setMotion(on: boolean) { store(motionKey, on ? 'on' : 'off'); applyAppearance() }
window.addEventListener('storage', event => { if (event.key === themeKey || event.key === motionKey) applyAppearance() })
applyAppearance()

/* ---------- Space colour ---------- */
type Rgb = [number, number, number]
function parseHex(hex: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const n = parseInt(match[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function luminance([r, g, b]: Rgb) {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
export function contrast(a: Rgb, b: Rgb) {
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const ink: Rgb = [0x12, 0x12, 0x12]
const toHex = (rgb: Rgb) => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()

/** The chosen colour, mixed towards white just enough for black text on it to reach 7.5:1. */
export function spaceFill(accent: string) {
  const rgb = parseHex(accent) ?? [0x8C, 0xC4, 0xFF]
  for (let mix = 0; mix <= 1; mix += 0.04) {
    const candidate: Rgb = [rgb[0] + (255 - rgb[0]) * mix, rgb[1] + (255 - rgb[1]) * mix, rgb[2] + (255 - rgb[2]) * mix]
    if (contrast(candidate, ink) >= 7.5) return toHex(candidate)
  }
  return '#FFFFFF'
}

export function applySpaceColour(accent: string, element: HTMLElement = document.documentElement) {
  const safe = parseHex(accent) ? accent.toUpperCase() : '#8CC4FF'
  element.style.setProperty('--space', safe)
  element.style.setProperty('--space-fill', spaceFill(safe))
  element.style.setProperty('--space-ink', '#121212')
}

/* ---------- Building blocks shared by the toolbar and the launcher ---------- */

export function backdrop() {
  const layer = document.createElement('div')
  layer.className = 'neo-backdrop'
  layer.setAttribute('aria-hidden', 'true')
  layer.innerHTML = '<div class="dots"></div><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div class="blob b4"></div><div class="corner y"></div><div class="corner p"></div><div class="scene"></div>'
  let drawn: ThemeId | null = null
  const paint = () => { const theme = currentTheme(); if (theme !== drawn) { drawn = theme; layer.querySelector('.scene')!.innerHTML = scenes[theme]?.() ?? '' } }
  onAppearanceChange(paint); paint()
  return layer
}

/** The theme cards and the motion switch. */
export function themeSettings() {
  const wrap = document.createElement('div')
  const paint = () => {
    for (const card of wrap.querySelectorAll<HTMLButtonElement>('.theme-card')) card.setAttribute('aria-pressed', String(card.dataset.pick === currentTheme()))
    wrap.querySelector('.neo-switch')!.setAttribute('aria-checked', String(motionOn()))
  }
  for (const theme of themes) {
    const card = document.createElement('button')
    card.type = 'button'; card.className = 'theme-card lift'; card.dataset.pick = theme.id
    card.innerHTML = `<span class="theme-thumb ${theme.id}"></span><span><b></b><small></small></span>`
    card.querySelector('b')!.textContent = theme.name
    card.querySelector('small')!.textContent = theme.detail
    card.addEventListener('click', () => setTheme(theme.id))
    wrap.append(card)
  }
  const row = document.createElement('div')
  row.className = 'setting-row'
  row.innerHTML = '<span id="motion-label">Motion effects</span><button type="button" class="neo-switch" role="switch" aria-labelledby="motion-label"></button>'
  row.querySelector('button')!.addEventListener('click', () => setMotion(!motionOn()))
  wrap.append(row)
  onAppearanceChange(paint)
  paint()
  return wrap
}

/** Colour swatches plus a custom colour. Calls `pick` with an upper-case #RRGGBB. */
export function swatchPicker(current: () => string, pick: (accent: string) => void) {
  const wrap = document.createElement('div')
  wrap.className = 'swatches'
  const paint = () => { for (const button of wrap.querySelectorAll<HTMLButtonElement>('.swatch')) button.setAttribute('aria-pressed', String(button.dataset.colour === current().toUpperCase())) }
  for (const colour of spacePalette) {
    const button = document.createElement('button')
    button.type = 'button'; button.className = 'swatch'; button.dataset.colour = colour
    button.style.background = colour
    button.setAttribute('aria-label', `Use colour ${colour}`)
    button.addEventListener('click', () => { pick(colour); paint() })
    wrap.append(button)
  }
  const custom = document.createElement('label')
  custom.className = 'swatch-custom'; custom.title = 'Pick any colour'
  custom.innerHTML = '<span aria-hidden="true">+</span><input type="color" aria-label="Pick any colour" />'
  const input = custom.querySelector('input')!
  input.addEventListener('focus', () => { input.value = current() })
  input.addEventListener('change', () => { pick(input.value.toUpperCase()); paint() })
  wrap.append(custom)
  paint()
  return { element: wrap, refresh: paint }
}

/** Minimise, maximise and close for a window without the Windows title bar. */
export function windowControls() {
  const win = window.levi.window
  const wrap = document.createElement('div')
  wrap.className = 'window-controls'
  wrap.innerHTML = '<button type="button" data-act="min" aria-label="Minimise" title="Minimise">&#x2014;</button><button type="button" data-act="max" aria-label="Maximise" title="Maximise">&#x25A2;</button><button type="button" class="close" data-act="close" aria-label="Close window" title="Close">&#x2715;</button>'
  const max = wrap.querySelector<HTMLButtonElement>('[data-act="max"]')!
  const paint = async () => {
    const maximized = await win.isMaximized().catch(() => false)
    document.documentElement.dataset.maximized = String(maximized)
    max.innerHTML = maximized ? '&#x2750;' : '&#x25A2;'
    max.setAttribute('aria-label', maximized ? 'Restore' : 'Maximise'); max.title = max.getAttribute('aria-label')!
  }
  wrap.querySelector('[data-act="min"]')!.addEventListener('click', () => void win.minimize())
  max.addEventListener('click', () => void win.toggleMaximize())
  wrap.querySelector('[data-act="close"]')!.addEventListener('click', () => void win.close())
  void win.onResized(() => void paint())
  void paint()
  return wrap
}

/** A short status message at the bottom of the window. */
export function toaster() {
  const toast = document.createElement('div')
  toast.className = 'neo-toast'
  toast.setAttribute('role', 'status')
  toast.innerHTML = '<i aria-hidden="true"></i><span></span>'
  document.body.append(toast)
  let timer = 0
  return (message: string) => {
    // Electron wraps errors from the main process; only the last part is written for people.
    toast.querySelector('span')!.textContent = message.replace(/(?:\w*Error: )?Error invoking remote method '[^']*': (?:\w*Error: )?/g, '').replace(/^(?:\w*Error: )+/, '').replace(/: \w*Error: /g, ': ')
    toast.classList.add('visible')
    window.clearTimeout(timer)
    timer = window.setTimeout(() => toast.classList.remove('visible'), 4000)
  }
}

/** Resizing from the window edges. Tauri attaches its own edge handler only to a window's
 *  main webview; a Space window is built from child webviews, so its toolbar surface (which
 *  fills the window under the page, with a FRAME-wide border left around it) starts the
 *  native resize itself. */
export function edgeResize(border = 5) {
  type Direction = 'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest'
  const directionAt = (x: number, y: number): Direction | null => {
    if (document.documentElement.dataset.maximized === 'true') return null
    const n = y < border, s = y >= window.innerHeight - border, w = x < border, e = x >= window.innerWidth - border
    if (n && w) return 'NorthWest'
    if (n && e) return 'NorthEast'
    if (s && w) return 'SouthWest'
    if (s && e) return 'SouthEast'
    return n ? 'North' : s ? 'South' : w ? 'West' : e ? 'East' : null
  }
  const cursors: Record<Direction, string> = { North: 'ns-resize', South: 'ns-resize', East: 'ew-resize', West: 'ew-resize', NorthEast: 'nesw-resize', SouthWest: 'nesw-resize', NorthWest: 'nwse-resize', SouthEast: 'nwse-resize' }
  window.addEventListener('pointermove', event => {
    const direction = directionAt(event.clientX, event.clientY)
    document.documentElement.style.cursor = direction ? cursors[direction] : ''
  })
  void directionAt
}
