// A manifest can flag dependencies, but cannot prove runtime compatibility.
export function extensionCompatibility(manifest) {
  const notes = []
  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : []
  if (manifest.action?.default_popup || manifest.browser_action?.default_popup) notes.push('LEVI does not expose Chrome toolbar popups.')
  if (manifest.background?.service_worker) notes.push('Background worker behaviour needs runtime testing.')
  if (manifest.manifest_version === 2) notes.push('Legacy Manifest V2 support may be incomplete.')
  if (permissions.some(p => ['webRequestBlocking', 'declarativeNetRequest', 'declarativeNetRequestWithHostAccess'].includes(p))) notes.push('Network filters may conflict with browser blocking rules.')
  for (const api of ['identity', 'nativeMessaging', 'sidePanel', 'management', 'debugger', 'proxy']) {
    if (permissions.includes(api)) notes.push('Depends on chrome.' + api + ', which may be unavailable.')
  }
  if (!notes.length) notes.push('No known conflicts detected in the manifest. Runtime behaviour is unverified.')
  return notes
}
