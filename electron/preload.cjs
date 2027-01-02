'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const commands = new Set([
  'open_profile', 'close_profile', 'profile_directory', 'profile_open_folder', 'list_profiles', 'create_profile', 'update_profile', 'delete_profile', 'show_profile_manager',
  'browser_navigate', 'browser_state', 'browser_tabs_state', 'browser_new_tab', 'browser_select_tab', 'browser_close_tab',
  'browser_back', 'browser_forward', 'browser_tor', 'browser_devtools', 'browser_bookmark_bar', 'browser_reload', 'browser_stop', 'browser_history', 'browser_clear_history',
  'browser_bookmarks', 'browser_suggest_local', 'browser_suggest_remote', 'browser_toggle_bookmark', 'browser_is_bookmarked', 'browser_last_session', 'browser_set_overlay',
  'browser_all_tabs', 'browser_focus_tab', 'browser_take_launch_urls',
  'privacy_snapshot', 'privacy_set_setting', 'privacy_set_site_rule', 'privacy_allow_tracker_once', 'privacy_revoke_permission',
  'privacy_update_lists', 'privacy_clear_data', 'privacy_cookie_list', 'privacy_cookie_remove',
  'downloads_list', 'downloads_choose_directory', 'downloads_open', 'downloads_show', 'downloads_cancel', 'downloads_pause', 'downloads_resume',
  'browser_open_private', 'browser_home', 'browser_find', 'browser_find_bar', 'browser_float_video', 'browser_tab_menu',
  'browser_set_preference', 'privacy_clear_site', 'privacy_update_scams', 'browser_scam_choice',
  'ai_status', 'ai_save', 'ai_models', 'ai_chats', 'ai_chat', 'ai_ask', 'ai_ask_mini', 'ai_stop', 'ai_retry',
  'ai_delete', 'ai_screen', 'ai_tabs', 'ai_mini', 'ai_drag', 'ai_page', 'ai_link', 'ai_copy', 'ai_button',
  'browser_edit_bookmark', 'browser_bookmark_menu', 'browser_split', 'browser_peek', 'browser_panel', 'browser_run',
  'browser_restore', 'browser_group', 'browser_tidied', 'browser_rules', 'browser_pick', 'browser_default', 'browser_calm', 'browser_reader', 'browser_look', 'browser_ask', 'browser_import', 'browser_update', 'browser_google', 'space_tools', 'browser_usage', 'browser_prompts',
  'browser_extensions_list', 'browser_extensions_choose', 'browser_extensions_cancel', 'browser_extensions_install', 'browser_extensions_toggle', 'browser_extensions_remove', 'passwords', 'browser_mute_tab',
])

const events = new Set([
  'browser:profiles-changed', 'browser:open-request', 'browser:navigation-state', 'browser:tabs-state',
  'browser:permission-request', 'browser:download-changed', 'browser:privacy-changed',
  'browser:shortcut', 'browser:notice', 'browser:find-result', 'browser:page-snapshot', 'browser:select-tab',
  'browser:layout', 'browser:panel', 'browser:language', 'browser:edit-bookmark', 'browser:edit-site', 'browser:bookmarks-changed',
  'browser:edit-group', 'browser:rules-changed', 'browser:pick-changed', 'browser:calm', 'browser:break', 'browser:update', 'browser:usage', 'browser:prompts', 'browser:usage-card', 'browser:extensions-changed',
  'ai:status', 'ai:chats', 'ai:chat', 'ai:text', 'ai:mini', 'ai:page', 'ai:problem',
  'passwords:box', 'passwords:changed', 'passwords:search',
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
