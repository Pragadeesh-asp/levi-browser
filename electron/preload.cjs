'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const commands = new Set([
  'open_profile', 'close_profile', 'profile_directory', 'list_profiles', 'create_profile', 'update_profile', 'show_profile_manager',
  'browser_navigate', 'browser_state', 'browser_tabs_state', 'browser_new_tab', 'browser_select_tab', 'browser_close_tab',
  'browser_back', 'browser_forward', 'browser_reload', 'browser_stop', 'browser_history', 'browser_clear_history',
  'browser_bookmarks', 'browser_toggle_bookmark', 'browser_is_bookmarked', 'browser_last_session', 'browser_set_overlay',
  'browser_all_tabs', 'browser_focus_tab', 'browser_take_launch_urls',
  'privacy_snapshot', 'privacy_set_setting', 'privacy_set_site_rule', 'privacy_allow_tracker_once', 'privacy_revoke_permission',
  'privacy_update_lists', 'privacy_clear_data', 'privacy_cookie_list', 'privacy_cookie_remove',
  'downloads_list', 'downloads_choose_directory', 'downloads_open', 'downloads_cancel', 'downloads_pause', 'downloads_resume',
  'browser_open_private',
])

const events = new Set([
  'browser:profiles-changed', 'browser:open-request', 'browser:navigation-state', 'browser:tabs-state',
  'browser:permission-request', 'browser:download-changed', 'browser:privacy-changed',
  'browser:shortcut', 'browser:select-tab',
])

const invoke = (command, args = {}) => {
  if (!commands.has(command)) return Promise.reject(new Error(`Unsupported LEVI command: ${command}`))
  return ipcRenderer.invoke('levi:invoke', command, args)
}

const listen = (name, callback) => {
  if (!events.has(name)) throw new Error(`Unsupported LEVI event: ${name}`)
  const handler = (_event, payload) => callback({ event: name, payload })
  ipcRenderer.on(`levi:event:${name}`, handler)
  return () => ipcRenderer.removeListener(`levi:event:${name}`, handler)
}

contextBridge.exposeInMainWorld('levi', Object.freeze({
  invoke,
  listen,
  window: Object.freeze({
    minimize: () => ipcRenderer.invoke('levi:window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('levi:window:toggle-maximize'),
    isMaximized: () => ipcRenderer.invoke('levi:window:is-maximized'),
    close: () => ipcRenderer.invoke('levi:window:close'),
    onResized: (callback) => {
      const handler = (_event, maximized) => callback({ maximized })
      ipcRenderer.on('levi:window:resized', handler)
      return Promise.resolve(() => ipcRenderer.removeListener('levi:window:resized', handler))
    },
  }),
}))
