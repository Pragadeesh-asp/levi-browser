// Runs inside a website, in LEVI's own world, and repaints it in one of LEVI's themes. Greys follow
// the theme's light-to-dark scale; real colours (logos, buttons, warnings) and pictures stay.
// It is sent to the page as text, so it can't use anything from outside the function.
export function restyle(look, space, fonts) {
  const key = '__leviRestyle'
  globalThis[key]?.stop()
  if (!look) return false
  const dark = look === 'c'
  const page = { a: [245, 241, 232], b: [239, 234, 248], c: [14, 14, 19] }[look]
  const card = { a: [255, 253, 247], b: [255, 255, 255], c: [27, 27, 36] }[look]
  const ink = dark ? [245, 241, 232] : [18, 18, 18], soft = dark ? [207, 201, 188] : [58, 54, 49]
  const css = ([r, g, b], a = 1) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`
  const parse = text => { const m = /^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)$/.exec(text); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null }
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const grey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 34
  const accent = parse(space) ?? [140, 196, 255, 1]
  // The same hue, moved towards black or white until it reads well on the theme's cards.
  let link = accent.slice(0, 3)
  for (let i = 0; i < 20 && contrast(link, card) < 5; i++) link = link.map(v => dark ? v + (255 - v) * 0.12 : v * 0.88)

  const touched = new Map(), surfaces = new WeakMap()
  const skip = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'SCRIPT', 'STYLE', 'LINK', 'META', 'SOURCE', 'NOSCRIPT', 'OBJECT', 'EMBED', 'HEAD', 'BR'])
  const set = (element, name, value) => {
    let saved = touched.get(element)
    if (!saved) touched.set(element, saved = new Map())
    if (!saved.has(name)) saved.set(name, [element.style.getPropertyValue(name), element.style.getPropertyPriority(name)])
    element.style.setProperty(name, value, 'important')
  }
  /** What a text stands on: the nearest painted ancestor. */
  const behind = element => { for (let at = element; at; at = at.parentElement) { const found = surfaces.get(at); if (found) return found } return { colour: page, kept: false } }

  function paint(element) {
    if (skip.has(element.tagName) || touched.has(element) || !element.style) return
    if (element.closest('svg')) return
    const style = getComputedStyle(element), back = parse(style.backgroundColor)
    const root = element === document.documentElement || element === document.body
    // An icon cut out of a colour: that colour is its ink, not a surface.
    if (style.maskImage && style.maskImage !== 'none') { if (back && grey(back)) set(element, 'background-color', css(ink, back[3])); return }
    if (style.backgroundImage.includes('url(')) surfaces.set(element, { colour: null, kept: true })
    else if (back && back[3] > 0.5 && !root) {
      if (grey(back)) {
        // Anything close to the page's own shade becomes a card; stronger greys keep a step between.
        const step = Math.min(1, Math.abs(lum(back) - baseLight) * 1.2)
        const to = step > 0.75 ? (dark ? [52, 52, 66] : ink) : card.map((v, i) => v + (page[i] - v) * Math.min(1, step * 2.5))
        set(element, 'background-color', css(to, back[3])); surfaces.set(element, { colour: to, kept: false })
      } else surfaces.set(element, { colour: back.slice(0, 3), kept: true })
    } else if (style.backgroundImage.includes('gradient(')) surfaces.set(element, { colour: null, kept: true })
    const under = behind(element)
    const text = parse(style.color)
    if (text && under.colour) {
      const onInk = contrast(ink, under.colour) < 4.5
      if (element.tagName === 'A' && !under.kept && !onInk) set(element, 'color', css(link))
      else if (grey(text) && !under.kept) set(element, 'color', css(onInk ? page : contrast(text, parse(style.backgroundColor)?.[3] > 0.5 ? parse(style.backgroundColor) : base) < 6 ? soft : ink))
      else if (contrast(text, under.colour) < 4.5) set(element, 'color', css(contrast(ink, under.colour) >= 4.5 ? ink : contrast([255, 255, 255], under.colour) > contrast([18, 18, 18], under.colour) ? [255, 255, 255] : [18, 18, 18]))
    }
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const line = parse(style[`border-${side}-color`])
      if (style[`border-${side}-style`] !== 'none' && line && line[3] > 0 && grey(line)) set(element, `border-${side}-color`, css(dark ? [120, 118, 130] : look === 'a' ? ink : [150, 144, 165]))
    }
    if (look !== 'c' && style.boxShadow !== 'none' && back && back[3] > 0.5) set(element, 'box-shadow', look === 'a' ? `4px 4px 0 ${css(ink)}` : `0 6px 20px ${css([90, 70, 140], 0.18)}`)
  }

  const first = parse(getComputedStyle(document.body ?? document.documentElement).backgroundColor), second = parse(getComputedStyle(document.documentElement).backgroundColor)
  const base = first?.[3] > 0.5 ? first : second?.[3] > 0.5 ? second : [255, 255, 255, 1], baseLight = lum(base)
  // An adopted sheet isn't subject to a site's own rules about styles.
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
    html, body { background: ${css(page)} !important; color: ${css(ink)} !important; ${dark ? 'color-scheme: dark !important;' : ''} }
    ::selection { background: ${css(accent)} !important; color: #121212 !important; }
    h1, h2, h3 { ${fonts ? 'font-family: "LEVI Display", system-ui, sans-serif !important;' : ''} }
    input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select { accent-color: ${css(accent)}; }
    ${look === 'a' ? `button, input:not([type=checkbox]):not([type=radio]), select, textarea { border-color: ${css(ink)} !important; }` : ''}`)
  // A site's own colour fades would show half-changed colours while they are read.
  const still = new CSSStyleSheet()
  still.replaceSync('*, *::before, *::after { transition: none !important; }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet, still]
  if (fonts) {
    // Loaded from bytes, so a site's own rules about fonts don't matter.
    const bytes = Uint8Array.from(atob(fonts), char => char.charCodeAt(0))
    new FontFace('LEVI Display', bytes, { weight: '200 900' }).load().then(font => document.fonts.add(font)).catch(() => undefined)
  }

  // Big pages are painted in slices, so scrolling and typing stay smooth.
  const queue = [], waiting = new Set()
  let running = false, stopped = false
  const add = element => {
    if (!(element instanceof Element) || waiting.has(element)) return
    waiting.add(element); queue.push(element)
    for (const child of element.querySelectorAll('*')) if (!waiting.has(child)) { waiting.add(child); queue.push(child) }
    if (!running) { running = true; work() }
  }
  let at = 0
  function work() {
    const end = performance.now() + 9
    while (!stopped && at < queue.length && performance.now() < end) { const element = queue[at++]; waiting.delete(element); if (element.isConnected) paint(element) }
    if (stopped) return
    if (at < queue.length) setTimeout(work, 0)
    else { queue.length = 0; at = 0; running = false; document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== still) }
  }
  const watch = new MutationObserver(changes => { if (touched.size < 40_000) for (const change of changes) for (const node of change.addedNodes) add(node) })
  globalThis[key] = {
    look,
    stop() {
      stopped = true; watch.disconnect(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet && item !== still)
      for (const [element, saved] of touched) for (const [name, [value, priority]] of saved) { if (value) element.style.setProperty(name, value, priority); else element.style.removeProperty(name) }
      delete globalThis[key]
    },
  }
  add(document.body)
  watch.observe(document.documentElement, { childList: true, subtree: true })
  return true
}
