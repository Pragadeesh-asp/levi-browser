// The sums behind the memory figures, without any windows, so they can be tested on their own.

/** Memory only this process holds, in bytes. Windows reports that; elsewhere the nearest figure is the working set. */
export function processMemory(metrics) {
  const byPid = new Map(metrics.map(({ pid, memory }) => [pid, (memory?.privateBytes || memory?.workingSetSize || 0) * 1024]))
  return { of: pid => byPid.get(pid) ?? 0, all: [...byPid.values()].reduce((sum, bytes) => sum + bytes, 0) }
}

/**
 * Splits each process evenly between the pages that use it, so the tabs add up to what is really
 * used. shared: how many other pages live in this page's own (first) process.
 */
export function memoryOf(pages, bytesOf) {
  const users = new Map()
  for (const pids of pages.values()) for (const pid of new Set(pids)) users.set(pid, (users.get(pid) ?? 0) + 1)
  return new Map([...pages].map(([page, pids]) => [page, {
    bytes: [...new Set(pids)].reduce((sum, pid) => sum + bytesOf(pid) / users.get(pid), 0),
    shared: pids.length ? users.get(pids[0]) - 1 : 0,
  }]))
}
