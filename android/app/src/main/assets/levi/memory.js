/* global ChromeUtils, ExtensionAPI */
// The memory of every process the page engine uses, and which pages are in it.
this.leviMemory = class extends ExtensionAPI {
  getAPI() {
    const row = process => ({
      pid: process.pid, type: String(process.type ?? ''), memory: Number(process.memory) || 0,
      pages: (process.windows ?? []).slice(0, 200).map(page => ({
        url: page.documentURI?.spec?.slice(0, 2000) ?? '',
        space: page.documentPrincipal?.originAttributes?.geckoViewSessionContextId ?? '',
      })),
    })
    return { leviMemory: { async read() {
      const main = await ChromeUtils.requestProcInfo()
      return [{ ...row(main), type: 'main' }, ...main.children.map(row)]
    } } }
  }
}
