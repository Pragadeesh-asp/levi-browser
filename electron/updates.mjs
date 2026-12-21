// New versions of LEVI. Every six hours LEVI asks its own release page on GitHub what the newest version
// is, downloads it, checks it and puts it in place when LEVI closes. Nothing about the person or
// their browsing is part of the request.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const releasePage = 'https://github.com/Pragadeesh-asp/levi-browser/releases/latest/download'

const parts = version => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null
export function isNewer(version, than) {
  const a = parts(version), b = parts(than)
  if (!a || !b) return false
  const at = a.findIndex((value, index) => value !== b[index])
  return at >= 0 && a[at] > b[at]
}
/** latest.yml, as electron-builder writes it beside the installer. */
export function readRelease(text) {
  const value = key => new RegExp(`^${key}:\\s*['"]?([^'"\\r\\n]+?)['"]?\\s*$`, 'm').exec(text)?.[1]
  const version = value('version'), file = value('path'), sha512 = value('sha512')
  if (!parts(version ?? '') || !/^[\w.-]+\.exe$/.test(file ?? '') || !/^[A-Za-z0-9+/]{86}==$/.test(sha512 ?? '')) return null
  return { version, file, sha512 }
}

/** host: { folder, current, fetch, page, changed, settings } */
export function createUpdates(host) {
  let state = { phase: 'idle', version: null, problem: '' }, ready = null, running = null
  const set = next => { state = { ...state, ...next }; host.changed(state) }
  const good = async (file, sha512) => createHash('sha512').update(await readFile(file)).digest('base64') === sha512

  async function look(byHand) {
    if (ready) return state
    set({ phase: 'checking', problem: '' })
    try {
      const response = await host.fetch(`${host.page}/latest.yml`, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'LEVI Browser' } })
      if (response.status === 404) { set({ phase: 'idle', version: null, problem: 'No Windows update manifest is available. The installed version could not be checked.' }); return state }
      const release = response.ok ? readRelease(await response.text()) : null
      if (!release) throw new Error('The release page gave no usable answer.')
      if (!isNewer(release.version, host.current)) { set({ phase: 'current', version: null }); await tidy(); return state }
      set({ phase: 'loading', version: release.version })
      await mkdir(host.folder, { recursive: true })
      const file = join(host.folder, `LEVI-${release.version}.exe`)
      if (!await good(file, release.sha512).catch(() => false)) {
        const download = await host.fetch(`${host.page}/${release.file}`, { signal: AbortSignal.timeout(1_800_000), headers: { 'User-Agent': 'LEVI Browser' } })
        if (!download.ok) throw new Error('The new version could not be downloaded.')
        await writeFile(`${file}.part`, Buffer.from(await download.arrayBuffer()))
        if (!await good(`${file}.part`, release.sha512)) { await unlink(`${file}.part`); throw new Error('The download was damaged and has been thrown away.') }
        await rename(`${file}.part`, file)
      }
      ready = { file, sha512: release.sha512 }
      set({ phase: 'ready' })
    } catch (error) {
      console.error('[LEVI] update:', error?.message)
      set({ phase: 'idle', problem: byHand ? /net::|fetch failed|timeout|aborted/i.test(error?.message) ? 'LEVI could not reach its release page. Check the internet connection.' : error.message : 'Automatic update check failed. LEVI will retry.' })
    }
    return state
  }
  /** Installers of versions that are in use by now. */
  async function tidy() { for (const name of await readdir(host.folder).catch(() => [])) if (/^LEVI-[\d.]+\.exe(\.part)?$/.test(name)) await unlink(join(host.folder, name)).catch(() => undefined) }

  return {
    state: () => ({ ...state, current: host.current }),
    look: (byHand = false) => running ??= look(byHand).finally(() => { running = null }),
    isReady: () => Boolean(ready),
    /** Starts the installer, which waits for LEVI to close. The file is checked again first. */
    async install(restart) {
      if (!ready || !await good(ready.file, ready.sha512).catch(() => false)) return false
      const child = (host.spawn ?? spawn)(ready.file, ['/S', '--updated', ...(restart ? ['--force-run'] : [])], { detached: true, stdio: 'ignore' })
      child.on?.('error', error => console.error('[LEVI] installer did not start:', error.message))
      child.unref?.()
      return true
    },
  }
}
