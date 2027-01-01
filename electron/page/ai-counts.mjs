// The isolated preload never forwards page text, URLs or chat IDs.
const sites = new Map([
  ['claude.ai', ['Claude', '[data-is-streaming],.font-claude-response,[data-testid="assistant-message"]']],
  ['chatgpt.com', ['ChatGPT', '[data-message-author-role="assistant"]']],
  ['gemini.google.com', ['Gemini', 'model-response,.model-response-text']],
  ['copilot.microsoft.com', ['Copilot', '[data-content="ai-message"],[data-testid="ai-message"],[data-testid="copilot-message"],[data-author="copilot"]']],
  ['www.perplexity.ai', ['Perplexity', '.prose,[data-testid="answer"]']],
  ['grok.com', ['Grok', '.response-content-markdown,[data-testid="assistant-message"]']],
  ['chat.deepseek.com', ['DeepSeek', '.ds-markdown']],
  ['chat.mistral.ai', ['Mistral', '[data-message-author-role="assistant"],[data-message-role="assistant"],.prose']],
])
sites.set('copilot.com', sites.get('copilot.microsoft.com'))
sites.set('perplexity.ai', sites.get('www.perplexity.ai'))

export function chatSite(raw) {
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password) return sites.get(url.hostname)
  } catch { /* Non-web documents are excluded. */ }
}

// A local text heuristic. Never use it for charges or to enforce provider limits.
export function estimate(text) {
  const clean = text.slice(0, 500000).trim()
  const wide = (clean.match(/\P{ASCII}/gu) || []).length
  return Math.ceil((clean.length - wide) / 4 + wide)
}

export function watchChat(ipc, site) {
  const composer = 'textarea:not([disabled]),[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]:not(input)'
  const reply = site[1] + ',[data-message-author-role="assistant"]'
  let current
  function send(event) {
    if (!event.isTrusted || !document.body) return
    let box
    if (event.type === 'keydown') {
      if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing || event.repeat) return
      box = event.target.closest?.(composer)
    } else {
      const button = event.target.closest?.('button,[role="button"],[data-testid="send-button"]')
      if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return
      const label = [button.getAttribute('aria-label'), button.title, button.dataset.testid, button.id, button.innerText].join(' ')
      if (!/\b(send|submit|ask)\b/i.test(label) && button.getAttribute('type') !== 'submit') return
      box = button.closest('form')?.querySelector(composer) ??
        [...document.querySelectorAll(composer)].reverse().find(el => el.getClientRects().length)
    }
    if (!box || box.closest('[aria-hidden="true"]') || !ipc.sendSync('levi:count-enabled')) return
    const size = () => estimate(box.value ?? box.innerText ?? '')
    const input = size()
    if (!input) return
    current?.finish()
    const previous = new WeakSet(document.querySelectorAll(reply))
    const start = Date.now()
    let accepted = false, sent = 0, lastChange = start, pending, timer
    function sample() {
      const now = Date.now()
      // A real send clears or replaces the composer. Typing, Shift+Enter,
      // failed submits, loading history and reloading do not start new turns.
      if (!accepted) {
        if (box.isConnected && size()) return
        accepted = true
        ipc.send('levi:count-delta', { input, output: 0, turns: 1 })
      }
      const last = [...document.querySelectorAll(reply)].reverse().find(node => !previous.has(node))
      if (!last) return
      const total = estimate(last.innerText ?? '')
      if (total > sent) {
        ipc.send('levi:count-delta', { input: 0, output: total - sent, turns: 0 })
        sent = total
        lastChange = now
      }
    }
    function finish() {
      clearInterval(timer)
      clearTimeout(pending)
      window.removeEventListener('pagehide', finish)
      sample()
      current = null
    }
    current = { finish }
    pending = setTimeout(sample, 100)
    timer = setInterval(() => {
      sample()
      if (Date.now() - start > (accepted ? 180000 : 2500) || (sent && Date.now() - lastChange > 10000)) finish()
    }, 1000)
    window.addEventListener('pagehide', finish, { once: true })
  }
  document.addEventListener('keydown', send, true)
  document.addEventListener('click', send, true)
}
