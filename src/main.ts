import { spaceTools } from './space-tools'
import { invoke, listen } from './runtime'
import { applySpaceColour, backdrop, themeSettings, toaster, windowControls } from './appearance'
import { createProfileDialog, type BrowserProfile } from './profile-management'
import { createMascot } from './mascot'
import { icon } from './icons'
import { plainError } from './address-dialog'
import { sizeText } from './usage'
import './page-main.css'

type ProfileLaunch = { profileId: string; windowLabel: string; dataDirectory: string; reusedWindow: boolean }
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="titlebar" data-drag-region>
    <span class="brand" data-drag-region><span class="brand-mark" aria-hidden="true">L</span>LEVI Browser</span>
    <span class="titlebar-space" data-drag-region></span>
  </header>
  <main class="launch">
    <div class="launch-top">
      <section class="glass launch-choose">
        <div class="choose-head"><h1>Choose a <em>Space</em></h1><p>Each Space has its own sign-ins, cookies and history.</p></div>
        <div class="spaces" id="profile-grid" role="group" aria-label="Your Spaces"></div>
        <p class="spaces-problem" id="spaces-problem" role="alert"></p>
      </section>
    </div>
    <details class="glass launch-theme launch-skins"><summary>Skins</summary></details>
    <div class="launch-grid">
      <section class="glass launch-theme" aria-label="Default browser"><h2>Links from other apps</h2><p id="default-note">Checking…</p><button type="button" class="neo-btn primary lift" id="default-open">Make LEVI my default browser</button></section>
      <section class="glass launch-theme" aria-label="Sites and their Spaces"><h2>Sites and their Spaces</h2><p>A site in this list opens in its own Space when you type it, open its bookmark or click it in another app.</p>
        <ul id="rule-list"></ul>
        <form id="rule-form"><input id="rule-site" autocomplete="off" spellcheck="false" placeholder="github.com" aria-label="Website" required /><button type="button" class="neo-btn" id="rule-space" popovertarget="space-options"></button><div id="space-options" popover="auto" role="group" aria-label="Choose a Space"></div><button type="submit" class="neo-btn lift">Add</button></form>
        <p class="rule-problem" id="rule-problem" role="alert"></p></section>
      <section class="glass launch-theme" aria-label="Updates"><h2>Updates</h2><p id="update-note">Checking…</p>
        <label class="update-auto"><input type="checkbox" id="update-auto" />Keep LEVI up to date by itself</label>
        <button type="button" class="neo-btn lift" id="update-look">Check now</button><button type="button" class="neo-btn primary lift" id="update-restart" hidden>Restart and update</button></section>
    </div>
  </main>`
document.body.prepend(backdrop())
app.querySelector('.titlebar')!.append(windowControls())
app.querySelector('.launch-skins')!.append(themeSettings())
const announce = toaster()
const mascot = createMascot()
app.querySelector('.launch-top')!.append(mascot.element)
let profiles: BrowserProfile[] = []

async function openProfile(profileId: string) {
  try {
    const result = await invoke<ProfileLaunch>('open_profile', { profileId, currentProfileId: null })
    const name = profiles.find(profile => profile.id === profileId)?.name ?? profileId
    announce(result.reusedWindow ? `${name} brought forward.` : `${name} opened in its own window.`)
  } catch (cause) { announce(`Could not open the Space: ${String(cause)}`) }
}

const dialog = createProfileDialog(null, id => void openProfile(id))
window.addEventListener('levi:space-deleted', event => {
  const result = (event as CustomEvent<{ downloadsRemoved: number; transferred: boolean }>).detail
  announce(result.transferred ? 'Space deleted. Its saved information was moved to the selected Space.'
    : `Space removed. Locked files are cleared on restart.${result.downloadsRemoved ? ` ${result.downloadsRemoved} downloaded file${result.downloadsRemoved === 1 ? '' : 's'} removed.` : ''}`)
})

const opening = ['Shall we open it?', 'Nice colour.', 'Its sign-ins stay in there.', 'One click and it’s open.']

/* ---------- Which site belongs to which Space ---------- */
type Rule = { site: string; profileId: string }
async function renderRules(known?: Rule[]) {
  const list = app.querySelector<HTMLElement>('#rule-list')!, select = app.querySelector<HTMLButtonElement>('#rule-space')!
  const rules = known ?? await invoke<Rule[]>('browser_rules', { action: 'list' }).catch(() => [])
  const chosen = select.value
  const menu = app.querySelector<HTMLElement>('#space-options')!
  const current = profiles.find(p => p.id === chosen) ?? profiles[0]
  select.disabled = !current
  select.value = current?.id ?? ''
  select.textContent = current?.name ?? 'Space'
  select.setAttribute('aria-label', 'Space, ' + select.textContent)
  if (current) applySpaceColour(current.accent, select)
  menu.replaceChildren(...profiles.map(profile => {
    const option = document.createElement('button')
    option.type = 'button'
    option.textContent = profile.name
    option.setAttribute('aria-pressed', String(profile.id === current?.id))
    applySpaceColour(profile.accent, option)
    option.onclick = () => {
      select.value = profile.id
      menu.hidePopover()
      select.focus()
      void renderRules(rules)
    }
    return option
  }))
  menu.ontoggle = () => {
    if (menu.matches(':popover-open')) menu.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
  }
  menu.onkeydown = event => {
    const buttons = Array.from(menu.querySelectorAll('button'))
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 } as Record<string, number>)[event.key]
    if (next !== undefined) { event.preventDefault(); buttons[(next + buttons.length) % buttons.length]?.focus() }
  }
  list.replaceChildren(...rules.flatMap(rule => {
    const profile = profiles.find(item => item.id === rule.profileId)
    if (!profile) return []
    const row = document.createElement('li'), site = document.createElement('span'), space = document.createElement('b'), remove = document.createElement('button')
    applySpaceColour(profile.accent, row)
    site.textContent = rule.site; site.title = rule.site; space.textContent = profile.name
    remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Forget the Space for ${rule.site}`)
    remove.addEventListener('click', () => void invoke('browser_rules', { action: 'set', site: rule.site, profileId: null }).catch(error => announce(plainError(error))))
    row.append(site, space, remove)
    return [row]
  }))
}
app.querySelector<HTMLFormElement>('#rule-form')!.addEventListener('submit', async event => {
  event.preventDefault()
  const site = app.querySelector<HTMLInputElement>('#rule-site')!, problem = app.querySelector<HTMLElement>('#rule-problem')!
  problem.textContent = ''
  try { await invoke('browser_rules', { action: 'set', site: site.value, profileId: app.querySelector<HTMLButtonElement>('#rule-space')!.value }); mascot.cheer(`${site.value.trim()} is sorted.`); site.value = '' }
  catch (error) { problem.textContent = plainError(error) }
})
void listen<Rule[]>('browser:rules-changed', event => void renderRules(event.payload))

