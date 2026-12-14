// Turns filter lists into the form LEVI checks requests with. Runs in its own process.
import { FiltersEngine } from '@ghostery/adblocker'
import { forThisBrowser } from './filters.mjs'

export function compile({ lists, scriptlets }) {
  const engine = FiltersEngine.parse(lists.map(forThisBrowser).join('\n'), { loadCosmeticFilters: true, loadExtendedSelectors: false })
  if (scriptlets) engine.updateResources(scriptlets, String(scriptlets.length))
  return engine.serialize()
}

process.parentPort?.on('message', ({ data }) => {
  try { process.parentPort.postMessage({ bytes: compile(data) }) }
  catch (error) { process.parentPort.postMessage({ error: String(error?.message ?? error) }) }
})
