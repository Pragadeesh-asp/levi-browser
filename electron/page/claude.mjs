// What LEVI looks at on claude.ai. These functions run inside the page and return plain text; they
// may not use anything from outside themselves. The Android version gets a copy of this file.

/** One short notice that reads like a limit. Conversations, the box to write in and code are skipped. */
export function noticeText() {
  const skip = '[data-testid*="message"],[data-testid*="conversation-turn"],[class*="font-claude"],[class*="font-user"],[contenteditable],textarea,input,pre,code,script,style,nav'
  const state = /(reached|\bhit\b|out of|resets?\b|exceeded)/i
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(), i = 0; node && i < 20000; node = walker.nextNode(), i++) {
    const own = node.nodeValue.trim()
    if (own.length < 8 || own.length > 200 || !/\blimits?\b/i.test(own)) continue
    const at = node.parentElement
    if (!at || at.closest(skip) || !at.getClientRects().length) continue
    const around = (at.parentElement?.innerText || own).replace(/\s+/g, ' ').trim(), text = around.length <= 200 ? around : own
    if (state.test(text)) return text
  }
  return ''
}

/** The lines of Claude's usage page, or of the window it opens in. */
export function usageLines() {
  const at = document.querySelector('[role="dialog"]') ?? document.querySelector('main') ?? document.body
  return at.innerText.split('\n').filter(line => line.trim()).slice(0, 400).map(line => line.slice(0, 120))
}

/** Claude's box to write in. */
export function promptBox() {
  const seen = item => item.getClientRects().length && !item.closest('[aria-hidden="true"]')
  return [...document.querySelectorAll('[contenteditable="true"]')].find(seen) ?? [...document.querySelectorAll('textarea')].find(item => seen(item) && !item.readOnly) ?? null
}
