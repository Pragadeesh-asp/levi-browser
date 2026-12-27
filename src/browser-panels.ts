import { invoke, listen } from './runtime'
import { icon } from './icons'

type Snapshot = {
  host: string
  settings: Record<string, boolean>
  site: { javascriptEnabled?: boolean; popups?: boolean; thirdPartyCookies?: boolean; neverSleep?: boolean; answerBanners?: boolean; ads?: boolean } | null
  trackers: { host: string; blocked: boolean; url: string; rule: string }[]
  requests: { host: string; blocked: boolean; type: string; url: string }[]
  sites: { host: string; permissions: Record<string, string>; trackerAllow: string[]; trackerBlock: string[] }[]
  filterUpdatedAt: string | null
  filterEngineReady: boolean
  downloadDirectory: string
  siteName: string
  clearsOnClose: boolean
  sleepMinutes: number
  floatOnSwitch: boolean
  tidyHours: number
  autoGroup: boolean
  verticalTabs: boolean
  blockScams: boolean
  blockAdult: boolean
  adultSites: number
  scamUpdatedAt: string | null
  scamSites: number
}
type Download = { id: string; filename: string; state: string; bytesPerSecond?: number; receivedBytes: number; totalBytes: number; startedAt: number }

const command = <T = unknown>(name: string, profileId: string, values: Record<string, unknown> = {}) =>
  invoke<T>(name, { profileId, ...values })

function button(text: string, action: () => void | Promise<void>, className = 'neo-btn lift') {
  const element = document.createElement('button')
  element.type = 'button'; element.className = className; element.textContent = text
  element.addEventListener('click', () => { void action() })
  return element
}

function section(title: string, detail?: string) {
  const wrap = document.createElement('section'); wrap.className = 'privacy-section'
  const heading = document.createElement('h3'); heading.textContent = title
  wrap.append(heading)
  if (detail) { const note = document.createElement('p'); note.textContent = detail; wrap.append(note) }
  return wrap
}

function settingRow(label: string, value: boolean, change: (next: boolean) => void) {
  const row = document.createElement('label'); row.className = 'privacy-toggle'
  const text = document.createElement('span'); text.textContent = label
  const input = document.createElement('input'); input.type = 'checkbox'; input.checked = value
  input.addEventListener('change', () => change(input.checked))
  row.append(text, input); return row
}

function textLine(text: string, className = '') {
  const element = document.createElement('p'); element.className = className; element.textContent = text; return element
}

