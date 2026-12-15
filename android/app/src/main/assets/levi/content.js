/* global browser, noticeText, usageLines, promptBox, limitNotice, usageMeters */
// On claude.ai only. It reads whether a limit is reached, and puts a waiting prompt into the box.
// It never presses Send.
const app = browser.runtime.connectNative('levi')
const tell = (type, more) => app.postMessage({ type, ...more })
const wait = time => new Promise(done => setTimeout(done, time))
const tight = text => String(text ?? '').replace(/[\s\u200b\ufeff]+/g, '')
const boxText = box => box.value ?? box.innerText

function look() {
  if (document.hidden) return
  if (/\busage\b/.test(location.pathname + location.hash)) {
    const meters = usageMeters(usageLines())
    if (meters.length) tell('usage', { meters })
    return
  }
  const found = limitNotice(noticeText())
  if (found) tell('limit', found)
}

/** Pasting is what a person would do, and it keeps the lines of a prompt apart. */
function put(box, text) {
  box.focus()
  if (box.value !== undefined) return document.execCommand('insertText', false, text)
  const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, dataType: 'text/plain', data: text })
  if (paste.clipboardData && !paste.clipboardData.getData('text/plain')) paste.clipboardData.setData('text/plain', text)
  return !box.dispatchEvent(paste)
}
async function fill(text) {
  const start = Date.now()
  let asked = false
  while (!promptBox()) {
    if (Date.now() - start > 600_000) return tell('no-box')
    if (!asked && Date.now() - start > 12_000) { asked = true; tell('sign-in') }
    await wait(700)
  }
  // The page finishes drawing its box a moment after it appears.
  await wait(600)
  let box = promptBox()
  if (!box) return tell('no-box')
  if (tight(boxText(box))) return tell('has-text')
  const want = tight(text).slice(0, 2000)
  put(box, text); await wait(400)
  box = promptBox()
  if (box && !tight(boxText(box))) { box.focus(); document.execCommand('insertText', false, text); await wait(400); box = promptBox() }
  tell(box && tight(boxText(box)).includes(want) ? 'filled' : 'not-filled')
  await untilSent()
}
/** Sent means: the box is empty and the new chat has its own address. */
async function untilSent() {
  let empty = 0
  for (;;) {
    await wait(1500)
    const box = promptBox(), clear = !box || !tight(boxText(box))
    if (clear && /^\/(chat|project)\b/.test(location.pathname)) return tell('sent')
    empty = box && clear ? empty + 1 : 0
    if (empty > 12) return tell('not-sent')
  }
}
app.onMessage.addListener(message => { if (message.type === 'fill') fill(message.text); else if (message.type === 'watch') untilSent() })
tell('ready')
setTimeout(look, 3000); setInterval(look, 30_000)
document.addEventListener('visibilitychange', () => setTimeout(look, 1500))
