/* LEVI's own character in a Space window: reading mode, websites in LEVI's themes, focus mode and
 * the break timer. The main process keeps the state; this draws it. */
import { invoke, listen } from './runtime'
import { icon } from './icons'
import { plainError } from './address-dialog'
import { createMascot } from './mascot'
import type { Row } from './command-bar'

type Run = { text: string; href?: string; bold?: true; italic?: true; code?: true }
type Block = { type: 'p' | 'h2' | 'h3' | 'li' | 'quote' | 'pre' | 'caption' | 'gap'; runs?: Run[] } | { type: 'image'; src: string; alt: string }
type Article = { title: string; byline: string; site: string; language: string; direction: 'ltr' | 'rtl'; words: number; url: string; blocks: Block[] }
type Calm = { until: number; sites: string[]; breakMinutes: number }
type Front = { id: string; currentUrl: string | null; error: string | null; readable?: boolean; reader?: boolean; covered?: boolean }
type Host = {
  root: HTMLElement; profileId: string; showMessage: (text: string) => void; setOverlay: (name: string, open: boolean) => void
  closePanels: () => void; front: () => Front | null
}
const looks = [['', 'Its own look'], ['b', 'Frosted Brutal'], ['a', 'Sticker Lab'], ['c', 'Night Glass']] as const
const tags = { p: 'p', h2: 'h2', h3: 'h3', li: 'li', quote: 'blockquote', pre: 'pre', caption: 'figcaption' } as const
const hostOf = (url?: string | null) => { try { return url ? new URL(url).hostname.replace(/^www\./, '') : '' } catch { return '' } }
const minutesLeft = (until: number) => Math.max(1, Math.ceil((until - Date.now()) / 60_000))
const sizeKey = 'levi-reader-size'

