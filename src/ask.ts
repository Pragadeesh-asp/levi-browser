/* A website asks for something: a login, a short answer, a screen to share, or a permission. */
import { invoke } from './runtime'
import { backdrop, windowControls } from './appearance'
import { icon } from './icons'
import { plainError } from './address-dialog'
import './page-ask.css'

type Source = { id: string; name: string; screen: boolean; picture: string | null }
type Question =
  | { kind: 'login'; host: string; realm: string; proxy: boolean; again: boolean; insecure: boolean; inside: string | null }
  | { kind: 'prompt'; host: string; message: string; value: string; again: boolean }
  | { kind: 'master'; why: string; again: boolean; make: boolean }
  | { kind: 'choice'; bar: string; title: string; detail: string; buttons: string[]; main: number; danger: boolean; icon: Parameters<typeof icon>[0] }
  | { kind: 'share'; host: string; sound: boolean; sources: Source[] }

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="titlebar" data-drag-region><span data-drag-region></span></header>
  <form class="ask"><div class="ask-head"><h1></h1><p></p></div><div class="ask-body"></div>
    <p class="ask-error" role="alert"></p>
    <footer><label class="ask-check" hidden><input type="checkbox" /><span></span></label><button type="button" class="neo-btn lift" data-cancel>Cancel</button><button type="submit" class="neo-btn primary lift"></button></footer>
  </form>`
document.body.prepend(backdrop())
app.querySelector('.titlebar')!.append(windowControls())
const $ = <T extends HTMLElement>(selector: string) => app.querySelector<T>(selector)!
const form = $<HTMLFormElement>('form'), body = $('.ask-body'), submit = $<HTMLButtonElement>('[type=submit]'), check = $('.ask-check'), box = $<HTMLInputElement>('.ask-check input')
const problem = (error: unknown) => { $('.ask-error').textContent = plainError(error) }
const send = (value: unknown) => void invoke('browser_ask', { action: 'answer', value }).catch(problem)
const cancel = () => void invoke('browser_ask', { action: 'cancel' }).catch(problem)

function heading(bar: string, title: string, detail: string, button: string) {
  $('.titlebar > span').textContent = bar; document.title = bar
  $('h1').textContent = title; $('.ask-head p').textContent = detail; submit.textContent = button
}
function offer(text: string) { check.hidden = false; check.querySelector('span')!.textContent = text }
function field(label: string, type: string, value = '') {
  const row = document.createElement('label'), input = document.createElement('input')
  row.textContent = label; input.type = type; input.value = value; input.autocomplete = 'off'; input.spellcheck = false
  row.append(input); body.append(row)
  return input
}

const draw = {
  login(q: Extract<Question, { kind: 'login' }>) {
    heading(q.proxy ? 'Proxy login' : 'Site login', q.proxy ? `The proxy ${q.host} needs a login` : `${q.host} needs a login`,
      [q.inside && `This login is for a part of ${q.inside} that comes from ${q.host}.`, q.realm && `The site says: “${q.realm}”`, q.insecure && 'Not secure: others on the network could read what you enter.'].filter(Boolean).join(' '), 'Log in')
    const name = field('User name', 'text'), password = field('Password', 'password')
    if (q.again) problem('That user name or password didn’t work. Try again.')
    name.focus()
    return () => ({ name: name.value, password: password.value })
  },
  prompt(q: Extract<Question, { kind: 'prompt' }>) {
    heading(`${q.host} asks`, `${q.host} asks`, q.message, 'OK')
    const answer = field('Your answer', 'text', q.value)
    if (q.again) offer('Stop this page from asking')
    answer.focus(); answer.select()
    return () => ({ text: answer.value, stop: box.checked })
  },
  master(q: Extract<Question, { kind: 'master' }>) {
    heading(q.make ? 'Master password' : 'Passwords', q.make ? 'Choose a master password' : 'Enter your master password',
      q.make ? 'It opens the saved passwords of this Space. Use at least 8 characters. LEVI can’t recover it.' : `To ${q.why}.`, q.make ? 'Set password' : 'Unlock')
    const word = field('Master password', 'password'), twice = q.make ? field('Type it again', 'password') : null
    if (q.again) problem('That isn’t the right master password.')
    word.focus()
    return () => {
      if (twice && word.value.length < 8) { problem('Use at least 8 characters.'); return null }
      if (twice && word.value !== twice.value) { problem('The two passwords are different.'); return null }
      return { word: word.value }
    }
  },
  choice(q: Extract<Question, { kind: 'choice' }>) {
    heading(q.bar, q.title, q.detail, '')
    const drawn = performance.now()
    const badge = document.createElement('span')
    badge.className = 'ask-badge'; badge.innerHTML = icon(q.icon); $('.ask-head').prepend(badge)
    const buttons = q.buttons.map((text, pick) => {
      const button = document.createElement('button')
      button.type = 'button'; button.className = `neo-btn lift${pick === q.main ? q.danger ? ' danger' : ' primary' : ''}`; button.textContent = text
      // The window may open under a click or key press meant for the page.
      if (pick === q.buttons.length - 1) window.setTimeout(() => button.focus(), 450)
      button.addEventListener('click', () => { if (performance.now() - drawn > 450) send({ pick }) })
      return button
    })
    $('footer').replaceChildren(...buttons.reverse())
    return () => null
  },
  share(q: Extract<Question, { kind: 'share' }>) {
    heading('Share your screen', `What should ${q.host} see?`, 'The site sees everything in what you choose, until you stop sharing.', 'Share')
    if (q.sound) offer('Also share this computer’s sound')
    submit.disabled = true
    for (const [title, sources] of [['Whole screen', q.sources.filter(item => item.screen)], ['One window', q.sources.filter(item => !item.screen)]] as const) {
      if (!sources.length) continue
      const group = document.createElement('fieldset'), legend = document.createElement('legend')
      legend.textContent = title; group.append(legend)
      for (const source of sources) {
        const row = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span')
        row.className = 'ask-source'; input.type = 'radio'; input.name = 'source'; input.value = source.id; name.textContent = source.name || 'Window without a name'; row.title = name.textContent
        input.addEventListener('change', () => { submit.disabled = false })
        const picture = document.createElement(source.picture ? 'img' : 'i')
        if (picture instanceof HTMLImageElement) { picture.src = source.picture!; picture.alt = '' }
        row.append(input, picture, name); group.append(row)
      }
      body.append(group)
    }
    body.querySelector('input')?.focus()
    return () => ({ id: new FormData(form).get('source'), sound: box.checked })
  },
}

void invoke<Question>('browser_ask', { action: 'state' }).then(question => {
  form.dataset.kind = question.kind
  const answer = question.kind === 'login' ? draw.login(question) : question.kind === 'prompt' ? draw.prompt(question) : question.kind === 'master' ? draw.master(question) : question.kind === 'choice' ? draw.choice(question) : draw.share(question)
  form.addEventListener('submit', event => { event.preventDefault(); const value = answer(); if (value) send(value) })
}).catch(problem)
const prompted = () => form.dataset.kind === 'prompt' && box.checked
$('[data-cancel]').addEventListener('click', () => { if (prompted()) send({ stop: true }); else cancel() })
window.addEventListener('keydown', event => { if (event.key === 'Escape') cancel() })
