/* Memory and storage figures: the words for them, and the line in the tab bar that shows them. */
import { icon } from './icons'
import { invoke, listen } from './runtime'

export type Usage = { on: false } | { on: true; private: boolean; tab: number; space: number; all: number; stored: number | null }

export function sizeText(bytes: number) {
  if (bytes < 1024) return bytes > 0 ? '1 KB' : '0 KB'
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024, at = 0
  while (value >= 999.5 && at < units.length - 1) { value /= 1024; at++ }
  return `${at >= 2 && value < 99.5 ? value.toFixed(1) : Math.round(value)} ${units[at]}`
}

type Host = { strip: HTMLElement; tabs: HTMLElement; profileId: string }
export function installUsage({ strip, tabs, profileId }: Host) {
  const meter = document.createElement('div')
  meter.className = 'usage-meter'; meter.hidden = true
  meter.innerHTML = `${icon('meter')}<span>Tab <b></b></span><span>Space <b></b></span><span>Stored <b></b></span>`
  const [tabText, spaceText, storedText] = meter.querySelectorAll('b')
  strip.querySelector('.drag-space')!.after(meter)
  let on = false, over: string | null = null, wait = 0
  const send = (action: string, values: Record<string, unknown> = {}) => void invoke('browser_usage', { profileId, action, ...values }).catch(() => undefined)

  function paint(usage: Usage) {
    on = usage.on; meter.hidden = !on
    document.documentElement.classList.toggle('shows-usage', on)
    if (!usage.on) { leave(); return }
    tabText.textContent = sizeText(usage.tab); spaceText.textContent = sizeText(usage.space)
    storedText.textContent = usage.stored === null ? '…' : sizeText(usage.stored); storedText.parentElement!.hidden = usage.private
    meter.setAttribute('aria-label', `Memory: this tab ${sizeText(usage.tab)}, this Space ${sizeText(usage.space)}${usage.stored === null ? '' : `, stored on disk ${sizeText(usage.stored)}`}`)
  }
  function leave() {
    window.clearTimeout(wait)
    if (over === null) return
    over = null; send('leave')
  }
  function enter(key: string, anchor: HTMLElement) {
    if (!on || key === over) return
    // Resting on a tab opens the card; from then on it follows the mouse at once.
    const delay = over === null ? 260 : 60
    window.clearTimeout(wait); over = key
    wait = window.setTimeout(() => {
      if (over !== key || !anchor.isConnected) { const again = key === 'space' ? meter : tabs.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(key)}"]`); if (over !== key || !again) return; anchor = again }
      const box = anchor.getBoundingClientRect(), column = tabs.closest('.tab-column')
      send('hover', { kind: key === 'space' ? 'space' : 'tab', tabId: key, x: column ? column.getBoundingClientRect().right + 6 : box.left, y: column && key !== 'space' ? box.top : box.bottom + 8 })
    }, delay)
  }
  tabs.addEventListener('pointerover', event => {
    const item = (event.target as Element).closest<HTMLElement>('.tab-item')
    if (item?.dataset.tabId) enter(item.dataset.tabId, item); else leave()
  })
  tabs.addEventListener('pointerleave', leave)
  meter.addEventListener('pointerenter', () => enter('space', meter)); meter.addEventListener('pointerleave', leave)
  document.addEventListener('pointerdown', leave, true)
  tabs.addEventListener('wheel', leave, { passive: true })
  window.addEventListener('blur', leave)
  document.documentElement.addEventListener('pointerleave', leave)
  void listen<Usage>('browser:usage', event => paint(event.payload))
  void invoke<Usage>('browser_usage', { profileId, action: 'state' }).then(paint).catch(() => undefined)
  return {
    on: () => on,
    /** The tab under the mouse may just have closed. */
    tabsPainted: () => { if (over !== null && over !== 'space' && !tabs.querySelector(`[data-tab-id="${CSS.escape(over)}"]`)) leave() },
  }
}
