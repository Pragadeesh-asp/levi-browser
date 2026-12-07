import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { applySpaceColour, backdrop, swatchPicker, themeSettings, toaster, windowControls } from './appearance'
import { createProfileDialog, type BrowserProfile } from './profile-management'
import './page-main.css'

type ProfileLaunch = { profileId: string; windowLabel: string; dataDirectory: string; reusedWindow: boolean }
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="titlebar" data-tauri-drag-region>
    <span class="brand" data-tauri-drag-region><span class="brand-mark" aria-hidden="true">L</span>LEVI Browser</span>
    <span class="titlebar-space" data-tauri-drag-region></span>
  </header>
  <main class="launch">
    <section class="glass sheen launch-hero">
      <span class="eyebrow"><span class="live-dot" aria-hidden="true"></span>Private browsing Spaces</span>
      <h1>One browser.<br /><em>Your Spaces.</em></h1>
      <p>Each Space keeps its own sign-ins, cookies and history in its own storage, and opens in its own window with its own colour.</p>
      <div class="hero-actions"><button class="neo-btn yellow lift add-profile" type="button">＋ Add Space</button><span class="count" id="profile-count">Loading Spaces…</span></div>
    </section>
    <div class="launch-grid">
      <section class="spaces" id="profile-grid" aria-label="Saved Spaces"></section>
      <aside class="glass launch-theme" aria-label="Theme"><h2>Theme</h2></aside>
    </div>
  </main>`
document.body.prepend(backdrop())
app.querySelector('.titlebar')!.append(windowControls())
app.querySelector('.launch-theme')!.append(themeSettings())
const announce = toaster()
let profiles: BrowserProfile[] = []

async function openProfile(profileId: string) {
  try {
    const result = await invoke<ProfileLaunch>('open_profile', { profileId, currentProfileId: null })
    const name = profiles.find(profile => profile.id === profileId)?.name ?? profileId
    announce(result.reusedWindow ? `${name} brought forward.` : `${name} opened in its own window.`)
  } catch (cause) { announce(`Could not open the Space: ${String(cause)}`) }
}

const dialog = createProfileDialog(null, id => void openProfile(id))
app.querySelector('.add-profile')!.addEventListener('click', () => dialog.open(undefined, profiles.map(profile => profile.accent)))

async function recolour(profile: BrowserProfile, accent: string) {
  try {
    await invoke('update_profile', { currentProfileId: null, profileId: profile.id, name: profile.name, avatar: profile.avatar, accent })
    profile.accent = accent
    void renderProfiles()
  } catch (cause) { announce(`Could not save the colour: ${String(cause)}`) }
}

function button(label: string, className: string, onClick: () => void) {
  const element = document.createElement('button')
  element.type = 'button'; element.className = `neo-btn lift ${className}`; element.textContent = label
  element.addEventListener('click', onClick)
  return element
}

async function renderProfiles() {
  const grid = app.querySelector<HTMLElement>('#profile-grid')!
  const count = app.querySelector<HTMLElement>('#profile-count')!
  try {
    profiles = await invoke<BrowserProfile[]>('list_profiles', { currentProfileId: null })
    if (profiles[0]) applySpaceColour(profiles[0].accent)
    count.textContent = `${profiles.length} ${profiles.length === 1 ? 'Space' : 'Spaces'} on this device`
    const cards: HTMLElement[] = []
    for (const profile of profiles) {
      const path = await invoke<string>('profile_directory', { profileId: profile.id })
      const card = document.createElement('article')
      card.className = 'glass space-card'
      applySpaceColour(profile.accent, card)
      const band = document.createElement('div'); band.className = 'band'
      const avatar = document.createElement('span'); avatar.className = 'av'; avatar.textContent = profile.avatar
      band.append(avatar)
      const body = document.createElement('div'); body.className = 'body'
      const title = document.createElement('h3'); title.textContent = profile.name
      const directory = document.createElement('code'); directory.textContent = path; directory.title = path
      const colours = swatchPicker(() => profile.accent, accent => { applySpaceColour(accent, card); void recolour(profile, accent) })
      const actions = document.createElement('div'); actions.className = 'actions'
      actions.append(
        button('Open ↗', 'primary', () => void openProfile(profile.id)),
        button('Edit', '', () => dialog.open(profile)),
        button('Close window', '', async () => { try { await invoke('close_profile', { profileId: profile.id }); announce(`${profile.name} window closed. Its data stays saved.`) } catch (cause) { announce(String(cause)) } }),
      )
      body.append(title, directory, colours.element, actions)
      card.append(band, body)
      cards.push(card)
    }
    grid.replaceChildren(...cards)
  } catch (cause) { count.textContent = 'Could not load saved Spaces'; announce(`Space list error: ${String(cause)}`) }
}

window.addEventListener('levi:profiles-changed', () => void renderProfiles())
// A Space renamed or recoloured from one of its own windows.
void listen('browser:profiles-changed', () => void renderProfiles())
void renderProfiles()
