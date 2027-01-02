// Runs in its own world beside every website's code, in each frame. scripts/build-page-preload.mjs
// bundles it into dist/page-preload.cjs. It corrects one false promise about passkeys, opens links
// beside the page or in a preview, and answers cookie banners when the person has that turned on.
//
// Sign-in pages ask in the background for passkeys to list inside the email box
// ("conditional mediation"). Electron has no such list, so Windows opened its full passkey
// dialog over the page, unasked. Saying it isn't available keeps sign-in quiet; a passkey
// the person chooses (a normal request) still opens the Windows dialog.
import { contextBridge, ipcRenderer } from 'electron'
import AutoConsent from '@duckduckgo/autoconsent'
import './ads.mjs'
import './logins.mjs'
import './gestures.mjs'
import { watchCredits } from './credits.mjs'
import { chatSite, watchChat } from './ai-counts.mjs'

if (window === window.top) {
  const site = chatSite(location.href)
  if (site) {
    watchChat(ipcRenderer, site)
    watchCredits(ipcRenderer)
  }
}

// A site can prefill controls on load. Only a real edit should prevent automatic sleep.
// Send no field contents, and at most one signal per document.
function edited(event) {
  if (!event.isTrusted) return
  window.removeEventListener('input', edited, true)
  window.removeEventListener('change', edited, true)
  ipcRenderer.send('levi:edited')
}
window.addEventListener('input', edited, true)
window.addEventListener('change', edited, true)

try {
  contextBridge.executeInMainWorld({
    func: () => {
      if (!window.PublicKeyCredential || !window.CredentialsContainer) return
      const no = { configurable: true, writable: true, value: () => Promise.resolve(false) }
      Object.defineProperty(window.PublicKeyCredential, 'isConditionalMediationAvailable', no)
      const get = window.CredentialsContainer.prototype.get
      Object.defineProperty(window.CredentialsContainer.prototype, 'get', {
        configurable: true, writable: true,
        value: function (options) {
          if (options?.mediation !== 'conditional') return get.call(this, options)
          // Same as a list nobody picks from: it stays open until the page cancels it.
          return new Promise((_resolve, reject) => {
            const signal = options.signal
            if (signal?.aborted) reject(signal.reason)
            else signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
          })
        },
      })
    },
  })
} catch { /* The page keeps Chromium's own behaviour. */ }

// Electron has no prompt(), and answers "denied" for a permission nobody has decided yet, so sites
// said the camera was blocked or never asked for notifications. Google's sign-in page needs neither
// and is left as it is. LEVI's own window asks for the
// text, and the main process says what was really decided for this site.
if (location.hostname !== 'accounts.google.com') try {
  const decided = name => ipcRenderer.sendSync('levi:permission', name)
  contextBridge.executeInMainWorld({
    args: [(text, value) => ipcRenderer.sendSync('levi:prompt', { text, value }), decided],
    func: (ask, decided) => {
      Object.defineProperty(window, 'prompt', { configurable: true, enumerable: true, writable: true, value: function prompt(message = '', value = '') { return ask(String(message), String(value)) } })
      if (!window.isSecureContext) return
      const undecided = name => { try { return decided(name) === 'prompt' } catch { return false } }
      const allowed = name => document.featurePolicy?.allowsFeature?.(name) !== false
      const known = new Set(['camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read'])
      const state = window.PermissionStatus && Object.getOwnPropertyDescriptor(window.PermissionStatus.prototype, 'state')
      if (state?.get) Object.defineProperty(window.PermissionStatus.prototype, 'state', { ...state, get() {
        const answer = state.get.call(this), name = { audio_capture: 'microphone', video_capture: 'camera' }[this.name] ?? this.name.replaceAll('_', '-')
        return answer === 'denied' && known.has(name) && (name === 'notifications' || allowed(name)) && undecided(name) ? 'prompt' : answer
      } })
      const permission = window.Notification && Object.getOwnPropertyDescriptor(window.Notification, 'permission')
      if (permission?.get) Object.defineProperty(window.Notification, 'permission', { ...permission, get() {
        const answer = permission.get.call(window.Notification)
        return answer === 'denied' && undecided('notifications') ? 'default' : answer
      } })
    },
  })
} catch { /* The page keeps Electron's own behaviour. */ }

// Alt+click opens a link beside the page, Alt+Shift+click previews it. Only real clicks count, and
// the main process checks the address again.
window.addEventListener('click', event => {
  if (!event.isTrusted || !event.altKey || event.ctrlKey || event.metaKey || event.button !== 0) return
  const link = event.composedPath().find(node => node instanceof HTMLAnchorElement && /^https?:/.test(node.href))
  if (!link) return
  event.preventDefault(); event.stopImmediatePropagation()
  ipcRenderer.send('levi:link', { url: link.href, preview: event.shiftKey })
}, true)

// The main process decides whether this site's banner may be answered, and picks the rules for
// it. The page can't see or reach any of this.
if (/^https?:$/.test(location.protocol)) {
  const consent = new AutoConsent(async message => {
    try {
      const reply = await ipcRenderer.invoke('levi:consent', message)
      if (reply) await consent.receiveMessageCallback(reply)
    } catch { /* The page is closing. */ }
  }, null, null)
}

// Film and music services lock their videos with Widevine, which LEVI has no licence for. When such
// a page is turned down, LEVI says so and offers another browser.
if (/(^|\.)(netflix|primevideo|disneyplus|hotstar|jiohotstar|hulu|max|hbomax|spotify|crunchyroll|sonyliv|zee5)\.com$|^tv\.apple\.com$/.test(location.hostname)) try {
  contextBridge.executeInMainWorld({
    args: [() => ipcRenderer.send('levi:protected')],
    func: tell => {
      const ask = navigator.requestMediaKeySystemAccess
      if (!ask) return
      Object.defineProperty(Navigator.prototype, 'requestMediaKeySystemAccess', { configurable: true, writable: true, value: function requestMediaKeySystemAccess(system, options) {
        const answer = ask.call(this, system, options)
        if (String(system).startsWith('com.widevine')) answer.catch(() => tell())
        return answer
      } })
    },
  })
} catch { /* The service shows its own message. */ }
