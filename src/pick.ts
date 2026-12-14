/* A link was clicked in another app. This small window asks which Space opens it. */
import { invoke, listen } from './runtime'
import { applySpaceColour, backdrop, windowControls } from './appearance'
import { plainError } from './address-dialog'
import type { BrowserProfile } from './profile-management'
import './page-pick.css'

type State = { urls: string[]; last: string | null; profiles: (BrowserProfile & { tabs: number })[] }
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="titlebar" data-drag-region><span data-drag-region>Open in which Space?</span></header>
  <main class="pick">
    <section class="pick-link"><span class="ic" aria-hidden="true"></span><div><strong></strong><small></small></div></section>
    <div class="pick-spaces" role="group" aria-label="Spaces"></div>
    <footer class="pick-foot">
      <label><input type="checkbox" id="pick-remember" /><span></span></label>
      <label><input type="checkbox" id="pick-private" /><span>Open in a private window of that Space</span></label>
      <p class="pick-error" role="alert"></p>
    </footer>
  </main>`
document.body.prepend(backdrop())
app.querySelector('.titlebar')!.append(windowControls())
const remember = app.querySelector<HTMLInputElement>('#pick-remember')!, secret = app.querySelector<HTMLInputElement>('#pick-private')!
const problem = app.querySelector<HTMLElement>('.pick-error')!
const isFile = (url: string) => url.startsWith('file:')
const hostOf = (url: string) => { try { if (isFile(url)) return decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() ?? ''); return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
let state: State = { urls: [], last: null, profiles: [] }
let busy = false

async function choose(profileId: string) {
  if (busy) return
  busy = true; problem.textContent = ''
  try { await invoke('browser_pick', { action: 'open', profileId, remember: remember.checked, private: secret.checked }) }
  catch (error) { problem.textContent = plainError(error) }
  finally { busy = false }
}

function paint(next: State) {
  const focused = (document.activeElement as HTMLElement | null)?.dataset.id
  state = next
  const { urls, profiles } = state, hosts = [...new Set(urls.map(hostOf))]
  app.querySelector('.ic')!.textContent = (hosts[0]?.[0] ?? '·').toUpperCase()
  app.querySelector('.pick-link strong')!.textContent = urls.length > 1 ? `${urls.length} ${urls.some(isFile) ? 'items' : 'links'}` : hosts[0] ?? ''
  const small = app.querySelector<HTMLElement>('.pick-link small')!
  small.textContent = urls.length > 1 ? hosts.join(', ') : urls[0] ?? ''; small.title = urls.join('\n')
  const webHosts = [...new Set(urls.filter(url => !isFile(url)).map(hostOf))]
  app.querySelector('label')!.hidden = !webHosts.length // Files have no site to remember.
  app.querySelector('label span')!.textContent = `Always open ${webHosts.length === 1 ? webHosts[0] : 'these sites'} in the Space I pick`
  const last = profiles.some(profile => profile.id === state.last) ? state.last : profiles[0]?.id
  applySpaceColour(profiles.find(profile => profile.id === last)?.accent ?? '#8CC4FF')
  app.querySelector('.pick-spaces')!.replaceChildren(...profiles.map((profile, i) => {
    const button = document.createElement('button')
    button.type = 'button'; button.className = 'pick-space lift'; button.dataset.id = profile.id
    applySpaceColour(profile.accent, button)
    const avatar = document.createElement('span'); avatar.className = 'av'; avatar.textContent = profile.avatar
    const name = document.createElement('span'); name.textContent = profile.name
    const detail = document.createElement('small')
    detail.textContent = `${profile.tabs ? `${profile.tabs} tab${profile.tabs === 1 ? '' : 's'} open` : 'Not open'}${profile.id === state.last ? ' · used last time' : ''}`
    name.append(detail); button.append(avatar, name)
    if (i < 9) { const key = document.createElement('kbd'); key.textContent = String(i + 1); button.append(key) }
    button.addEventListener('click', () => void choose(profile.id))
    return button
  }))
  app.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(focused ?? last ?? '')}"]`)?.focus()
}

window.addEventListener('keydown', event => {
  const buttons = [...app.querySelectorAll<HTMLButtonElement>('.pick-space')], at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const picked = /^[1-9]$/.test(event.key) ? state.profiles[Number(event.key) - 1] : undefined
  if (event.key === 'Escape') void invoke('browser_pick', { action: 'cancel' })
  else if (picked) void choose(picked.id)
  else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && buttons.length) { event.preventDefault(); buttons[(at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus() }
})
const refresh = () => void invoke<State>('browser_pick', { action: 'state' }).then(paint).catch(error => { problem.textContent = plainError(error) })
void listen<State>('browser:pick-changed', event => paint(event.payload))
void listen('browser:profiles-changed', refresh)
refresh()
