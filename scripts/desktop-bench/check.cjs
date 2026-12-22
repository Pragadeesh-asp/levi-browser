const { fs, wait, record, list, ev, home, alpha, a, click, go, finish } = require('./driver.cjs')

const urls = fs.readFileSync('scripts/desktop-bench/sites.txt', 'utf8').trim().split(/\r?\n/)
const { execFileSync } = require('child_process')
const BUILD = process.env.LEVI_BENCH_BUILD
if (!['windows033', 'electron-next', 'electron-final', 'windows034'].includes(BUILD) || !process.env.LEVI_BENCH_DIR)
  throw Error('Run via run.ps1')
let start
async function sample(phase) {
  const tabs = (await a('tabs_state')).tabs
  const counters = JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$p=Get-Process 'LEVI Browser' | Where-Object { $_.Path -like '*${BUILD}*' }; [pscustomobject]@{count=$p.Count;ws=($p | Measure-Object WorkingSet64 -Sum).Sum;priv=($p | Measure-Object PrivateMemorySize64 -Sum).Sum;free=(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory} | ConvertTo-Json -Compress`,
      ],
      { windowsHide: true },
    ).toString(),
  )
  const row = {
    stamp: Date.now(),
    phase,
    time: Date.now() - start,
    tabs: tabs.length,
    sleep: tabs.filter((t) => t.sleeping).length,
    errors: tabs.filter((t) => t.error).length,
    loading: tabs.filter((t) => t.loading).length,
    ...counters,
  }
  console.log(row)
  record('electron-metrics', row)
  if (counters.free < 1500000) throw Error('Windows memory guard')
}
async function verify(i, begin, phase) {
  let ok = false,
    size = 0,
    status = 0
  while (Date.now() - begin < 15000) {
    await wait(250)
    const page = (await list()).find((t) => t.type === 'page' && t.url === urls[i])
    if (!page) continue
    try {
      ;[status, size] = await ev(
        page,
        "[performance.getEntriesByType('navigation')[0]?.responseStatus,document.readyState==='complete'&&!/404|access denied|just a moment|page not found/i.test(document.title)&&document.body?.innerText.trim().length]",
      )
      if (status >= 200 && status < 300 && size >= 500) {
        ok = true
        break
      }
    } catch {}
  }
  record('electron-pages', { phase, i, ok, status, size, ms: Date.now() - begin })
}
async function run() {
  await wait(2000)
  await click(home, '.space-open')
  await wait(2500)
  start = Date.now()
  await sample('blank')
  for (let i = 0; i < urls.length; i++) {
    if (i) {
      await click(alpha, '#new-tab')
      await wait(300)
    }
    let begin = Date.now()
    await go(urls[i])
    await wait(750)
    await verify(i, begin, 'load')
    if (!i || (i + 1) % 10 === 0 || i === 54) await sample('load')
  }
  await wait(5000)
  await sample('settled')
  await wait(60000)
  await sample('idle')
  const tabs = (await a('tabs_state')).tabs
  for (let i = 0; i < 96; i += 8) {
    let begin = Date.now()
    await a('select_tab', { tabId: tabs[i].id })
    await verify(i, begin, 'revisit')
  }
  await sample('end')
}
finish(run())
