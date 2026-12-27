import { invoke, listen } from './runtime'

type ExtensionEntry = {
  id: string
  name: string
  version: string
  manifestVersion: 2 | 3
  enabled: boolean
  lastError: string | null
  permissions: string[]
  optionalPermissions: string[]
  hostPermissions: string[]
  optionalHostPermissions: string[]
  contentScriptMatches: string[]
}
type ExtensionReview = {
  compatibility: string[]
  token: string
  name: string
  version: string
  manifestVersion: 2 | 3
  permissions: string[]
  optionalPermissions: string[]
  hostPermissions: string[]
  optionalHostPermissions: string[]
  contentScriptMatches: string[]
}
type Host = {
  root: HTMLElement
  profileId: string
  privateMode: boolean
  setOverlay: (name: string, open: boolean) => void
  closePanels: () => void
  showMessage: (message: string) => void
}

const node = <T extends HTMLElement>(parent: ParentNode, selector: string) => parent.querySelector<T>(selector)!
const cleanError = (error: unknown) => String(error instanceof Error ? error.message : error).slice(0, 500)

export function installExtensionsUI({ root, profileId, privateMode, setOverlay, closePanels, showMessage }: Host) {
  if (privateMode) return { open: () => undefined, close: () => undefined }

  root.insertAdjacentHTML('beforeend', `
    <section class="overlay-panel tools-panel extensions-panel" id="extensions-panel" aria-label="Extensions" hidden>
      <header class="tools-head">
        <div><span class="eyebrow">This Space only</span><h2>Extensions</h2></div>
        <span class="tools-host">Compatible unpacked add-ons</span>
        <button type="button" class="icon-button lift" id="extensions-close" aria-label="Close extensions">×</button>
      </header>
      <div class="tools-scroll extensions-scroll">
        <aside class="extension-callout">
          <strong>Extension Compatibility Centre</strong>
          <p>Import a local copy from Chrome or select an unpacked folder. Copies need manual updates. Chrome Web Store installs and .crx files are not supported, and some Chrome APIs or toolbar popups may not work. Extensions can read or change sites allowed by their permissions.</p>
          <p>Extensions that filter network requests may conflict with LEVI’s own privacy and blocking controls. Keep LEVI’s protections enabled and check that pages still work after installing an extension.</p>
          <p>Install only extensions from a source you trust. Extensions are kept separate for each Space and never run in private windows.</p>
        </aside>
        <label>Find an installed Chrome extension
          <input id="chrome-source" type="text" autocomplete="off" placeholder="Chrome Web Store link or ID (optional)" style="width:100%;padding:10px;border:2px solid var(--edge);border-radius:12px;background:var(--solid);color:var(--ink)">
        </label>
        <div class="extension-heading">
          <div><h3>Installed in this Space</h3><p>In chrome://extensions, find the ID under Details. Choose that ID folder to review its latest installed version, or select an unpacked folder containing manifest.json.</p></div>
          <button type="button" class="neo-btn lift" id="extensions-chrome">Import from Chrome</button>
          <button type="button" class="neo-btn primary lift" id="extensions-add">Add folder</button>
        </div>
        <div class="extension-message" id="extensions-message" role="status" aria-live="polite" hidden></div>
        <div class="extension-list" id="extensions-list" aria-live="polite"></div>
        <section class="extension-review" id="extension-review" aria-labelledby="extension-review-title" hidden>
          <div class="extension-review-head"><div><span class="eyebrow">Review before installing</span><h3 id="extension-review-title"></h3></div><span class="extension-version" id="extension-review-version"></span></div>
          <div class="extension-permissions" id="extension-review-permissions"></div>
          <p class="extension-review-warning">This extension’s code will be copied into this Space and run with the access listed above. LEVI cannot guarantee that an extension is safe.</p>
          <label class="extension-trust"><input type="checkbox" id="extension-trust-check"><span>I trust this extension and its source.</span></label>
          <div class="extension-review-actions"><button type="button" class="neo-btn" id="extension-review-cancel">Cancel</button><button type="button" class="neo-btn primary" id="extension-review-install" disabled>Install in this Space</button></div>
        </section>
      </div>
    </section>`)

  const panel = node<HTMLElement>(root, '#extensions-panel')
  const list = node<HTMLElement>(panel, '#extensions-list')
  const message = node<HTMLElement>(panel, '#extensions-message')
  const review = node<HTMLElement>(panel, '#extension-review')
  const addButton = node<HTMLButtonElement>(panel, '#extensions-add')
  const trustCheck = node<HTMLInputElement>(panel, '#extension-trust-check')
  const installButton = node<HTMLButtonElement>(panel, '#extension-review-install')
  let preview: ExtensionReview | null = null
  let entries: ExtensionEntry[] = []
  let pendingRemove: string | null = null
  let busy = false

  function setMessage(text = '', isError = false) {
    message.textContent = text
    message.hidden = !text
    message.classList.toggle('is-error', isError)
  }

  function line(label: string, values: string[]) {
    const row = document.createElement('p')
    row.className = 'extension-permission-line'
    const title = document.createElement('strong'), content = document.createElement('span')
    title.textContent = label
    content.textContent = values.length ? values.join(', ') : 'None listed'
    row.append(title, content)
    return row
  }

  function drawReview(value: ExtensionReview | null) {
    preview = value
    review.hidden = !value
    trustCheck.checked = false
    installButton.disabled = true
    if (!value) return
    node<HTMLElement>(panel, '#extension-review-title').textContent = value.name
    node<HTMLElement>(panel, '#extension-review-version').textContent = `v${value.version} · Manifest ${value.manifestVersion}`
    const permissions = node<HTMLElement>(panel, '#extension-review-permissions')
    permissions.replaceChildren(
      line('Compatibility check', value.compatibility),
      line('Required browser permissions', value.permissions),
      line('Optional browser permissions', value.optionalPermissions),
      line('Required website access', value.hostPermissions),
      line('Sites with content scripts', value.contentScriptMatches),
      line('Optional website access', value.optionalHostPermissions),
    )
  }

  function renderEntries() {
    list.replaceChildren()
    if (!entries.length) {
      const empty = document.createElement('p')
      empty.className = 'tools-empty extension-empty'
      empty.textContent = 'No extensions are installed in this Space.'
      list.append(empty)
      return
    }
    for (const entry of entries) {
      const card = document.createElement('article'), heading = document.createElement('div'), identity = document.createElement('div')
      card.className = 'extension-card'
      heading.className = 'extension-card-head'; identity.className = 'extension-identity'
      const name = document.createElement('strong'), version = document.createElement('small')
      name.textContent = entry.name
      version.textContent = `v${entry.version} · Manifest ${entry.manifestVersion} · ${entry.enabled ? 'On' : 'Off'}`
      identity.append(name, version); heading.append(identity)
      const controls = document.createElement('div'); controls.className = 'extension-controls'
      const toggle = document.createElement('button')
      toggle.type = 'button'; toggle.className = 'neo-btn'; toggle.textContent = entry.enabled ? 'Turn off' : 'Turn on'
      toggle.disabled = busy
      toggle.addEventListener('click', () => void toggleEntry(entry))
      controls.append(toggle)
      if (pendingRemove === entry.id) {
        const confirm = document.createElement('button'), keep = document.createElement('button')
        confirm.type = 'button'; confirm.className = 'neo-btn danger'; confirm.textContent = 'Remove extension'; confirm.disabled = busy
        keep.type = 'button'; keep.className = 'neo-btn'; keep.textContent = 'Keep it'; keep.disabled = busy
        confirm.addEventListener('click', () => void removeEntry(entry))
        keep.addEventListener('click', () => { pendingRemove = null; renderEntries() })
        controls.append(confirm, keep)
      } else {
        const remove = document.createElement('button')
        remove.type = 'button'; remove.className = 'neo-btn danger'; remove.textContent = 'Remove'; remove.disabled = busy
        remove.addEventListener('click', () => { pendingRemove = entry.id; renderEntries() })
        controls.append(remove)
      }
      heading.append(controls); card.append(heading)
      const permissions = [...entry.permissions, ...entry.hostPermissions, ...entry.contentScriptMatches]
      if (permissions.length) card.append(line('Access', permissions))
      if (entry.lastError) {
        const error = document.createElement('p')
        error.className = 'extension-item-error'; error.textContent = `Could not load: ${entry.lastError}`; card.append(error)
      }
      const note = document.createElement('p')
      note.className = 'extension-item-note'
      note.textContent = 'Removing deletes the installed extension files. Extension data in the browser profile may remain.'
      card.append(note); list.append(card)
    }
  }

  async function refresh() {
    try {
      entries = await invoke<ExtensionEntry[]>('browser_extensions_list', { profileId })
      renderEntries(); setMessage('')
    } catch (error) { setMessage(`Could not read extensions: ${cleanError(error)}`, true) }
  }

  async function cancelReview() {
    const token = preview?.token
    drawReview(null)
    if (token) await invoke('browser_extensions_cancel', { profileId, token }).catch(() => undefined)
  }

  async function chooseFolder(fromChrome = false) {
    if (busy) return
    busy = true; addButton.disabled = true; setMessage('Choose an unpacked extension folder…')
    try {
      await cancelReview()
      const text = fromChrome ? node<HTMLInputElement>(panel, '#chrome-source').value.trim() : ''
      const chromeId = text.match(/(?:^|^https:\/\/chrome(?:webstore\.google\.com|\.google\.com)\/[^?#]*\/)([a-p]{32})(?:[/?#]|$)/)?.[1]
      if (text && !chromeId) throw new Error('Paste a Chrome Web Store listing link or its 32-letter extension ID.')
      const result = await invoke<ExtensionReview | null>('browser_extensions_choose', { profileId, fromChrome, chromeId })
      if (result) { drawReview(result); setMessage('Review the access above, then confirm to install.') }
      else setMessage('')
    } catch (error) { setMessage(cleanError(error), true); showMessage(cleanError(error)) }
    finally { busy = false; addButton.disabled = false }
  }

  async function installReviewed() {
    if (!preview || !trustCheck.checked || busy) return
    const token = preview.token
    busy = true; installButton.disabled = true; addButton.disabled = true
    setMessage(`Installing ${preview.name}…`)
    // Clear the review before sending: the main process atomically moves the staged files.
    drawReview(null)
    try {
      entries = await invoke<ExtensionEntry[]>('browser_extensions_install', { profileId, token })
      pendingRemove = null; renderEntries(); setMessage('Extension installed in this Space.')
      showMessage('Extension installed in this Space. Reload a page to apply it to that tab; it will not run in private windows.')
    } catch (error) {
      setMessage(cleanError(error), true); showMessage(cleanError(error))
      await invoke('browser_extensions_cancel', { profileId, token }).catch(() => undefined)
      await refresh()
    } finally { busy = false; addButton.disabled = false; installButton.disabled = !trustCheck.checked }
  }

  async function toggleEntry(entry: ExtensionEntry) {
    if (busy) return
    busy = true; renderEntries(); setMessage(`${entry.enabled ? 'Turning off' : 'Turning on'} ${entry.name}…`)
    try {
      entries = await invoke<ExtensionEntry[]>('browser_extensions_toggle', { profileId, id: entry.id, enabled: !entry.enabled })
      renderEntries(); setMessage(`${entry.name} is ${entry.enabled ? 'off' : 'on'} in this Space.`)
    } catch (error) { setMessage(cleanError(error), true); showMessage(cleanError(error)); await refresh() }
    finally { busy = false; renderEntries() }
  }

  async function removeEntry(entry: ExtensionEntry) {
    if (busy) return
    busy = true; renderEntries(); setMessage(`Removing ${entry.name}…`)
    try {
      entries = await invoke<ExtensionEntry[]>('browser_extensions_remove', { profileId, id: entry.id })
      pendingRemove = null; renderEntries(); setMessage(`${entry.name} was removed from this Space.`)
    } catch (error) { setMessage(cleanError(error), true); showMessage(cleanError(error)); await refresh() }
    finally { busy = false; renderEntries() }
  }

  function set(open: boolean) {
    if (panel.hidden === !open) return
    if (open) { closePanels(); panel.hidden = false; setOverlay('extensions', true); void refresh() }
    else { panel.hidden = true; setOverlay('extensions', false); void cancelReview() }
  }

  node<HTMLButtonElement>(panel, '#extensions-chrome').addEventListener('click', () => void chooseFolder(true))
  addButton.addEventListener('click', () => void chooseFolder())
  node<HTMLButtonElement>(panel, '#extensions-close').addEventListener('click', () => set(false))
  node<HTMLButtonElement>(panel, '#extension-review-cancel').addEventListener('click', () => void cancelReview())
  trustCheck.addEventListener('change', () => { installButton.disabled = !trustCheck.checked || !preview || busy })
  installButton.addEventListener('click', () => void installReviewed())
  document.addEventListener('keydown', event => { if (!panel.hidden && event.key === 'Escape') set(false) })
  void listen<{ profileId: string }>('browser:extensions-changed', event => { if (event.payload.profileId === profileId && !panel.hidden) void refresh() })

  return { open: () => set(true), close: () => set(false) }
}