export function installCalm(host: Host) {
  const { root, profileId } = host
  root.querySelector('#theme-button')!.insertAdjacentHTML('beforebegin', `<button class="icon-button lift" id="calm-button" type="button" aria-label="Focus and breaks" aria-expanded="false" aria-controls="calm-panel" title="Focus mode and breaks">${icon('leaf')}</button>`)
  root.querySelector('#bookmark')!.insertAdjacentHTML('beforebegin', `<button class="bookmark-button reader-button" id="reader-button" type="button" aria-label="Reading mode" aria-pressed="false" title="Reading mode: only the article (Alt+R)" hidden>${icon('reader')}</button>`)
  root.querySelector('#theme-panel')!.insertAdjacentHTML('beforeend', '<section id="site-look" hidden><h3>This website</h3><div class="choice-row" role="group" aria-label="Look of this website"></div><p>LEVI repaints the site in the theme you pick, with your Space colour, and remembers it for this site.</p></section>')
  root.querySelector('#page-slot')!.insertAdjacentHTML('beforeend', `
    <section class="reader" id="reader" aria-label="Reading mode" tabindex="-1" hidden>
      <div class="reader-bar"><span id="reader-info"></span><button type="button" class="neo-btn lift" data-size="-1" aria-label="Smaller text">A−</button><button type="button" class="neo-btn lift" data-size="1" aria-label="Larger text">A+</button><button type="button" class="neo-btn primary lift" id="reader-close">Back to the page</button></div>
      <article></article>
    </section>
    <section class="focus-cover" id="focus-cover" aria-label="Set aside while you focus" hidden><div class="focus-card"><div id="focus-mascot"></div><h1>Not now</h1><p></p>
      <div class="navigation-error-actions"><button type="button" class="neo-btn primary lift" data-calm="back">Go back</button><button type="button" class="neo-btn lift" data-calm="allow">5 minutes only</button><button type="button" class="neo-btn danger lift" data-calm="stop">End focus</button></div></div></section>`)
  root.insertAdjacentHTML('beforeend', `
    <section class="pop-panel calm-panel" id="calm-panel" hidden aria-label="Focus and breaks">
      <h3>Focus</h3><p id="focus-note"></p>
      <div class="choice-row" id="focus-start" role="group" aria-label="Focus for"></div>
      <button type="button" class="neo-btn danger lift" id="focus-stop" hidden>End focus now</button>
      <div class="focus-sites" id="focus-sites"></div>
      <form id="focus-form"><input autocomplete="off" spellcheck="false" placeholder="Add a site, such as example.com" aria-label="Add a site to set aside" /><button type="submit" class="neo-btn lift">Add</button></form>
      <h3>Breaks</h3><p>Reminds you after this long of active browsing, in any Space. Time away from the computer counts as a break.</p>
      <div class="choice-row" id="break-every" role="group" aria-label="Remind me after"></div>
      <button type="button" class="neo-btn teal lift" id="break-now">Take a break now</button>
    </section>
    <section class="break-panel" id="break-panel" role="dialog" aria-label="Breathing break" hidden>
      <div class="break-ring" aria-hidden="true"><i></i><div id="break-mascot"></div></div>
      <h1 id="break-step" aria-live="polite"></h1><p id="break-left"></p>
      <button type="button" class="neo-btn lift" id="break-end">Back to browsing</button>
    </section>`)
  root.querySelector('.drag-space')!.insertAdjacentHTML('afterend', '<span class="break-chip" id="break-chip" hidden><button type="button" id="break-start">Time for a break</button><button type="button" id="break-later" aria-label="Remind me in 5 minutes" title="Remind me in 5 minutes">×</button></span>')
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const panel = $('#calm-panel'), button = $<HTMLButtonElement>('#calm-button'), readerButton = $<HTMLButtonElement>('#reader-button')
  const reader = $('#reader'), article = reader.querySelector('article')!, cover = $('#focus-cover'), breakPanel = $('#break-panel'), chip = $('#break-chip')
  let calm: Calm = { until: 0, sites: [], breakMinutes: 0 }
  let look: string | null = null, shownArticle = '', tick = 0

  const fail = (error: unknown) => host.showMessage(plainError(error))
  const send = (command: string, values: Record<string, unknown> = {}) => invoke(command, { profileId, ...values })
  async function calmDo(action: string, values: Record<string, unknown> = {}) {
    try { const next = await send('browser_calm', { action, ...values }) as Calm | null; if (next) { calm = next; paintCalm() } return true } catch (error) { fail(error); return false }
  }

  /* ---------- Focus panel and cover ---------- */
  function choice(label: string, pressed: boolean | null, run: () => void) {
    const element = document.createElement('button')
    element.type = 'button'; element.className = 'neo-btn lift'; element.textContent = label
    if (pressed !== null) element.setAttribute('aria-pressed', String(pressed))
    element.addEventListener('click', run)
    return element
  }
  async function startFocus(minutes: number) {
    if (!await calmDo('start', { minutes })) return
    setPanel(false); host.showMessage(`Focus for ${minutes} minutes. ${calm.sites.length} sites are set aside.`)
  }
  function paintCalm() {
    const on = calm.until > Date.now()
    button.classList.toggle('is-focusing', on)
    root.querySelector('#tools-button')?.classList.toggle('is-focusing', on)
    button.title = on ? `Focus: ${minutesLeft(calm.until)} min left` : 'Focus mode and breaks'
    $('#focus-note').textContent = on ? `${minutesLeft(calm.until)} minutes left. These sites are set aside in every Space.` : 'Sets these sites aside for a while, in every Space. Open pages keep their place.'
    $('#focus-start').replaceChildren(...[25, 50, 90].map(minutes => choice(`${on ? 'Restart: ' : ''}${minutes} min`, null, () => void startFocus(minutes))))
    $('#focus-stop').hidden = !on
    $('#focus-sites').replaceChildren(...calm.sites.map(site => {
      const row = document.createElement('span'), remove = document.createElement('button')
      row.textContent = site; remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove ${site}`)
      remove.addEventListener('click', () => void calmDo('remove-site', { site }))
      row.append(remove)
      return row
    }))
    $('#break-every').replaceChildren(...[0, 25, 50, 90].map(minutes => choice(minutes ? `${minutes} min` : 'Never', calm.breakMinutes === minutes, () => void calmDo('break-every', { minutes }))))
    paintCover()
    window.clearTimeout(tick)
    if (on) tick = window.setTimeout(paintCalm, 15_000)
  }
  let coverMascot = false
  function paintCover() {
    const front = host.front(), open = Boolean(front?.covered)
    cover.hidden = !open
    if (!open) return
    if (!coverMascot) { coverMascot = true; $('#focus-mascot').append(createMascot({ card: false, greet: false }).element) }
    cover.querySelector('p')!.textContent = `You set ${hostOf(front?.currentUrl)} aside to focus. ${minutesLeft(calm.until)} minutes to go. The page is still here, as you left it.`
  }
  function setPanel(open: boolean) {
    if (panel.hidden === !open) return
    if (open) { host.closePanels(); paintCalm() }
    panel.hidden = !open; button.setAttribute('aria-expanded', String(open))
    host.setOverlay('calm', open)
    if (open) panel.querySelector<HTMLButtonElement>('button')?.focus()
  }
  button.addEventListener('click', () => setPanel(panel.hidden !== false))
  // The list is drawn again after each click, so a button pressed inside may already be gone.
  document.addEventListener('pointerdown', event => { if (!panel.hidden && !panel.contains(event.target as Node) && !button.contains(event.target as Node)) setPanel(false) })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    if (!panel.hidden) { setPanel(false); button.focus() } else endBreak()
  })
  $('#focus-stop').addEventListener('click', () => void calmDo('stop'))
  $<HTMLFormElement>('#focus-form').addEventListener('submit', async event => {
    event.preventDefault()
    const input = panel.querySelector('input')!
    if (input.value.trim() && await calmDo('add-site', { site: input.value })) input.value = ''
  })
  for (const item of cover.querySelectorAll<HTMLButtonElement>('[data-calm]')) item.addEventListener('click', () => void calmDo(item.dataset.calm!))

  /* ---------- Breathing break ---------- */
  const steps = [['Breathe in', 4], ['Hold', 2], ['Breathe out', 6]] as const, rounds = 5
  const all = steps.reduce((sum, [, length]) => sum + length, 0)
  let breakTimer = 0, breakMascot = false
  function startBreak() {
    chip.hidden = true
    if (!breakPanel.hidden) return
    host.closePanels()
    if (!breakMascot) { breakMascot = true; $('#break-mascot').append(createMascot({ card: false, greet: false }).element) }
    breakPanel.hidden = false; host.setOverlay('break', true); $('#break-end').focus()
    let second = 0
    const step = () => {
      const left = all * rounds - second
      if (left <= 0) { endBreak(); host.showMessage('Break done. Look far away for a moment, too.'); return }
      let at = second % all, name: string = steps[0][0]
      for (const [title, length] of steps) { name = title; if (at < length) break; at -= length }
      const title = $('#break-step')
      if (title.textContent !== name) { title.textContent = name; breakPanel.dataset.step = name.split(' ').at(-1)!.toLowerCase() }
      $('#break-left').textContent = `${left} seconds. Shoulders down, eyes off the text.`
      second++
      breakTimer = window.setTimeout(step, 1000)
    }
    step()
  }
  function endBreak() {
    window.clearTimeout(breakTimer)
    if (breakPanel.hidden) return
    breakPanel.hidden = true; $('#break-step').textContent = ''; host.setOverlay('break', false)
  }
  for (const id of ['#break-now', '#break-start']) $(id).addEventListener('click', startBreak)
  $('#break-end').addEventListener('click', endBreak)
  $('#break-later').addEventListener('click', () => { chip.hidden = true; void calmDo('break-later') })

  /* ---------- Reading mode ---------- */
  let size = Math.min(27, Math.max(15, Number(localStorage.getItem(sizeKey)) || 19))
  const setSize = () => reader.style.setProperty('--reader-size', `${size}px`)
  setSize()
  for (const item of reader.querySelectorAll<HTMLButtonElement>('[data-size]')) item.addEventListener('click', () => { size = Math.min(27, Math.max(15, size + Number(item.dataset.size) * 2)); localStorage.setItem(sizeKey, String(size)); setSize() })
  const toggleReader = () => void send('browser_reader', { action: 'toggle' }).catch(fail)
  readerButton.addEventListener('click', () => { host.closePanels(); toggleReader() })
  $('#reader-close').addEventListener('click', toggleReader)
  // Pictures are fetched through the Space when they come near, like on the page itself.
  const pictures = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) {
      pictures.unobserve(target)
      const image = target as HTMLImageElement
      void invoke<string | null>('browser_reader', { profileId, action: 'image', src: image.dataset.src }).then(data => { if (data) image.src = data; else image.remove() }).catch(() => image.remove())
    }
  }, { root: reader, rootMargin: '800px' })

  function words(runs: Run[] = []) {
    return runs.map(run => {
      let node: Node = document.createTextNode(run.text)
      const wrap = (tag: string) => { const element = document.createElement(tag); element.append(node); node = element; return element }
      if (run.code) wrap('code')
      if (run.italic) wrap('em')
      if (run.bold) wrap('strong')
      if (run.href) {
        const { href } = run, link = wrap('a') as HTMLAnchorElement
        link.href = href; link.title = href
        link.addEventListener('click', event => { event.preventDefault(); void send('browser_reader', { action: 'link', url: href }).catch(fail) })
      }
      return node
    })
  }
  function drawArticle(page: Article) {
    const heading = document.createElement('h1'); heading.textContent = page.title
    const from = document.createElement('p'); from.className = 'reader-from'; from.textContent = [page.site, page.byline].filter(Boolean).join(' · ')
    const parts: HTMLElement[] = [from, heading]
    let list: HTMLElement | null = null
    for (const block of page.blocks) {
      if (block.type !== 'li') list = null
      if (block.type === 'gap') continue
      if (block.type === 'image') {
        const image = document.createElement('img'); image.alt = block.alt; image.dataset.src = block.src
        parts.push(image); continue
      }
      const element = document.createElement(tags[block.type])
      element.append(...words(block.runs))
      if (block.type !== 'li') { parts.push(element); continue }
      if (!list) { list = document.createElement('ul'); parts.push(list) }
      list.append(element)
    }
    article.replaceChildren(...parts)
    for (const image of article.querySelectorAll('img')) pictures.observe(image)
    article.lang = page.language; article.dir = page.direction
    $('#reader-info').textContent = `${Math.max(1, Math.round(page.words / 220))} min read · ${page.words.toLocaleString()} words`
    reader.scrollTop = 0
  }
  async function paintReader() {
    const front = host.front(), open = Boolean(front?.reader) && !front?.covered
    readerButton.hidden = !front?.reader && !front?.readable
    readerButton.setAttribute('aria-pressed', String(Boolean(front?.reader)))
    reader.hidden = !open
    const key = open ? `${front!.id} ${front!.currentUrl}` : ''
    if (key === shownArticle) return
    shownArticle = key
    if (!open) { article.replaceChildren(); return }
    const page = await invoke<Article | null>('browser_reader', { profileId, action: 'get' }).catch(() => null)
    if (page && shownArticle === key) { drawArticle(page); reader.focus() }
  }

  /* ---------- Websites in LEVI's themes ---------- */
  const live = () => { const front = host.front(); return front?.currentUrl && !front.error ? hostOf(front.currentUrl) : '' }
  async function setLook(next: string) {
    const site = live()
    await send('browser_look', { look: next || null })
    host.showMessage(next ? `${site} now wears ${looks.find(([id]) => id === next)![1]}.` : `${site} looks like itself again.`)
  }
  function paintLook() {
    const site = live(), section = $('#site-look')
    section.hidden = !site
    section.querySelector('h3')!.textContent = `How ${site} looks`
    section.querySelector('.choice-row')!.replaceChildren(...looks.map(([id, name]) => choice(name, (look ?? '') === id, () => void setLook(id).catch(fail))))
  }

  void listen<Calm>('browser:calm', event => { calm = event.payload; paintCalm() })
  void listen<{ asked: boolean }>('browser:break', event => { if (event.payload.asked) startBreak(); else chip.hidden = false })
  void calmDo('state')

  return {
    paint(next: string | null) { look = next; paintCover(); void paintReader(); paintLook() },
    close() { setPanel(false) },
    rows(): Row[] {
      const front = host.front(), site = live(), on = calm.until > Date.now(), group = 'Actions'
      return [
        ...(site ? [{ group, title: front?.reader ? 'Leave reading mode' : 'Reading mode', keys: 'Alt+R', words: 'article clean text reader', first: Boolean(front?.readable), run: toggleReader }] : []),
        ...(site ? looks.filter(([id]) => id !== (look ?? '')).map(([id, name]) => ({ group, title: id ? `Show ${site} in ${name}` : `Show ${site} in its own look`, words: 'restyle theme dark mode website colours', run: () => setLook(id) })) : []),
        ...(on ? [{ group, title: 'End focus', detail: `${minutesLeft(calm.until)} minutes left`, words: 'stop focus mode', run: () => calmDo('stop') }] : []),
        ...[25, 50, 90].map(minutes => ({ group, title: `Focus for ${minutes} minutes`, words: 'focus mode block distraction sites pomodoro', first: minutes === 25 && !on, run: () => startFocus(minutes) })),
        { group, title: 'Take a breathing break', words: 'rest relax pause breathe', run: startBreak },
        ...[0, 25, 50, 90].map(minutes => ({ group: 'Settings', title: minutes ? `Remind me of a break every ${minutes} minutes` : 'No break reminders', words: 'timer pause rest', state: calm.breakMinutes === minutes ? 'In use' : '', run: () => calmDo('break-every', { minutes }) })),
      ]
    },
  }
}
