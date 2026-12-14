// Takes ads out of a page: scripts from the filter lists run before the page's own code (that is how
// video ads disappear), and the empty places where ads were are hidden. The main process decides
// whether this site is blocked at all; the page can't see or change any of it.
import { ipcRenderer, webFrame } from 'electron'
import { DOMMonitor } from '@ghostery/adblocker-content'

const hide = css => { if (css) webFrame.insertCSS(css, { cssOrigin: 'user' }) }
if (/^https?:$/.test(location.protocol)) try {
  const first = ipcRenderer.sendSync('levi:ads')
  if (first) {
    for (const script of first.scripts) void webFrame.executeJavaScript(`(() => { try { ${script}\n } catch {} })()`).catch(() => undefined)
    hide(first.styles)
    const monitor = new DOMMonitor(found => {
      if (found.type === 'features') void ipcRenderer.invoke('levi:ads-more', { classes: found.classes, ids: found.ids, hrefs: found.hrefs }).then(hide).catch(() => undefined)
    })
    window.addEventListener('DOMContentLoaded', () => { monitor.queryAll(window); monitor.start(window) }, { once: true })
  }
} catch { /* The page loads with its ads. */ }
