const { fs, wait, list, ev, home, alpha, click, finish } = require('./driver.cjs')

async function restore() {
  await click(home, '.space-open')
  await wait(2500)
  const urls = fs.readFileSync('scripts/desktop-bench/sites.txt', 'utf8').trim().split(/\r?\n/)
  const start = Date.now()
  await ev(alpha, "levi.invoke('browser_restore',{profileId:'alpha'})")
  const dispatch = Date.now() - start
  const tabs = await ev(alpha, "levi.invoke('browser_tabs_state',{profileId:'alpha'}).then(s=>s.tabs)")
  if (tabs.length !== 111 || tabs.some((t, i) => t.currentUrl !== urls[i]))
    throw Error('Session mismatch ' + tabs.length)
  while ((await ev(alpha, "document.querySelectorAll('.tab-item').length")) !== 111) {
    if (Date.now() - start > 30000) throw Error('Missing tabs')
    await wait(30)
  }
  const strip = Date.now() - start
  for (let i of [0, 55, 110]) {
    const begin = i === 0 ? start : Date.now()
    if (i)
      await ev(
        alpha,
        "levi.invoke('browser_select_tab',{profileId:'alpha',tabId:" + JSON.stringify(tabs[i].id) + '})',
      )
    let ok = false
    while (Date.now() - begin < 15000) {
      const page = (await list()).find((t) => t.type === 'page' && t.url === urls[i])
      if (
        page &&
        (await ev(
          page,
          "document.readyState==='complete'&&document.body.innerText.trim().length>=500&&performance.getEntriesByType('navigation')[0]?.responseStatus===200",
        ).catch(() => false))
      ) {
        ok = true
        break
      }
      await wait(50)
    }
    console.log({
      dispatch,
      strip,
      i,
      ok,
      ms: Date.now() - begin,
      asleep: tabs.filter((t) => t.sleeping).length,
      targets: (await list()).length,
    })
    if (!ok) throw Error('Failed page ' + i)
  }
}
finish(restore())