/* ---------- New versions ---------- */
type Update = { phase: 'idle' | 'checking' | 'loading' | 'current' | 'ready'; version: string | null; problem: string; current: string; auto: boolean; possible: boolean }
function paintUpdate(update: Update) {
  const look = app.querySelector<HTMLButtonElement>('#update-look')!, auto = app.querySelector<HTMLInputElement>('#update-auto')!
  const have = `You have LEVI ${update.current}.`
  app.querySelector('#update-note')!.textContent = !update.possible ? `${have} This copy wasn’t installed, so it can’t update itself.`
    : update.problem ? `${have} ${update.problem}`
      : { idle: have, checking: `${have} Looking for a newer one…`, loading: `${have} Downloading ${update.version}…`, current: `${have} That is the newest one.`, ready: `LEVI ${update.version} is ready. It is put in place when you close LEVI.` }[update.phase]
  look.hidden = !update.possible || update.phase === 'ready'; look.disabled = update.phase === 'checking' || update.phase === 'loading'
  auto.checked = update.auto; auto.disabled = !update.possible
  app.querySelector<HTMLElement>('#update-restart')!.hidden = update.phase !== 'ready'
}
const updateDo = (action: string, value?: boolean) => invoke<Update>('browser_update', { action, value }).then(paintUpdate).catch(error => announce(plainError(error)))
app.querySelector('#update-look')!.addEventListener('click', () => void updateDo('look'))
app.querySelector('#update-restart')!.addEventListener('click', () => void updateDo('restart'))
app.querySelector<HTMLInputElement>('#update-auto')!.addEventListener('change', event => void updateDo('auto', (event.target as HTMLInputElement).checked))
void listen<Update>('browser:update', event => paintUpdate(event.payload))
void updateDo('state')