export function installBrowserTools(
  root: HTMLElement,
  profileId: string,
  setOverlay: (name: string, open: boolean) => void,
  showMessage: (message: string) => void,
  currentUrl: () => string | null,
  closeChromePanels: () => void,
) {
  const tools = root.querySelector<HTMLElement>('.toolbar-tools')!
  tools.insertAdjacentHTML('beforeend', `
    <button class="icon-button lift" id="downloads-button" type="button" aria-label="Downloads" title="Downloads (Ctrl+J)">${icon('download')}<span class="download-badge" id="download-badge" hidden></span></button>
    <button class="icon-button lift" id="passwords-button" type="button" aria-label="Passwords" title="Passwords">${icon('key')}</button>
    <button class="icon-button lift" id="privacy-button" type="button" aria-label="Privacy controls" title="Privacy controls">${icon('privacy')}</button>
    <button class="icon-button lift" id="private-button" type="button" aria-label="Open private window" title="Open private window">${icon('private')}</button>
  `)
  root.insertAdjacentHTML('beforeend', `
    <section class="overlay-panel tools-panel" id="privacy-panel" hidden aria-label="Privacy controls">
      <header class="tools-head"><div><span class="eyebrow">Local controls</span><h2>Privacy center</h2></div><span class="tools-host" id="privacy-host">New tab</span><button type="button" class="icon-button lift" data-close-privacy aria-label="Close privacy controls">×</button></header>
      <div class="tools-scroll" id="privacy-content"></div>
    </section>
    <section class="overlay-panel tools-panel" id="downloads-panel" hidden aria-label="Downloads">
      <header class="tools-head"><div><span class="eyebrow">Saved on this device</span><h2>Downloads</h2></div><button type="button" class="icon-button lift" data-close-downloads aria-label="Close downloads">×</button></header>
      <div class="download-location"><code id="download-directory"></code><button type="button" class="neo-btn lift" id="choose-download-directory">Choose folder</button></div>
      <input type="search" id="download-search" aria-label="Search download history" placeholder="Search by name or status" />
      <ul class="overlay-list" id="downloads-list"></ul>
    </section>
  `)

  const privacyButton = root.querySelector<HTMLButtonElement>('#privacy-button')!
  const downloadsButton = root.querySelector<HTMLButtonElement>('#downloads-button')!
  const privateButton = root.querySelector<HTMLButtonElement>('#private-button')!
  const privacyPanel = root.querySelector<HTMLElement>('#privacy-panel')!
  const downloadsPanel = root.querySelector<HTMLElement>('#downloads-panel')!
  const privacyContent = root.querySelector<HTMLElement>('#privacy-content')!
  const privacyHost = root.querySelector<HTMLElement>('#privacy-host')!
  const downloadsList = root.querySelector<HTMLUListElement>('#downloads-list')!
  const downloadDirectory = root.querySelector<HTMLElement>('#download-directory')!
  let snapshot: Snapshot | null = null
  let privacyOpen = false
  let downloadsOpen = false
  let privacyBusy = false

  function closePrivacy() {
    if (!privacyOpen) return
    privacyOpen = false; privacyPanel.hidden = true; setOverlay('privacy-panel', false)
  }
  function closeDownloads() {
    if (!downloadsOpen) return
    downloadsOpen = false; downloadsPanel.hidden = true; setOverlay('downloads-panel', false)
  }
  function closeAll() { closePrivacy(); closeDownloads() }

  async function refreshPrivacy() {
    if (privacyBusy || !privacyOpen) return
    privacyBusy = true
    try {
      snapshot = await command<Snapshot>('privacy_snapshot', profileId, { url: currentUrl() })
      privacyHost.textContent = snapshot.host || 'No website open'
      paintPrivacy()
    } catch (error) { showMessage(`Could not read privacy settings: ${String(error)}`) }
    finally { privacyBusy = false }
  }

  function paintPrivacy() {
    if (!snapshot) return
    const content = document.createDocumentFragment()
    const status = section('Ads and trackers', snapshot.filterUpdatedAt ? `LEVI uses the lists of uBlock Origin and EasyList, also for video ads. Last checked ${new Date(snapshot.filterUpdatedAt).toLocaleString()}; LEVI looks for new ones every six hours.` : 'The full ad lists are being fetched. Until then a small built-in list is in use.')
    status.append(button('Update the lists now', async () => {
      const update = root.querySelector<HTMLButtonElement>('#privacy-update')
      if (update) update.disabled = true
      try {
        const result = await command<{ filterUpdatedAt: string }>('privacy_update_lists', profileId)
        showMessage(`Ad lists updated ${new Date(result.filterUpdatedAt).toLocaleString()}. Reload open pages to use them.`)
        await refreshPrivacy()
      } catch (error) { showMessage(`Filter update failed: ${String(error)}`) }
      finally { if (update) update.disabled = false }
    }, 'neo-btn lift privacy-update'))
    status.querySelector('button')!.id = 'privacy-update'
    content.append(status)

    const global = section('Global protections')
    const globalRows: [string, string][] = [
      ['blockTrackers', 'Block ads and trackers'],
      ['blockThirdPartyCookies', 'Block third-party cookies'],
      ['blockPopups', 'Block pop-up windows'],
      ['answerBanners', 'Decline cookie banners for me'],
      ['javascriptEnabled', 'Allow JavaScript by default'],
    ]
    for (const [key, label] of globalRows) global.append(settingRow(label, snapshot.settings[key] !== false, async value => {
      try { await command('privacy_set_setting', profileId, { key, value }); await refreshPrivacy() }
      catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
    }))
    content.append(global)

    const scams = section('Scam sites', snapshot.scamSites
      ? `${snapshot.scamSites.toLocaleString()} known fake and harmful sites. List updated ${snapshot.scamUpdatedAt ? new Date(snapshot.scamUpdatedAt).toLocaleString() : 'earlier'}. Addresses are compared on this PC and never sent away.`
      : 'The list of known scam sites has not been downloaded yet. Addresses that imitate well-known sites are already caught.')
    scams.append(settingRow('Warn me before scam sites open', snapshot.blockScams, async value => {
      try { await command('browser_set_preference', profileId, { key: 'blockScams', value }); await refreshPrivacy() }
      catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
    }))
    const updateScams = button('Update the list now', async () => {
      updateScams.disabled = true
      try { await command('privacy_update_scams', profileId); showMessage('Scam list updated.'); await refreshPrivacy() }
      catch (error) { showMessage(`Scam list update failed: ${String(error)}`) }
      finally { updateScams.disabled = false }
    })
    scams.append(updateScams)
    content.append(scams)

    const adult = section('Adult sites', `Pornography and other adult sites don’t open, in any Space or private window, and Google, Bing, DuckDuckGo, Brave and Yahoo searches leave adult results out. ${snapshot.adultSites ? `${snapshot.adultSites.toLocaleString()} known sites, compared on this PC.` : 'The full list has not been downloaded yet; well-known sites are already blocked.'}`)
    adult.append(settingRow('Block adult sites', snapshot.blockAdult, async value => {
      try { await command('browser_set_preference', profileId, { key: 'blockAdult', value }) }
      catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
      await refreshPrivacy()
    }))
    if (snapshot.blockAdult) adult.append(textLine('LEVI asks for Windows Hello before this can be turned off, if it is set up on this PC.'))
    content.append(adult)

    const site = section('This website', snapshot.host ? `Site-specific choices apply to ${snapshot.host}.` : 'Open a website to manage its permissions and cookies.')
    const host = snapshot.host
    if (host) {
      const currentSite = snapshot.site ?? {}
      for (const [kind, label, value] of [
        ['ads', 'Block ads and trackers on this site', currentSite.ads !== false && snapshot.settings.blockTrackers !== false],
        ['javascript', 'Allow JavaScript on this site', currentSite.javascriptEnabled ?? snapshot.settings.javascriptEnabled !== false],
        ['popups', 'Allow pop-ups on this site', currentSite.popups ?? snapshot.settings.blockPopups === false],
        ['answerBanners', 'Decline cookie banners on this site', currentSite.answerBanners ?? snapshot.settings.answerBanners !== false],
        ['thirdPartyCookies', 'Allow third-party cookies on this site', currentSite.thirdPartyCookies ?? snapshot.settings.blockThirdPartyCookies === false],
      ] as [string, string, boolean][]) site.append(settingRow(label, value, async next => {
        try { await command('privacy_set_site_rule', profileId, { host, kind, value: next }); await refreshPrivacy() }
        catch (error) { showMessage(`Could not change the site rule: ${String(error)}`) }
      }))
    }
    if (host) {
      const { siteName } = snapshot
      site.append(settingRow('Never put this site to sleep', Boolean(snapshot.site?.neverSleep), async value => {
        try { await command('privacy_set_site_rule', profileId, { host, kind: 'neverSleep', value }); await refreshPrivacy() }
        catch (error) { showMessage(`Could not change the site rule: ${String(error)}`) }
      }), settingRow(`Clear ${siteName}’s data when I close its last tab`, snapshot.clearsOnClose, async value => {
        try { await command('privacy_set_site_rule', profileId, { host: siteName, kind: 'clearOnClose', value }); await refreshPrivacy() }
        catch (error) { showMessage(`Could not change the site rule: ${String(error)}`) }
      }))
      // Two clicks instead of a system dialog, as for clearing the history.
      const label = `Clear ${siteName}’s data now`
      let armed = 0
      const clearSite = button(label, async () => {
        if (!armed) {
          clearSite.textContent = 'This signs you out of it. Click again to clear'
          armed = window.setTimeout(() => { armed = 0; clearSite.textContent = label }, 4000)
          return
        }
        window.clearTimeout(armed); armed = 0; clearSite.disabled = true
        try {
          await command('privacy_clear_site', profileId, { host })
          closePrivacy(); showMessage(`Cleared everything ${siteName} saved in this Space.`)
        } catch (error) { showMessage(`Could not clear the site: ${String(error)}`) }
        finally { clearSite.disabled = false; clearSite.textContent = label }
      }, 'neo-btn danger lift')
      clearSite.id = 'clear-site'
      site.append(clearSite)
    }
    content.append(site)

    const tabs = section('Sleeping tabs', 'Auto sleeps idle tabs after 5 minutes, older tabs after 1 minute, and older tabs after 15 seconds when memory is low. Click a sleeping tab to reload it.')
    const choices = document.createElement('div')
    choices.className = 'choice-row'; choices.setAttribute('role', 'group'); choices.setAttribute('aria-label', 'Put tabs to sleep after')
    for (const [value, label] of [[-1, 'Auto'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours'], [0, 'Never']] as [number, string][]) {
      const choice = button(label, async () => {
        try { await command('browser_set_preference', profileId, { key: 'sleepMinutes', value }) }
        catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
      })
      choice.setAttribute('aria-pressed', String(snapshot.sleepMinutes === value))
      choices.append(choice)
    }
    tabs.append(choices)
    content.append(tabs)

    const order = section('Tabs', 'A tab you have not looked at for this long closes by itself and moves to the library, under Tidied. Pinned tabs, split tabs, tabs that play sound and tabs with text you typed stay.')
    const ages = document.createElement('div')
    ages.className = 'choice-row'; ages.setAttribute('role', 'group'); ages.setAttribute('aria-label', 'Tidy old tabs away after')
    for (const [value, label] of [[12, '12 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week'], [0, 'Never']] as [number, string][]) {
      const choice = button(label, async () => {
        try { await command('browser_set_preference', profileId, { key: 'tidyHours', value }) }
        catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
      })
      choice.setAttribute('aria-pressed', String(snapshot.tidyHours === value))
      ages.append(choice)
    }
    order.append(ages)
    for (const [key, label, value] of [['autoGroup', 'Group tabs opened from the same page', snapshot.autoGroup], ['verticalTabs', 'Show tabs down the side', snapshot.verticalTabs]] as [string, string, boolean][]) order.append(settingRow(label, value, async next => {
      try { await command('browser_set_preference', profileId, { key, value: next }) }
      catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
    }))
    content.append(order)

    const video = section('Floating video')
    video.append(settingRow('Float a playing video when I switch tabs', snapshot.floatOnSwitch, async value => {
      try { await command('browser_set_preference', profileId, { key: 'floatOnSwitch', value }) }
      catch (error) { showMessage(`Could not change setting: ${String(error)}`) }
    }))
    content.append(video)

    const trackers = section('Detected requests', 'Requests are kept in memory for this session. Blocking a request applies to future requests; Block & reload restarts the active page to stop its current load.')
    if (!snapshot.trackers.length) trackers.append(textLine('No filter-matched trackers have been seen for this website yet.', 'tools-empty'))
    for (const item of snapshot.trackers.slice(0, 40)) {
      const row = document.createElement('div'); row.className = 'tracker-row'
      const info = document.createElement('div'); info.className = 'tracker-info'
      const target = document.createElement('strong'); target.textContent = item.host
      const state = document.createElement('small'); state.textContent = item.blocked ? 'Blocked' : 'Allowed by site rule'
      info.append(target, state)
      row.append(info)
      row.append(button('Allow once', async () => {
        try { await command('privacy_allow_tracker_once', profileId, { host, trackerHost: item.host }); showMessage(`${item.host} allowed for one request.`); await refreshPrivacy() }
        catch (error) { showMessage(String(error)) }
      }, 'neo-btn lift'))
      row.append(button('Allow on this site', async () => {
        try { await command('privacy_set_site_rule', profileId, { host, kind: 'tracker', trackerHost: item.host, decision: 'allow' }); await refreshPrivacy() }
        catch (error) { showMessage(String(error)) }
      }, 'neo-btn lift'))
      row.append(button('Block & reload', async () => {
        try {
          await command('privacy_set_site_rule', profileId, { host, kind: 'tracker', trackerHost: item.host, decision: 'block' })
          await command('browser_reload', profileId, { tabId: document.querySelector<HTMLElement>('.tab-item.active')?.dataset.tabId })
          await refreshPrivacy()
        } catch (error) { showMessage(`Could not block tracker: ${String(error)}`) }
      }, 'neo-btn danger lift'))
      trackers.append(row)
    }
    content.append(trackers)

    const permissions = section('Saved website permissions', 'Camera, microphone, location, notifications and clipboard access are denied until you choose to allow them.')
    const granted = snapshot.sites.flatMap(item => Object.entries(item.permissions ?? {}).filter(([, decision]) => decision === 'allow').map(([name]) => ({ host: item.host, name })))
    if (!granted.length) permissions.append(textLine('No saved website permissions.', 'tools-empty'))
    for (const entry of granted) {
      const row = document.createElement('div'); row.className = 'permission-row'
      const label = document.createElement('span'); label.textContent = `${entry.name} · ${entry.host}`
      row.append(label, button('Revoke', async () => {
        try { await command('privacy_revoke_permission', profileId, { host: entry.host, permission: entry.name }); await refreshPrivacy() }
        catch (error) { showMessage(`Could not revoke permission: ${String(error)}`) }
      }, 'neo-btn danger lift'))
      permissions.append(row)
    }
    content.append(permissions)

    const exceptions = section('Saved tracker exceptions', 'These choices apply only to the listed website and stay on this device.')
    const savedExceptions = snapshot.sites.flatMap(item => [
      ...item.trackerAllow.map(trackerHost => ({ host: item.host, trackerHost, decision: 'Allowed' })),
      ...item.trackerBlock.map(trackerHost => ({ host: item.host, trackerHost, decision: 'Blocked' })),
    ])
    if (!savedExceptions.length) exceptions.append(textLine('No saved tracker exceptions.', 'tools-empty'))
    for (const item of savedExceptions) {
      const row = document.createElement('div'); row.className = 'permission-row'
      const label = document.createElement('span'); label.textContent = `${item.decision} ${item.trackerHost} on ${item.host}`
      row.append(label, button('Remove', async () => {
        try {
          await command('privacy_set_site_rule', profileId, { host: item.host, kind: 'tracker', trackerHost: item.trackerHost, decision: 'remove' })
          await refreshPrivacy()
        } catch (error) { showMessage(`Could not remove tracker exception: ${String(error)}`) }
      }, 'neo-btn danger lift'))
      exceptions.append(row)
    }
    content.append(exceptions)

    const cookies = section('Cookies for this website', 'Cookie values are not displayed. Removing a cookie takes effect in this Space immediately.')
    if (host) {
      const load = button('Show cookies', async () => {
        try {
          const rows = await command<{ name: string; domain: string; path: string; secure: boolean; httpOnly: boolean }[]>('privacy_cookie_list', profileId)
          cookies.querySelector('.cookie-list')?.remove()
          const list = document.createElement('div'); list.className = 'cookie-list'
          if (!rows.length) list.append(textLine('No cookies for the current page.', 'tools-empty'))
          for (const cookie of rows) {
            const row = document.createElement('div'); row.className = 'permission-row'
            const label = document.createElement('span'); label.textContent = `${cookie.name} · ${cookie.domain}${cookie.secure ? ' · Secure' : ''}${cookie.httpOnly ? ' · HttpOnly' : ''}`
            row.append(label, button('Remove', async () => {
              try { await command('privacy_cookie_remove', profileId, { name: cookie.name }); row.remove(); showMessage('Cookie removed.') }
              catch (error) { showMessage(`Could not remove cookie: ${String(error)}`) }
            }, 'neo-btn danger lift'))
            list.append(row)
          }
          cookies.append(list)
        } catch (error) { showMessage(`Could not read cookies: ${String(error)}`) }
      }, 'neo-btn lift')
      cookies.append(load)
    }
    content.append(cookies)

    const clear = section('Clear browsing data', 'Choose the categories LEVI should remove from this Space.')
    const categoryChoices: [string, string][] = [['cookies', 'Cookies'], ['cache', 'Cached files'], ['siteData', 'Website storage'], ['history', 'History'], ['downloads', 'Download list'], ['aiChats', 'AI chats']]
    for (const [value, label] of categoryChoices) {
      const row = document.createElement('label'); row.className = 'privacy-check'
      const input = document.createElement('input'); input.type = 'checkbox'; input.value = value; input.checked = value === 'cookies' || value === 'cache' || value === 'siteData'
      const text = document.createElement('span'); text.textContent = label; row.append(input, text); clear.append(row)
    }
    clear.append(button('Clear selected data', async () => {
      const categories = [...clear.querySelectorAll<HTMLInputElement>('input:checked')].map(input => input.value)
      if (!categories.length) { showMessage('Select at least one data category.'); return }
      if (!window.confirm(`Clear ${categories.join(', ')} for this Space?`)) return
      try {
        await command('privacy_clear_data', profileId, { categories })
        showMessage('Selected browsing data cleared.'); await refreshPrivacy()
      } catch (error) { showMessage(`Could not clear browsing data: ${String(error)}`) }
    }, 'neo-btn danger lift'))
    content.append(clear)
    privacyContent.replaceChildren(content)
  }

  async function openPrivacy() {
    if (!privacyOpen) {
      closeDownloads(); closeChromePanels(); privacyOpen = true; privacyPanel.hidden = false; setOverlay('privacy-panel', true)
    } else closePrivacy()
    if (privacyOpen) await refreshPrivacy()
  }

  const searchDownloads = root.querySelector<HTMLInputElement>('#download-search')!
  function filterDownloads() {
    const query = searchDownloads.value.trim().toLowerCase()
    for (const row of downloadsList.querySelectorAll<HTMLElement>('.download-row')) {
      row.style.display = row.dataset.search?.includes(query) ? '' : 'none'
    }
  }
  searchDownloads.oninput = filterDownloads
  async function renderDownloads() {
    if (!downloadsOpen) return
    try {
      const [rows, settings] = await Promise.all([
        command<Download[]>('downloads_list', profileId),
        command<Snapshot>('privacy_snapshot', profileId),
      ])
      downloadDirectory.textContent = settings.downloadDirectory
      downloadDirectory.title = settings.downloadDirectory
      const elements = rows.map(item => {
        const li = document.createElement('li'); li.className = 'download-row'; li.dataset.search = (item.filename + ' ' + item.state).toLowerCase()
        const info = document.createElement('div'); info.className = 'download-info'
        const name = document.createElement('strong'); name.textContent = item.filename
        const status = document.createElement('small')
        const progress = item.totalBytes > 0 ? Math.min(100, Math.round(item.receivedBytes / item.totalBytes * 100)) : null
        const amount = `${formatBytes(item.receivedBytes)} of ${item.totalBytes > 0 ? formatBytes(item.totalBytes) : 'unknown size'}`
        status.textContent = item.state === 'progressing' ? `${progress === null ? 'Downloading' : progress + '%'} · ${amount} · ↓ ${formatBytes(item.bytesPerSecond ?? 0)}/s · ↑ N/A`  : ({ completed: `Done · ${formatBytes(item.receivedBytes)}`, paused: `Paused · ${amount}`, interrupted: 'Connection lost. Resume to continue.', cancelled: 'Cancelled', stopped: 'Stopped when LEVI closed. Download it again from the site.' } as Record<string, string>)[item.state] ?? item.state
        info.append(name, status)
        if (item.state === 'progressing' || item.state === 'paused') {
          const bar = document.createElement('progress')
          bar.max = 100
          if (progress !== null) bar.value = progress
          bar.setAttribute('aria-label', item.filename)
          bar.style.cssText = 'width:100%;height:8px;accent-color:var(--space)'
          info.append(bar)
        }
        li.append(info)
        if (item.state === 'completed') li.append(button('Show in folder', async () => {
          try { await command('downloads_show', profileId, { id: item.id }) }
          catch (error) { showMessage(`Could not show the file: ${String(error)}`) }
        }), button('Open', async () => {
          try { const error = await command<string>('downloads_open', profileId, { id: item.id }); if (error) showMessage(error) }
          catch (error) { showMessage(`Could not open download: ${String(error)}`) }
        }, 'neo-btn lift'))
        else if (item.state === 'progressing' || item.state === 'interrupted' || item.state === 'paused') {
          li.append(button(item.state === 'progressing' ? 'Pause' : 'Resume', async () => {
            try { await command(item.state === 'progressing' ? 'downloads_pause' : 'downloads_resume', profileId, { id: item.id }); await renderDownloads() }
            catch (error) { showMessage(String(error)) }
          }, 'neo-btn lift'))
          li.append(button('Cancel', async () => {
            try { await command('downloads_cancel', profileId, { id: item.id }); await renderDownloads() }
            catch (error) { showMessage(String(error)) }
          }, 'neo-btn danger lift'))
        }
        return li
      })
      if (!elements.length) { const empty = document.createElement('li'); empty.className = 'overlay-empty'; empty.textContent = 'No downloads in this Space.'; elements.push(empty) }
      downloadsList.replaceChildren(...elements); filterDownloads()
    } catch (error) { showMessage(`Could not load downloads: ${String(error)}`) }
  }

  async function openDownloads() {
    if (!downloadsOpen) {
      closePrivacy(); closeChromePanels(); downloadsOpen = true; downloadsPanel.hidden = false; setOverlay('downloads-panel', true)
    } else closeDownloads()
    if (downloadsOpen) await renderDownloads()
  }

  privacyButton.addEventListener('click', () => void openPrivacy())
  root.querySelector('#passwords-button')!.addEventListener('click', () => { closeAll(); closeChromePanels(); void command('passwords', profileId, { action: 'open' }).catch(error => showMessage(`Could not open passwords: ${String(error)}`)) })
  downloadsButton.addEventListener('click', () => void openDownloads())
  privateButton.addEventListener('click', async () => {
    try { await command('browser_open_private', profileId); showMessage('A temporary private window opened.') }
    catch (error) { showMessage(`Could not open private browsing: ${String(error)}`) }
  })
  root.querySelector('[data-close-privacy]')!.addEventListener('click', closePrivacy)
  root.querySelector('[data-close-downloads]')!.addEventListener('click', closeDownloads)
  root.querySelector<HTMLButtonElement>('#choose-download-directory')!.addEventListener('click', async () => {
    try {
      const path = await command<string>('downloads_choose_directory', profileId)
      downloadDirectory.textContent = path; downloadDirectory.title = path; showMessage('Download folder saved.')
    } catch (error) { showMessage(`Could not choose a download folder: ${String(error)}`) }
  })
  void listen('browser:privacy-changed', () => { if (privacyOpen) void refreshPrivacy() })
  // The toolbar button counts running downloads and flashes when one finishes.
  const badge = root.querySelector<HTMLElement>('#download-badge')!
  const running = new Set<string>()
  const announced = new Map<string, string>()
  void listen<Download>('browser:download-changed', event => {
    const item = event.payload
    if (item.state === 'progressing' || item.state === 'paused') running.add(item.id); else running.delete(item.id)
    badge.hidden = running.size === 0
    badge.textContent = String(running.size)
    downloadsButton.classList.toggle('is-downloading', running.size > 0)
    const before = announced.get(item.id)
    if (before !== item.state) {
      announced.set(item.id, item.state)
      if (!before) showMessage(`Downloading ${item.filename}…`)
      if (item.state === 'completed') {
        showMessage(`Downloaded ${item.filename}. Open it from the downloads button.`)
        downloadsButton.classList.remove('download-done'); void downloadsButton.offsetWidth; downloadsButton.classList.add('download-done')
      } else if (item.state === 'interrupted') showMessage(`${item.filename} stopped: the connection was lost.`)
    }
    if (downloadsOpen) void renderDownloads()
  })

  return { closeAll, refreshPrivacy, refreshDownloads: renderDownloads }
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let amount = value, index = 0
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index++ }
  return `${amount.toFixed(index ? 1 : 0)} ${units[index]}`
}
