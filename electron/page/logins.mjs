// Finds sign-in fields on a page, tells the main process when one is used, and fills in the login
// the person picked in LEVI's box. The page's own code can't reach this.
import { ipcRenderer } from 'electron'

const send = (name, message = {}) => { try { ipcRenderer.send(`levi:passwords:${name}`, message) } catch { /* The page is closing. */ } }
const seen = new WeakSet() // Password fields that a "show" button turned into text.
const isInput = el => el instanceof HTMLInputElement
const shown = el => el.isConnected && !el.disabled && el.offsetWidth > 8 && el.offsetHeight > 8 && getComputedStyle(el).visibility !== 'hidden'
const auto = el => String(el.getAttribute('autocomplete') ?? '').toLowerCase()
const named = el => `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`
// Card codes and one-time codes are often password fields too.
const code = el => /cc-|one-time/.test(auto(el)) || (!/pass/i.test(named(el)) && /(^|[^a-z])(cvv|cvc|csc|otp|pin|ssn)([^a-z]|$)/i.test(named(el))) || (el.maxLength > 0 && el.maxLength <= 4)
const secret = el => isInput(el) && (el.type === 'password' || seen.has(el)) && !code(el)
const textual = el => isInput(el) && ['text', 'email', 'tel'].includes(el.type) && !seen.has(el) && !code(el)
const scope = el => [...(el.form ? el.form.elements : el.getRootNode().querySelectorAll('input'))].filter(isInput)
const signup = /sign-?up|regist|create|join|new-?account/i, signin = /log-?in|sign-?in|auth|session|account|identifier/i
const asksPassword = () => [...document.querySelectorAll('input[type=password]')].some(el => shown(el) && !code(el))

function kindOf(el) {
  const secrets = scope(el).filter(item => secret(item) && shown(item))
  const about = `${el.form?.getAttribute('action') ?? ''} ${el.form?.id ?? ''} ${el.form?.getAttribute('name') ?? ''} ${location.pathname}`
  if (secret(el)) {
    if (auto(el).includes('current-password')) return 'password'
    if (auto(el).includes('new-password')) return 'new'
    if (secrets.length >= 3) return secrets[0] === el ? 'password' : 'new'
    return secrets.length === 2 || (signup.test(about) && !signin.test(about)) ? 'new' : 'password'
  }
  if (!textual(el) || /search|query/i.test(named(el))) return null
  if (/username|webauthn/.test(auto(el))) return 'user'
  if (secrets.length) return userOf(el, secrets[0]) === el ? 'user' : null
  return (el.type === 'email' || /user|login|identifier|e-?mail/i.test(named(el))) && signin.test(about) ? 'user' : null
}
/** The name field that goes with a password field: marked as such, or the last fitting one before it. */
function userOf(el, password) {
  const all = scope(el), marked = all.find(item => /username/.test(auto(item)) && !secret(item))
  if (marked) return marked
  const before = all.slice(0, all.indexOf(password)).filter(item => textual(item) && shown(item))
  return before.findLast(item => item.type === 'email' || /user|login|e-?mail/i.test(named(item))) ?? before.at(-1) ?? null
}

let last = null
function notice(el, keys) {
  const kind = kindOf(el)
  if (!kind) return
  last = el
  const { x, y, height } = el.getBoundingClientRect()
  send('field', { kind, x, y, height, keys })
}
const target = event => event.composedPath()[0]
window.addEventListener('click', event => { const el = target(event); if (event.isTrusted && isInput(el) && event.button === 0) notice(el, false) }, true)
// Pressing anywhere else on the page closes the box.
window.addEventListener('pointerdown', event => { if (last && target(event) !== last) send('away') }, true)
window.addEventListener('focusin', event => { const el = target(event); if (isInput(el) && el.type === 'password') seen.add(el) }, true)
window.addEventListener('keydown', event => {
  const el = target(event)
  if (!event.isTrusted || !isInput(el)) return
  if (event.key === 'ArrowDown' && !event.altKey && !event.ctrlKey) notice(el, true)
  else if (event.key === 'Enter') collect(el)
  else if (el === last && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) send('away')
}, true)
// Clicking LEVI's box also takes the focus away; then the document itself has lost it.
window.addEventListener('focusout', event => { if (target(event) === last && document.hasFocus()) send('away') }, true)
for (const name of ['scroll', 'resize']) window.addEventListener(name, () => { if (last) send('away') }, { capture: true, passive: true })

/* ---------- Saving ---------- */
let watch = 0
function collect(el) {
  const all = scope(el), secrets = all.filter(item => secret(item) && shown(item) && item.value)
  if (!secrets.length) {
    const user = all.find(item => item.value && shown(item) && kindOf(item) === 'user')
    if (user) send('typed', { username: user.value, password: '' })
    return
  }
  const marked = secrets.find(item => auto(item).includes('new-password'))
  const password = marked ?? (secrets.length >= 3 ? secrets[1] : secrets.length === 2 && secrets[0].value !== secrets[1].value ? secrets[1] : secrets[0])
  send('typed', { username: userOf(el, secrets[0])?.value ?? '', password: password.value, fresh: Boolean(marked) || secrets.length > 1 })
  // Pages that sign in without loading a new page: the form goes away when it worked.
  clearInterval(watch)
  let gone = 0, turns = 0
  watch = setInterval(() => {
    gone = shown(password) ? 0 : gone + 1
    if (gone >= 2) { clearInterval(watch); send('settled', { password: asksPassword() }) }
    else if (++turns > 60) clearInterval(watch)
  }, 400)
}
window.addEventListener('submit', event => {
  const form = target(event), input = form instanceof HTMLFormElement ? [...form.elements].find(isInput) : null
  if (input) collect(input)
}, true)
window.addEventListener('click', event => {
  if (!event.isTrusted) return
  const button = event.composedPath().find(node => node instanceof HTMLElement && node.matches('button, input[type=submit], input[type=button], [role=button]'))
  if (!button || (button.form && button.type !== 'submit')) return
  const input = button.form ? [...button.form.elements].find(isInput) : [...button.getRootNode().querySelectorAll('input')].find(item => item.value && shown(item) && (secret(item) || kindOf(item) === 'user'))
  if (input) collect(input)
}, true)
if (window === window.top) window.addEventListener('load', () => setTimeout(() => send('settled', { page: true, password: asksPassword() }), 900))

/* ---------- Filling ---------- */
const { set: setValue } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
function put(el, value) {
  if (el.readOnly || el.disabled) return
  el.focus()
  setValue.call(el, value)
  for (const event of [new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }), new Event('change', { bubbles: true })]) el.dispatchEvent(event)
}
ipcRenderer.on('levi:passwords:fill', (_event, login) => {
  const start = last
  if (!start?.isConnected || login.origin !== location.origin) return
  const secrets = scope(start).filter(item => secret(item) && shown(item))
  if (login.username === null) { // A new password goes into its field and the one that repeats it.
    for (const el of secrets.filter(item => item === start || kindOf(item) === 'new')) put(el, login.password)
    return
  }
  const password = secret(start) ? start : secrets.find(item => kindOf(item) !== 'new') ?? null, user = secret(start) ? userOf(start, start) : start
  if (user && login.username && shown(user)) put(user, login.username)
  if (password) put(password, login.password)
})