/* ---------- Default browser ---------- */
async function paintDefault(action = 'state') {
  const note = app.querySelector<HTMLElement>('#default-note')!, open = app.querySelector<HTMLButtonElement>('#default-open')!
  try {
    const { isDefault, current } = await invoke<{ isDefault: boolean; current: string | null }>('browser_default', { action })
    note.textContent = isDefault ? 'LEVI is your default browser. A link from another app asks which Space it opens in.'
      : `Links open in ${current || 'another browser'} now. Make LEVI the default and each link asks which Space it opens in. Windows opens its settings: press “Set default” at the top there.`
    open.hidden = isDefault
  } catch { note.textContent = 'Could not read the default browser.' }
}
app.querySelector('#default-open')!.addEventListener('click', () => void paintDefault('open'))
window.addEventListener('focus', () => void paintDefault())
void paintDefault()

function tile(className: string, initial: string, name: string, label: string, onClick: () => void) {
  const open = document.createElement('button'), square = document.createElement('span'), middle = document.createElement('span'), title = document.createElement('span')
  open.type = 'button'; open.className = className; open.setAttribute('aria-label', label)
  square.className = 'space-square'; middle.className = 'space-initial'; title.className = 'space-name'
  middle.textContent = initial; title.textContent = name; title.title = name
  square.append(middle); open.append(square, title)
  open.addEventListener('click', onClick)
  return open
}

async function renderProfiles() {
  const grid = app.querySelector<HTMLElement>('#profile-grid')!, problem = app.querySelector<HTMLElement>('#spaces-problem')!
  try {
    profiles = await invoke<BrowserProfile[]>('list_profiles', { currentProfileId: null })
    problem.textContent = ''
    if (profiles[0]) applySpaceColour(profiles[0].accent)
    const tiles = profiles.map(profile => {
      const cell = document.createElement('div'), edit = document.createElement('button')
      cell.className = 'space-tile'
      applySpaceColour(profile.accent, cell)
      const open = tile('space-open', profile.avatar, profile.name, profile.open ? `Go to ${profile.name}, its window is open` : `Open ${profile.name}`, () => void openProfile(profile.id))
      if (profile.open) { const mark = document.createElement('i'); mark.className = 'space-live'; mark.title = 'Its window is open'; open.querySelector('.space-square')!.append(mark) }
      edit.type = 'button'; edit.className = 'neo-btn lift space-edit'; edit.innerHTML = `${icon('edit')}<span>Edit</span>`
      edit.setAttribute('aria-label', `Edit ${profile.name}`)
      edit.addEventListener('click', () => dialog.open(profile, [], profiles))
      const uses = document.createElement('small')
      uses.className = 'space-uses'; uses.dataset.space = profile.id; uses.hidden = true
      const tools = document.createElement('button')
      tools.className = 'neo-btn lift space-edit'
      tools.textContent = 'Tools'
      tools.setAttribute('aria-label', 'Tools for ' + profile.name)
      tools.onclick = () => spaceTools(profile, profiles)
      const actions = document.createElement('div')
      actions.className = 'space-actions'
      actions.append(edit, tools)
      open.append(uses); cell.append(open, actions)
      cell.addEventListener('pointerenter', () => mascot.notice(cell, `${profile.name}. ${opening[profile.name.length % opening.length]}`))
      return cell
    })
    const add = document.createElement('div')
    add.className = 'space-tile is-new'
    add.append(tile('space-open add-profile', '+', 'New Space', 'Add a Space', () => dialog.open(undefined, profiles.map(profile => profile.accent))))
    grid.replaceChildren(...tiles, add)
    if (document.visibilityState === 'visible') window.requestIdleCallback(() => void paintUsage(), { timeout: 1000 })
    void renderRules()
  } catch (cause) { problem.textContent = `Your Spaces could not be loaded: ${plainError(cause)}` }
}

/** What each Space uses, under its name, while Memory and storage is turned on (Tools, in a Space). */
async function paintUsage() {
  const rows = await invoke<{ id: string; memory: number; stored: number | null }[] | null>('browser_usage', { action: 'spaces' }).catch(() => null)
  for (const line of app.querySelectorAll<HTMLElement>('.space-uses')) {
    const row = rows?.find(item => item.id === line.dataset.space)
    line.hidden = !row
    if (row) line.textContent = [row.memory ? `${sizeText(row.memory)} memory` : 'Not open', row.stored === null ? '' : `${sizeText(row.stored)} stored`].filter(Boolean).join('\n')
  }
}
window.setInterval(() => { if (document.visibilityState === 'visible' && document.hasFocus()) void paintUsage() }, 5000)
window.addEventListener('focus', () => {
  if (!document.querySelector('dialog[open], :popover-open')) void renderProfiles()
})
window.addEventListener('levi:profiles-changed', () => void renderProfiles())
// A Space renamed or recoloured from one of its own windows.
void listen('browser:profiles-changed', () => void renderProfiles())
void renderProfiles()
