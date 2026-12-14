/* The Passwords window of one Space. Passwords themselves only arrive after Windows Hello or the master password. */
import { applySpaceColour, backdrop, toaster, windowControls } from './appearance'
import { plainError } from './address-dialog'
import { invoke, listen } from './runtime'
import './page-passwords.css'

type Login = { id: string; origin: string; site: string; username: string; changed: number; used: number; hasNote: boolean; weak: boolean; reused: number }
type State = { logins: Login[]; never: string[]; made: { index: number; site: string; at: number }[]; offer: boolean; askFill: boolean; master: boolean; hello: boolean }
type Found = { file: string; added: number; same: number; different: number; skipped: number }
type Shown = { password: string; note: string }
type View = { kind: 'none' | 'new' | 'settings' } | { kind: 'login' | 'edit'; id: string }

const query = new URLSearchParams(location.search), profileId = query.get('profile') ?? ''
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="titlebar" data-drag-region><span data-drag-region>Passwords</span></header>
  <main class="vault">
    <aside>
      <input type="search" class="vault-search" placeholder="Search" aria-label="Search passwords" spellcheck="false" />
      <div class="vault-checks"></div>
      <ul class="vault-list" aria-label="Saved logins"></ul>
      <footer><button type="button" class="neo-btn primary lift" data-go="new">Add login</button><button type="button" class="neo-btn lift" data-go="settings">Import &amp; settings</button></footer>
    </aside>
    <section class="vault-detail" aria-live="polite"></section>
  </main>`
document.body.prepend(backdrop())
app.querySelector('.titlebar')!.append(windowControls())
const search = app.querySelector<HTMLInputElement>('.vault-search')!, list = app.querySelector<HTMLElement>('.vault-list')!, checks = app.querySelector<HTMLElement>('.vault-checks')!, detail = app.querySelector<HTMLElement>('.vault-detail')!
const toast = toaster()
let state: State = { logins: [], never: [], made: [], offer: true, askFill: false, master: false, hello: true }
let view: View = { kind: 'none' }, only: 'all' | 'weak' | 'reused' = 'all', loaded = false

const call = <T = null>(action: string, values: Record<string, unknown> = {}) => invoke<T>('passwords', { profileId, action, ...values })
const attempt = async (work: () => Promise<unknown>) => { try { await work() } catch (error) { toast(plainError(error)) } }
function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') { const element = document.createElement(tag); element.className = className; element.textContent = text; return element }
function button(text: string, run: () => unknown, className = 'neo-btn lift') { const element = make('button', className, text); element.type = 'button'; element.addEventListener('click', () => void attempt(async () => { await run() })); return element }
function field(label: string, value = '', type = 'text') {
  const row = make('label', 'vault-field', label), input = make('input')
  input.type = type; input.value = value; input.autocomplete = 'off'; input.spellcheck = false; row.append(input)
  return { row, input }
}
const day = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const go = (next: View) => { view = next; paint() }

function paintList() {
  const weak = state.logins.filter(login => login.weak).length, reused = state.logins.filter(login => login.reused).length, text = search.value.trim().toLowerCase()
  if ((only === 'weak' && !weak) || (only === 'reused' && !reused)) only = 'all'
  checks.replaceChildren(...([['all', `All ${state.logins.length}`], ['weak', `Weak ${weak}`], ['reused', `Reused ${reused}`]] as const).map(([id, label]) => {
    const chip = button(label, () => { only = id; paintList() }, `vault-chip${only === id ? ' is-on' : ''}${id !== 'all' && !label.endsWith(' 0') ? ' is-bad' : ''}`)
    chip.setAttribute('aria-pressed', String(only === id)); chip.disabled = id !== 'all' && label.endsWith(' 0')
    return chip
  }))
  const found = state.logins.filter(login => (only === 'all' || (only === 'weak' ? login.weak : login.reused)) && `${login.site} ${login.username}`.toLowerCase().includes(text))
  list.replaceChildren(...found.map(login => {
    const item = make('li'), row = button('', () => go({ kind: 'login', id: login.id }), 'vault-row'), name = make('span', 'vault-name')
    if ('id' in view && view.id === login.id) row.setAttribute('aria-current', 'true')
    name.append(make('strong', '', login.site), make('small', '', login.username || 'No user name'))
    row.append(make('span', 'vault-letter', login.site[0]?.toUpperCase() ?? '·'), name)
    if (login.weak || login.reused) row.append(make('span', 'vault-flag', login.weak ? 'Weak' : 'Reused'))
    item.append(row)
    return item
  }))
  if (!found.length) list.append(make('li', 'vault-empty', !loaded ? '' : state.logins.length ? 'Nothing matches.' : 'No passwords in this Space yet.'))
}

function paintLogin(login: Login) {
  const card = make('div', 'vault-card'), secret = make('code', 'vault-secret', '••••••••••••'), note = make('p', 'vault-note')
  let open: Shown | null = null
  const reveal = button('Show', async () => {
    open = open ? null : await call<Shown>('show', { id: login.id })
    secret.textContent = open?.password ?? '••••••••••••'; reveal.textContent = open ? 'Hide' : 'Show'; note.textContent = open?.note ?? (login.hasNote ? 'Choose Show to read the note.' : '')
  })
  note.textContent = login.hasNote ? 'Choose Show to read the note.' : ''
  const line = (label: string, value: HTMLElement, ...buttons: HTMLElement[]) => { const row = make('div', 'vault-line'), text = make('div'); text.append(make('small', '', label), value); row.append(text, ...buttons); return row }
  card.append(
    make('h1', '', login.site),
    line('Website', make('span', '', login.origin), button('Open', () => call('visit', { id: login.id }))),
    line('User name', make('span', '', login.username || 'None'), ...(login.username ? [button('Copy', async () => { await call('copy-name', { id: login.id }); toast('User name copied.') })] : [])),
    line('Password', secret, reveal, button('Copy', async () => { await call('copy', { id: login.id }); toast('Password copied. LEVI clears it from the clipboard in 30 seconds.') })),
    ...(login.weak ? [make('p', 'vault-alert', 'This password is easy to guess. Change it on the website; LEVI can make a strong one there.')] : []),
    ...(login.reused ? [make('p', 'vault-alert', `The same password is used on ${login.reused === 1 ? 'another site' : `${login.reused} other sites`}. If one is stolen, the others are open too.`)] : []),
    note, make('p', 'vault-muted', `Changed ${day(login.changed)}${login.used ? ` · last used ${day(login.used)}` : ''}`),
  )
  const foot = make('div', 'vault-actions')
  foot.append(button('Edit', async () => { const now = await call<Shown>('show', { id: login.id }); paintForm(login, now) }), button('Delete', async () => { if (await call<boolean>('remove', { id: login.id })) go({ kind: 'none' }) }, 'neo-btn danger lift'))
  card.append(foot); detail.replaceChildren(card)
}

function paintForm(login: Login | null, now: Shown | null = null) {
  if (login) view = { kind: 'edit', id: login.id }
  const form = make('form', 'vault-card'), site = field('Website', login?.origin ?? ''), name = field('User name or email', login?.username ?? ''), secret = field('Password', now?.password ?? '', 'password'), note = field('Note', now?.note ?? '')
  site.input.placeholder = 'example.com'
  const show = button('Show', () => { const hidden = secret.input.type === 'password'; secret.input.type = hidden ? 'text' : 'password'; show.textContent = hidden ? 'Hide' : 'Show' })
  const length = field('Length', '20', 'number'), symbols = field('Symbols', '', 'checkbox'), maker = make('div', 'vault-maker')
  length.input.min = '8'; length.input.max = '64'; symbols.input.checked = true
  maker.append(button('Make a strong password', async () => { secret.input.value = await call<string>('make', { length: length.input.value, symbols: symbols.input.checked }); secret.input.type = 'text'; show.textContent = 'Hide' }), length.row, symbols.row, show)
  const foot = make('div', 'vault-actions'), save = make('button', 'neo-btn primary lift', 'Save')
  save.type = 'submit'; foot.append(save, button('Cancel', () => go(login ? { kind: 'login', id: login.id } : { kind: 'none' })))
  form.append(make('h1', '', login ? `Edit ${login.site}` : 'Add a login'), site.row, name.row, secret.row, maker, note.row, foot)
  form.addEventListener('submit', event => { event.preventDefault(); void attempt(async () => {
    const id = await call<string>('save', { id: login?.id, site: site.input.value, username: name.input.value, password: secret.input.value, note: note.input.value })
    view = { kind: 'login', id }; await refresh(); toast('Saved.')
  }) })
  detail.replaceChildren(form); site.input.focus()
}

function toggle(label: string, help: string, on: boolean, change: (next: boolean) => Promise<unknown>) {
  const row = make('label', 'vault-toggle'), text = make('span'), input = make('input')
  text.append(make('strong', '', label), make('small', '', help)); input.type = 'checkbox'; input.checked = on
  input.addEventListener('change', () => void attempt(() => change(input.checked)).then(() => refresh()))
  row.append(input, text)
  return row
}
function section(title: string, text: string, ...items: HTMLElement[]) { const part = make('section', 'vault-card'); part.append(make('h2', '', title), ...(text ? [make('p', '', text)] : []), ...items); return part }

async function importFile(place: HTMLElement) {
  const found = await call<Found | null>('import')
  if (!found) return
  const box = make('div', 'vault-import'), replace = toggle('Replace the ones that differ', 'Otherwise LEVI keeps what it already has.', false, async () => undefined)
  const lines = [`${found.added} new`, `${found.same} already saved`, ...(found.different ? [`${found.different} with another password than LEVI has`] : []), ...(found.skipped ? [`${found.skipped} left out: no website or no password, such as phone apps`] : [])]
  const facts = make('ul'); facts.append(...lines.map(line => make('li', '', line)))
  const buttons = make('div', 'vault-actions')
  buttons.append(button('Import', async () => {
    const done = await call<{ added: number; replaced: number }>('import-go', { replace: replace.querySelector('input')!.checked })
    const left = make('div', 'vault-actions')
    left.append(button('Delete the file', async () => { await call('import-delete'); box.remove(); toast('The file is deleted.') }, 'neo-btn danger lift'), button('Keep it', async () => { await call('import-end'); box.remove() }))
    box.replaceChildren(make('strong', '', `${done.added} added${done.replaced ? `, ${done.replaced} replaced` : ''}.`), make('p', '', `“${found.file}” still holds these passwords, and anyone can read it. Deleting it can’t be undone.`), left)
    await refresh(false)
  }, 'neo-btn primary lift'), button('Cancel', async () => { await call('import-end'); box.remove() }))
  box.append(make('strong', '', found.file), facts, ...(found.different ? [replace] : []), buttons)
  place.querySelector('.vault-import')?.remove(); place.append(box)
}

function paintSettings() {
  const imports = section('Bring passwords in', 'In Chrome, Edge, Brave or Firefox, open its password settings and choose Export. Then pick that CSV file here. Other password managers work too.')
  imports.append(button('Choose file', () => importFile(imports)), button('Export this Space', async () => { const file = await call<string | null>('export'); if (file) toast(`Saved as ${file}. Delete it when you are done.`) }))
  const lock = section('Lock', state.master ? 'Your master password opens these passwords. LEVI can’t recover it.' : state.hello ? 'Windows Hello asks for your PIN, fingerprint or face before a password is shown or copied.' : 'Windows Hello isn’t set up on this computer, so LEVI asks you to choose a master password.',
    state.master ? button('Change master password', async () => { if (await call('master', { on: true, change: true })) toast('Master password changed.') }) : button('Use a master password instead', async () => { if (await call('master', { on: true })) { toast('Master password set.'); await refresh() } }),
    ...(state.master ? [button('Use Windows Hello instead', async () => { await call('master', { on: false }); toast('Windows Hello protects your passwords again.'); await refresh() })] : []))
  const rules = section('On websites', '',
    toggle('Offer to save passwords', 'LEVI asks after you sign in somewhere new.', state.offer, value => call('setting', { key: 'offer', value })),
    toggle('Ask before filling in', 'Confirm it’s you before a password goes into a page.', state.askFill, value => call('setting', { key: 'askFill', value })))
  const rows = (items: [string, HTMLElement][]) => items.map(([text, action]) => { const row = make('div', 'vault-line'); row.append(make('span', '', text), action); return row })
  detail.replaceChildren(imports, lock, rules,
    ...(state.never.length ? [section('Never save here', '', ...rows(state.never.map(origin => [origin, button('Allow again', () => call('ask-again', { origin }))])))] : []),
    ...(state.made.length ? [section('Recently made', 'Strong passwords LEVI made in the last 30 days that aren’t saved with a login.', ...rows(state.made.map(item => [`${item.site} · ${day(item.at)}`, button('Copy', async () => { await call('copy-made', { index: item.index }); toast('Password copied. LEVI clears it from the clipboard in 30 seconds.') })])))] : []))
}

function paint() {
  paintList()
  const current = 'id' in view ? state.logins.find(login => login.id === (view as { id: string }).id) : undefined
  if (view.kind === 'settings') paintSettings()
  else if (view.kind === 'new') paintForm(null)
  else if (current) paintLogin(current)
  else {
    const empty = make('div', 'vault-card vault-hello')
    empty.append(make('h1', '', state.logins.length ? 'Pick a login' : 'Your passwords live here'), make('p', '', state.logins.length ? 'Choose one on the left to see, copy or change it.' : 'Sign in to a website and LEVI offers to save the password, or bring them in from another browser. They stay on this computer, encrypted, and only in this Space.'), ...(state.logins.length ? [] : [button('Import passwords', () => go({ kind: 'settings' }), 'neo-btn primary lift')]))
    detail.replaceChildren(empty)
  }
}
async function refresh(all = true) {
  try { state = await call<State>('state'); loaded = true } catch (error) { detail.replaceChildren(section('Passwords can’t be opened', plainError(error))); return }
  if (all) paint(); else paintList()
}

for (const item of app.querySelectorAll<HTMLElement>('[data-go]')) item.addEventListener('click', () => go({ kind: item.dataset.go as 'new' | 'settings' }))
search.addEventListener('input', paintList)
// What is being typed or imported stays; only the list follows a change made elsewhere.
void listen('passwords:changed', () => void refresh(view.kind === 'none' || view.kind === 'login'))
void listen<string>('passwords:search', event => { search.value = event.payload; paintList() })
void invoke<{ id: string; name: string; accent: string }[]>('list_profiles', { currentProfileId: profileId }).then(profiles => {
  const own = profiles.find(profile => profile.id === profileId)
  if (!own) return
  applySpaceColour(own.accent); app.querySelector('.titlebar > span')!.textContent = `Passwords · ${own.name}`
}).catch(() => undefined)
search.value = query.get('search') ?? ''
void refresh().then(() => {
  const fits = search.value ? state.logins.filter(login => login.site === search.value) : []
  if (search.value && !fits.length) search.value = ''
  if (fits.length) go({ kind: 'login', id: fits[0].id }); else paintList()
  if (!fits.length) search.focus()
})
