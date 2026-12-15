/* global ChromeUtils, ExtensionAPI, Services */
// The memory of every process the page engine uses, and which open pages are in it.
this.leviMemory = class extends ExtensionAPI {
  getAPI() {
    const pages = () => {
      const found = []
      for (const win of Services.wm.getEnumerator('navigator:geckoview')) {
        const page = win.browser?.browsingContext?.currentWindowGlobal
        if (page) found.push({ pid: page.osPid, url: page.documentURI?.spec?.slice(0, 2000) ?? '', space: page.documentPrincipal?.originAttributes?.geckoViewSessionContextId ?? '' })
      }
      return found
    }
    return { leviMemory: { async read() {
      const main = await ChromeUtils.requestProcInfo(), open = pages()
      const row = process => ({
        pid: process.pid, type: String(process.type ?? ''), memory: Number(process.memory) || 0,
        pages: open.filter(page => page.pid === process.pid).map(({ url, space }) => ({ url, space })),
      })
      return [{ ...row(main), type: 'main' }, ...main.children.map(row)]
    } } }
  }
}
