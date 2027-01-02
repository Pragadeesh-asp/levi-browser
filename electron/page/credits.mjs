// Only accept explicit credit units and direction. "10 credits" could be an
// offer or a price. Don't guess a balance from tokens, percentages or money.
const amount = String.raw`((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?)`
const fraction = amount + '(?: *(?:/|of) *' + amount + ')?'
const direction = '(used|spent|consumed|left|remaining|available|balance)'
const patterns = [
  new RegExp('^' + fraction + ' (?:ai |premium )?credits? ' + direction + '$'),
  new RegExp('^(?:ai |premium )?credits? ' + direction + ' *:? *' + fraction + '$'),
  new RegExp('^' + direction + ' (?:ai |premium )?credits? *:? *' + fraction + '$'),
  new RegExp('^credits? *:? *' + fraction + ' ' + direction + '$'),
]
export function parseCredit(label) {
  if (typeof label !== 'string' || label.length > 120) return null
  const text = label.toLowerCase().replace(/\s+/g, ' ').trim()
  for (const [index, pattern] of patterns.entries()) {
    const match = text.match(pattern)
    if (!match) continue
    const [raw, cap, word] = index === 1 || index === 2 ? [match[2], match[3], match[1]] : match.slice(1)
    const value = Number(raw.replaceAll(',', ''))
    const total = cap ? Number(cap.replaceAll(',', '')) : null
    if (value > 1e9 || total !== null && (value > total || total <= 0 || total > 1e9)) return null
    return { kind: /^(used|spent|consumed)$/.test(word) ? 'used' : 'remaining', value, total }
  }
  return null
}

const scope = 'nav,aside,header,[role="menu"],[role="dialog"],[data-testid*="credit" i],[aria-label*="credit" i]'
const exclude = 'article,textarea,input,[contenteditable],[role="textbox"],[role="log"],[aria-hidden="true"],[data-message-id],[data-message-author-role],[data-testid*="message" i],.prose,model-response,pre,code'
export function watchCredits(ipc) {
  let timer
  function schedule() {
    if (!timer && !document.hidden) timer = setTimeout(scan, 1500)
  }
  function scan() {
    timer = undefined
    if (document.hidden || !document.body || !ipc.sendSync('levi:count-enabled')) return
    // Ignore ordinary chat content. Bound the work even on large pages.
    const containers = Array.from(document.querySelectorAll(scope)).slice(0, 24)
    if (/\/(usage|billing|credits|settings)(\/|$)/i.test(location.pathname)) {
      const main = document.querySelector('main')
      if (main) containers.push(main)
    }
    const matches = new Map()
    let budget = 750
    for (const container of containers) {
      const walk = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT)
      for (let el = container; el && budget-- > 0; el = walk.nextNode()) {
        if (el.childElementCount > 5 || el.closest(exclude)) continue
        const label = el.getAttribute('aria-label') || el.textContent
        if (label.length > 120 || !/credit/i.test(label) || el.querySelector(exclude)) continue
        const reading = parseCredit(label)
        if (!reading || !el.checkVisibility({opacityProperty:true, visibilityProperty:true}) || !el.getClientRects().length) continue
        matches.set(JSON.stringify(reading), reading)
      }
    }
    // Two distinct counters could refer to different plans. Never mix them.
    if (matches.size === 1) ipc.send('levi:credit', matches.values().next().value)
  }
  function start() {
    schedule()
    document.addEventListener('visibilitychange', schedule)
    document.addEventListener('click', schedule, true)
    const observer = new MutationObserver(schedule)
    observer.observe(document.documentElement, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['aria-label','hidden','open']})
    window.addEventListener('pagehide', () => {
      observer.disconnect()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
      document.removeEventListener('click', schedule, true)
    }, {once:true})
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true})
  else start()
}
