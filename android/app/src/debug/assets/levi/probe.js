// Only in debug builds, only when the local trial polls this page.
levi.onMessage.addListener(message => {
  if (message.type !== 'trial111' || document.readyState !== 'complete') return
  levi.postMessage({
    type: 'trial111', status: performance.getEntriesByType('navigation')[0]?.responseStatus || 0,
    length: document.body?.innerText.trim().length || 0,
    rejected: /404|access denied|just a moment|page not found/i.test(document.title)
  })
})
