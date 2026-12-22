import { icon } from './icons'
import { invoke } from './runtime'
import type { BrowserProfile } from './profile-management'
import { plainError } from './address-dialog'
import { sizeText } from './usage'

type Row = { title: string, url: string }
type Data = {
  tabs: Row[], bookmarks: Row[], sites: string[], saved: { at: number, count: number }[],
  focus?: { hosts: string[], until: number }, limit: number
}
type Pulse = {
  tabs: { title: string, bytes: number, sleeping: boolean }[], memory: number, cpu: number,
  blocked: number, trackers: number, permissions: string[]
}

export function spaceTools(profile: BrowserProfile & { locked?: boolean }, profiles: (BrowserProfile & { locked?: boolean })[], done: () => void, importing: boolean) {
  const dialog = document.createElement('dialog')
  dialog.className = 'space-tools'
  dialog.setAttribute('aria-label', profile.name + ' tools')
  document.body.append(dialog)
  const call = <T>(action: string, args = {}) => invoke<T>('space_tools', { profileId: profile.id, action, ...args })
  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = '') {
    const el = document.createElement(tag)
    el.textContent = text
    parent.append(el)
    return el
  }
  const top = add(dialog, 'header')
  add(top, 'strong', 'Space tools · ' + profile.name)
  const message = add(dialog, 'output')
  let busy = false
  function button(parent: HTMLElement, text: string, run: () => unknown) {
    const el = add(parent, 'button', text)
    el.className = 'neo-btn lift'
    el.onclick = async () => {
      if (busy) return
      busy = true
      message.textContent = ''
      try { await run() } catch (error) { message.textContent = plainError(error) }
      finally { busy = false }
    }
    return el
  }
  button(top, 'Close', () => dialog.close())
  const layout = add(dialog, 'div')
  layout.className = 'space-workbench'
  const nav = add(layout, 'nav')
  nav.setAttribute('aria-label', 'Space tools')
  const panels = add(layout, 'div')
  const entries = new Map<HTMLDetailsElement, HTMLButtonElement>()
  function select(box: HTMLDetailsElement) {
    for (const [panel, control] of entries) {
      panel.hidden = panel !== box
      panel.open = panel === box
      control.setAttribute('aria-pressed', String(panel === box))
    }
    panels.scrollTop = 0
    message.textContent = ''
  }
  function section(title: string, hint: string, symbol: Parameters<typeof icon>[0], label = title) {
    const box = add(panels, 'details')
    box.id = 'space-section-' + entries.size
    box.hidden = true
    const control = add(nav, 'button')
    control.innerHTML = icon(symbol)
    control.append(label)
    control.setAttribute('aria-controls', box.id)
    control.setAttribute('aria-pressed', 'false')
    control.onclick = () => select(box)
    entries.set(box, control)
    add(box, 'summary', title).hidden = true
    add(box, 'h2', title)
    add(box, 'p', hint)
    return box
  }
  dialog.onclose = () => { dialog.remove(); done() }
  dialog.showModal()
  const lock = section('Space Lock', 'Require Windows Hello when reopening this Space. This is an access prompt, not disk encryption. Close open windows to lock.', 'key')
  const lockButton = button(lock, profile.locked ? 'Disable Space Lock' : 'Enable Space Lock', async () => {
    profile.locked = await call<boolean>('lock')
    lockButton.textContent = profile.locked ? 'Disable Space Lock' : 'Enable Space Lock'
    message.textContent = profile.locked ? 'Windows Hello enabled' : 'Space Lock disabled'
  })
  const imports = section('Import from another Space', 'Choose a source. Existing bookmarks and logins stay unchanged. Locked Spaces require Windows Hello. Passwords also require fresh verification.', 'download', 'Import data')
  select(importing ? imports : lock)
  const sources = profiles.filter(p => p.id !== profile.id)
  if (!sources.length) add(imports, 'p', 'Create a second Space to use this option.')
  for (const source of sources) {
    const group = add(imports, 'div')
    add(group, 'h4', source.name + (source.locked ? ' · Locked' : ''))
    for (const kind of ['bookmarks', 'passwords']) {
      button(group, 'Import ' + kind, async () => {
        const count = await call<number>('import-space', { source: source.id, kind })
        message.textContent = 'Added ' + count + ' ' + kind + ' from ' + source.name + '. Duplicates skipped.'
      })
    }
  }
  async function load() {
    const data = await call<Data>('list')
    if (!dialog.open) return
    const pulse = section('LEVI Pulse & Privacy', 'Space memory estimates and browser-wide CPU. Privacy counts cover the recent request log.', 'meter', 'Pulse & Privacy')
    if (!importing && lock.open && document.activeElement === top.querySelector('button')) select(pulse)
    const stats = add(pulse, 'dl')
    stats.className = 'pulse-grid'
    function metric(label: string) {
      const card = add(stats, 'div')
      add(card, 'dt', label)
      return add(card, 'dd', '…')
    }
    const memory = metric('Space memory'), cpu = metric('Browser CPU')
    const power = metric('Battery'), privacy = metric('Blocked requests')
    const advice = add(pulse, 'strong')
    add(pulse, 'h4', 'Tabs and permissions')
    const rows = add(pulse, 'div')
    let timer = 0
    async function refresh() {
      if (!dialog.open || !pulse.open) return
      try {
        if (!document.hidden) {
          const p = await call<Pulse>('pulse')
          const battery = await (navigator as Navigator & { getBattery?: () => Promise<{level:number, charging:boolean}> }).getBattery?.()
          memory.textContent = sizeText(p.memory)
          cpu.textContent = p.cpu.toFixed(1) + '%'
          power.textContent = battery ? Math.round(battery.level * 100) + '%' + (battery.charging ? ' · charging' : '') : 'Unavailable'
          privacy.textContent = p.blocked + ' · ' + p.trackers + ' trackers'
          advice.textContent = p.tabs.length > 8 ? 'Floe suggests setting a tab limit or saving a snapshot.' : 'Floe suggests grouping related tabs with Tab Islands.'
          rows.replaceChildren()
          for (const t of p.tabs.sort((a,b) => b.bytes - a.bytes)) add(rows, 'p', (t.sleeping ? 'Sleeping' : sizeText(t.bytes)) + ' · ' + t.title)
          for (const permission of p.permissions) add(rows, 'p', permission)
        }
        if (dialog.open && pulse.open) timer = window.setTimeout(refresh, 3000)
      } catch (error) { message.textContent = plainError(error) }
    }
    pulse.ontoggle = () => { clearTimeout(timer); if (pulse.open) void refresh() }
    const limit = section('Active tab limit', 'With automatic sleeping, older tabs above this target can sleep after 15 seconds. Active work stays awake.', 'tabs')
    for (const n of [0, 4, 8, 16]) {
      const option = button(limit, n ? String(n) : 'Default', async () => {
        await call('limit', { limit: n })
        limit.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === option)))
      })
      option.setAttribute('aria-pressed', String(n === data.limit))
    }
    const focus = section('Focus Mode', 'Block new visits to these sites in this window for 25 minutes. Separate domains with commas.', 'leaf')
    const input = add(focus, 'input')
    input.placeholder = 'example.com, example.org'
    input.setAttribute('aria-label', 'Sites to block')
    if (data.focus && data.focus.until > Date.now()) input.value = data.focus.hosts.join(', ')
    button(focus, 'Start 25 minutes', async () => {
      if (!input.value.trim()) throw Error('Enter a domain first.')
      await call('focus', { hosts: input.value })
      message.textContent = 'Focus Mode started'
    })
    button(focus, 'Stop', async () => { await call('focus', { hosts: '' }); input.value = ''; message.textContent = 'Focus Mode off' })
    const snapshots = section('Space Snapshots', 'Keep ten local backups of up to 500 web tabs, groups and bookmarks. Restore adds tabs and merges bookmarks. Sign-ins and page contents are excluded.', 'camera')
    button(snapshots, 'Save snapshot', async () => { await call('snapshot'); await showSaved(); message.textContent = 'Snapshot saved' })
    add(snapshots, 'p', 'Export writes unencrypted URLs and bookmarks to a new file. Import creates a snapshot of links without groups. Only restore trusted files.')
    button(snapshots, 'Export links', async () => { if (await call<boolean>('export')) message.textContent = 'Backup saved' })
    button(snapshots, 'Import links', async () => { if (await call<boolean>('import')) { await showSaved(); message.textContent = 'Imported as a snapshot' } })
    const saved = add(snapshots, 'div')
    async function showSaved() {
      saved.replaceChildren()
      for (const s of (await call<Data>('list')).saved) button(saved, 'Restore · ' + new Date(s.at).toLocaleString() + ' · ' + s.count + ' tabs', async () => { await call('restore', { at: s.at }); message.textContent = 'Restored into this Space' })
    }
    snapshots.ontoggle = () => { if (snapshots.open) void showSaved().catch(e => { message.textContent = plainError(e) }) }
    const islands = section('Tab Islands', 'Group loose tabs from the same site.', 'split')
    button(islands, 'Group by site', async () => { await call('islands'); message.textContent = 'Checked open tabs' })
    const connect = section('LEVI Connect', 'Scan with your phone camera to open a link. Anyone who sees the code can read the URL. Avoid private links.', 'send')
    const qr = add(connect, 'canvas')
    qr.hidden = true
    for (const t of data.tabs) button(connect, t.url, async () => {
      qr.hidden = true
      await (await import('qrcode')).toCanvas(qr, t.url, { width: 300 })
      qr.hidden = false
      qr.scrollIntoView({ block: 'nearest' })
    })
    const copy = section('Space Transfer', 'Copy to a closed Space. Tabs arrive as a snapshot. Site rules include permission grants. Existing destination rules win. Originals stay here.', 'forward')
    const selected = { tabs: new Set<string>(), bookmarks: new Set<string>(), sites: new Set<string>() }
    for (const key of ['tabs','bookmarks','sites'] as const) {
      add(copy, 'h4', key)
      for (const url of new Set(data[key].map(row => typeof row === 'string' ? row : row.url))) {
        const label = add(copy, 'label'), check = add(label, 'input')
        check.type = 'checkbox'
        check.onchange = () => { if (check.checked) selected[key].add(url); else selected[key].delete(url) }
        label.append(url)
      }
    }
    const targets = profiles.filter(p => !p.open && p.id !== profile.id)
    if (!targets.length) add(copy, 'p', 'Close a different Space to receive your selection.')
    for (const target of targets) button(copy, 'Copy to ' + target.name, async () => {
      if (!Object.values(selected).some(s => s.size)) throw Error('Select items first.')
      await call('copy', { target: target.id, tabs: [...selected.tabs], bookmarks: [...selected.bookmarks], sites: [...selected.sites] })
      message.textContent = 'Copied to ' + target.name
    })
  }
  void load().catch(error => { message.textContent = plainError(error) })
}

