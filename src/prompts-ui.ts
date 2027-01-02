/* Prompts and limits: the list of prompts that wait, and when Claude can be used again in each
 * Space. The main process keeps both; this draws them. Sending a prompt is never done here. */
import { invoke, listen } from './runtime'
import { plainError } from './address-dialog'
import type { Row } from './command-bar'

type Prompt = { id: string; text: string; spaceId: string | null; state: 'waiting' | 'opened' | 'sent' }
type Meter = { name: string; used: number; resetAtUnix: number | null }
type State = {
  prompts: Prompt[]; problem: string; limits: { spaceId: string; spaceName: string; message: string; seenAtUnix: number; resetAtUnix: number | null }[]
  usage: { spaceId: string; seenAtUnix: number; meters: Meter[] }[]; spaces: { id: string; name: string; accent: string }[]
  auto: boolean; watch: boolean; countAI: boolean; center: { version: string } | null
}
type Host = { root: HTMLElement; profileId: string; privateMode: boolean; showMessage: (text: string) => void; setOverlay: (name: string, open: boolean) => void; closePanels: () => void }

export function leftText(until: number, now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((until * 1000 - now) / 60_000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60)
  return days ? `${days} d ${hours} h` : hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`
}
const clockText = (at: number) => {
  const date = new Date(at * 1000), today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString([], today ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

export function installPrompts({ root, profileId, privateMode, showMessage, setOverlay, closePanels }: Host) {
  root.insertAdjacentHTML('beforeend', `
    <section class="overlay-panel tools-panel prompts-panel" id="prompts-panel" aria-label="Prompts and limits" hidden>
      <header class="tools-head"><h2>Prompts and limits</h2><button type="button" class="icon-button lift" id="prompts-close" aria-label="Close">×</button></header>
      <div class="tools-scroll">
        <section aria-label="Claude limits"><div id="limit-rows"></div></section>
        <section aria-label="Prompts">
          <form id="prompt-form"><textarea id="prompt-text" rows="3" maxlength="20000" placeholder="Write a prompt for later" aria-label="Prompt"></textarea>
            <div class="prompt-add"><label>Space <select id="prompt-space"></select></label><button type="button" class="neo-btn lift" id="prompt-stop" hidden>Cancel</button><button type="submit" class="neo-btn lift" id="prompt-save">Add to list</button></div></form>
          <p class="prompts-problem" id="prompts-problem" role="alert"></p>
          <div class="prompts-next"><h3 id="prompts-count"></h3><button type="button" class="neo-btn primary lift" id="prompts-next">Open next prompt</button></div>
          <ol id="prompt-rows"></ol>
          <details id="prompts-sent" hidden><summary></summary><ol></ol><button type="button" class="neo-btn lift" id="prompts-clear">Clear sent prompts</button></details>
        </section>
        <section class="prompts-options" aria-label="Options">
          <label class="privacy-toggle">Open the next prompt when a limit ends<input type="checkbox" id="prompts-auto" /></label>
          <label class="privacy-toggle">Look for limits on claude.ai<input type="checkbox" id="prompts-watch" /></label>
          <label class="privacy-toggle">Share token estimates and visible AI credits with Command Center<input type="checkbox" id="prompts-count-ai" /></label>
          <p>Daily estimates expire after 30 days of use. Open the provider’s usage menu to share a labelled credit reading locally. No chat text is saved by the counter. Private windows are excluded.</p>
          <button type="button" class="neo-btn lift" id="prompts-count-reset">Clear this Space’s estimates and credits</button>
          <p>LEVI fills in the prompt. You read it and press Send.</p>
          <p id="prompts-center"></p>
        </section>
      </div></section>`)
  root.querySelector('.drag-space')!.insertAdjacentHTML('afterend', '<button type="button" class="limit-chip" id="limit-chip" hidden></button>')
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const panel = $('#prompts-panel'), chip = $<HTMLButtonElement>('#limit-chip'), text = $<HTMLTextAreaElement>('#prompt-text'), space = $<HTMLSelectElement>('#prompt-space')
  let state: State = { prompts: [], problem: '', limits: [], usage: [], spaces: [], auto: false, watch: true, countAI: true, center: null }
  let editing: string | null = null, tick = 0

  async function run(action: string, values: Record<string, unknown> = {}) {
    try { state = await invoke<State>('browser_prompts', { profileId, action, ...values }); paint(); return true } catch (error) { showMessage(plainError(error)); return false }
  }
  const nameOf = (id: string | null) => id ? state.spaces.find(item => item.id === id)?.name ?? 'Another Space' : 'Any Space'
  function button(label: string, about: string, act: () => void, look = '') {
    const element = document.createElement('button')
    element.type = 'button'; element.className = `neo-btn lift ${look}`.trim(); element.textContent = label
    if (about !== label) element.setAttribute('aria-label', about)
    element.addEventListener('click', act)
    return element
  }
  function edit(prompt: Prompt | null) {
    editing = prompt?.id ?? null
    text.value = prompt?.text ?? ''; space.value = prompt ? prompt.spaceId ?? '' : profileId
    if (space.selectedIndex < 0) space.value = ''
    $('#prompt-save').textContent = prompt ? 'Save changes' : 'Add to list'; $('#prompt-stop').hidden = !prompt
    if (prompt) text.focus()
  }
  function drawPrompt(prompt: Prompt, at: number, all: number) {
    const row = document.createElement('li'), words = document.createElement('p'), foot = document.createElement('div'), where = document.createElement('span')
    const short = prompt.text.replace(/\s+/g, ' ').slice(0, 40)
    words.textContent = prompt.text; words.title = prompt.text.slice(0, 1500)
    where.className = 'prompt-space'; where.textContent = prompt.state === 'opened' ? `${nameOf(prompt.spaceId)}: filled in, not sent yet` : nameOf(prompt.spaceId)
    const colour = state.spaces.find(item => item.id === prompt.spaceId)?.accent
    if (colour) where.style.setProperty('--dot', colour)
    const tools = document.createElement('div')
    if (prompt.state === 'sent') tools.append(button('Use again', `Use again: ${short}`, () => void run('again', { id: prompt.id })), button('Delete', `Delete: ${short}`, () => void run('remove', { id: prompt.id })))
    else {
      const up = button('↑', `Move up: ${short}`, () => void run('move', { id: prompt.id, step: -1 })), down = button('↓', `Move down: ${short}`, () => void run('move', { id: prompt.id, step: 1 }))
      up.disabled = at === 0; down.disabled = at === all - 1
      tools.append(up, down, button('Edit', `Edit: ${short}`, () => edit(prompt)), button('Delete', `Delete: ${short}`, () => void run('remove', { id: prompt.id })))
      if (prompt.state === 'opened') tools.append(button('Sent', `Mark as sent: ${short}`, () => void run('done', { id: prompt.id })))
      tools.append(button(prompt.state === 'opened' ? 'Open again' : 'Open', `Open: ${short}`, () => void openOne('open', prompt.id), 'teal'))
    }
    foot.append(where, tools); row.append(words, foot)
    return row
  }
  async function openOne(action: 'open' | 'next', id?: string) { if (await run(action, { id })) set(false) }

  function drawLimits() {
    const box = $('#limit-rows')
    box.replaceChildren(...[...state.spaces].sort((a, b) => Number(b.id === profileId) - Number(a.id === profileId)).flatMap(item => {
      const signal = state.limits.find(row => row.spaceId === item.id), usage = state.usage.find(row => row.spaceId === item.id)
      if (!signal && !usage && item.id !== profileId) return []
      const row = document.createElement('div'), head = document.createElement('strong'), about = document.createElement('p')
      row.className = 'limit-row'; row.classList.toggle('is-reached', Boolean(signal))
      head.textContent = item.name
      about.textContent = signal ? signal.resetAtUnix ? `Limit reached. Ready again at ${clockText(signal.resetAtUnix)}, in ${leftText(signal.resetAtUnix)}.` : `Limit reached: “${signal.message}”`
        : usage ? 'No limit reached.' : state.watch ? 'No limit seen. LEVI looks at open claude.ai tabs.' : 'LEVI is not looking for limits.'
      row.append(head, about)
      if (signal) row.append(button('It is over', `The limit in ${item.name} is over`, () => void run('limit-over', { spaceId: item.id })))
      else if (item.id === profileId) row.append(button('Check usage', 'Open Claude’s usage page in this Space', () => { void run('check').then(done => { if (done) set(false) }) }))
      if (usage) for (const meter of usage.meters) {
        const line = document.createElement('div'), label = document.createElement('span'), bar = document.createElement('progress')
        line.className = 'limit-meter'
        label.textContent = `${meter.name}: ${meter.used}% used${meter.resetAtUnix ? `, starts again ${clockText(meter.resetAtUnix)}` : ''}`
        bar.max = 100; bar.value = meter.used; bar.setAttribute('aria-label', meter.name)
        line.append(label, bar); row.append(line)
      }
      return [row]
    }))
  }
  function drawChip() {
    const signal = state.limits.find(row => row.spaceId === profileId)
    chip.hidden = !signal || privateMode
    if (signal) { chip.textContent = signal.resetAtUnix ? `Claude back in ${leftText(signal.resetAtUnix)}` : 'Claude limit reached'; chip.title = `${signal.message}\nClick for your prompts.` }
  }
  function paint() {
    drawChip()
    if (panel.hidden) return
    drawLimits()
    const open = state.prompts.filter(row => row.state !== 'sent'), sent = state.prompts.filter(row => row.state === 'sent')
    const mine = open.filter(row => row.state === 'waiting' && (!row.spaceId || row.spaceId === profileId)).length
    const chosen = space.options.length ? space.value : profileId
    space.replaceChildren(new Option('Any Space', ''), ...state.spaces.map(item => new Option(item.name, item.id)))
    space.value = chosen; if (space.selectedIndex < 0) space.value = ''
    $('#prompts-problem').textContent = state.problem
    $('#prompts-count').textContent = open.length ? `${open.length} ${open.length === 1 ? 'prompt' : 'prompts'} in the list` : 'No prompts yet'
    $<HTMLButtonElement>('#prompts-next').hidden = !mine
    const at = document.activeElement?.getAttribute('aria-label')
    $('#prompt-rows').replaceChildren(...open.map((row, i) => drawPrompt(row, i, open.length)))
    $('#prompts-sent').hidden = !sent.length
    $('#prompts-sent summary').textContent = `Sent: ${sent.length}`
    $('#prompts-sent ol').replaceChildren(...sent.map(row => drawPrompt(row, 0, 1)))
    // A prompt that moved keeps the focus, so it can be moved again.
    if (at) [...panel.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find(item => item.getAttribute('aria-label') === at)?.focus()
    $<HTMLInputElement>('#prompts-auto').checked = state.auto; $<HTMLInputElement>('#prompts-watch').checked = state.watch; $<HTMLInputElement>('#prompts-count-ai').checked = state.countAI
    $('#prompts-center').replaceChildren(...state.center ? ['LEVI Command Center shows this same list. ', button('Open Command Center', 'Open Command Center', () => void run('center'))]
      : ['This list works with LEVI Browser alone. If you install LEVI Command Center, both show the same list.'])
  }
  function set(open: boolean) {
    if (panel.hidden === !open) return
    if (open && privateMode) { showMessage('A private window has no list of prompts.'); return }
    if (open) closePanels()
    panel.hidden = !open; setOverlay('prompts', open)
    window.clearInterval(tick)
    if (!open) { edit(null); return }
    edit(null); paint(); void run('state'); text.focus()
    tick = window.setInterval(drawLimits, 30_000)
  }
  $('#prompts-button').addEventListener('click', () => set(true))
  chip.addEventListener('click', () => set(panel.hidden !== false))
  $('#prompts-close').addEventListener('click', () => set(false))
  $('#prompts-next').addEventListener('click', () => void openOne('next'))
  $('#prompts-clear').addEventListener('click', () => void run('clear-sent'))
  $('#prompt-stop').addEventListener('click', () => edit(null))
  text.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $<HTMLFormElement>('#prompt-form').requestSubmit() } })
  $<HTMLFormElement>('#prompt-form').addEventListener('submit', async event => {
    event.preventDefault()
    const value = text.value, spaceId = space.value || null
    if (!value.trim()) { text.focus(); return }
    if (await run(editing ? 'edit' : 'add', { id: editing, text: value, spaceId })) { edit(null); space.value = spaceId ?? ''; text.focus() }
  })
  $<HTMLInputElement>('#prompts-auto').addEventListener('change', event => void run('auto', { value: (event.target as HTMLInputElement).checked }))
  $<HTMLInputElement>('#prompts-count-ai').addEventListener('change', event => void run('count', { value: (event.target as HTMLInputElement).checked }))
  $('#prompts-count-reset').addEventListener('click', () => void run('clear-counts'))
  $<HTMLInputElement>('#prompts-watch').addEventListener('change', event => void run('watch', { value: (event.target as HTMLInputElement).checked }))
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) set(false) })
  window.setInterval(drawChip, 20_000)
  if (!privateMode) { void listen<State>('browser:prompts', event => { state = event.payload; paint() }); void run('state') }
  return {
    close: () => set(false),
    rows: (): Row[] => privateMode ? [] : [
      { group: 'Actions', title: 'Prompts and limits', words: 'queue claude usage reset later list', run: () => set(true) },
      { group: 'Actions', title: 'Open the next prompt', words: 'queue claude', run: () => openOne('next') },
    ],
  }
}
