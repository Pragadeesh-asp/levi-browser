// Folders of deleted Spaces. On Windows, Chromium keeps a session's files (Cookies, cache,
// storage) open until LEVI quits, so they can't always be removed while it is running.
// The Space is remembered here and its folders are removed again at the next start.
import { rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validProfileId, writeJsonAtomic } from './core.mjs'

export function createRemovals(dataRoot, remove = rm) {
  const file = join(dataRoot, 'pending-removals.json')
  let pending = new Set()
  const save = () => writeJsonAtomic(file, [...pending])
  const folders = id => [join(dataRoot, 'profiles', id), join(dataRoot, 'session-data', 'Partitions', `levi-space-${id}`)]
  async function erase(id) {
    let done = true
    for (const folder of folders(id)) {
      try { await remove(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 }) }
      catch (error) { done = false; console.warn(`[LEVI] ${folder} will be removed at the next start:`, error?.code) }
    }
    return done
  }
  return {
    /** A new Space must not reuse one of these names: its old session is still alive. */
    has: id => pending.has(id),
    /** Persist the retry before starting best-effort cleanup so a slow folder cannot hold the UI open. */
    async prepare(id) {
      if (!validProfileId(id)) throw new Error('Invalid Space identifier.')
      pending.add(id)
      await save()
    },
    async queue(id, commit = async () => {}) {
      await this.prepare(id)
      // A crash before commit leaves a live ID, protected by the startup sweep.
      await commit()
      void erase(id)
      return true
    },
    /** Call at startup, before any Space session is opened. */
    async sweep(liveIds) {
      const stored = JSON.parse(await readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '[]'
        throw error
      }))
      if (!Array.isArray(stored)) throw new Error('Invalid Space cleanup list.')
      pending = new Set((Array.isArray(stored) ? stored : []).filter(id => validProfileId(id) && !liveIds.includes(id)))
      for (const id of [...pending]) if (await erase(id)) pending.delete(id)
      await save()
    },
  }
}
