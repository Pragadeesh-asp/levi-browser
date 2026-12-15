/* global browser */
const app = browser.runtime.connectNative('levi')
app.onMessage.addListener(async message => {
  if (message.type !== 'memory') return
  try { app.postMessage({ type: 'memory', processes: await browser.leviMemory.read() }) }
  catch (error) { app.postMessage({ type: 'memory', problem: String(error) }) }
})
