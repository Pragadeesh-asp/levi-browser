const { fs, wait, root, rpc, ev, home, alpha, click, finish } = require('./driver.cjs')

const assert = require('node:assert/strict')
async function shot(name) {
  await wait(400)
  const { data } = await rpc(alpha, 'Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(root + name + '.png', Buffer.from(data, 'base64'))
}
async function ready(page, selector, count = 1) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (await ev(page, 'document.querySelectorAll(' + JSON.stringify(selector) + ').length').catch(() => 0) >= count) return
    await wait(200)
  }
  throw Error('Timed out waiting for ' + selector)
}
async function smoke() {
  await ready(home, '.space-open')
  await click(home, '.space-open')
  await ready(alpha, '#tools-button')
  await click(alpha, '#tools-button')
  await shot('menu')
  await click(alpha, '#space-settings')
  await ready(alpha, '.space-tools nav button', 9)
  const nav = '.space-tools nav button'
  const active = () => ev(alpha, "document.querySelector('.space-tools details[open] h2')?.textContent")
  assert.equal(await ev(alpha, "document.querySelectorAll('.space-tools nav button').length"), 9)
  console.log(await active())
  await shot('tools')
  for (let i = 1; i <= 9; i++) {
    await click(alpha, nav + ':nth-child(' + i + ')')
    await wait(150)
    assert.equal(
      await ev(alpha, "document.querySelectorAll('.space-tools details[open]:not([hidden])').length"),
      1,
    )
    console.log(await active())
    if (i === 6) await shot('snapshots')
  }
  await click(alpha, '.space-tools header button')
  await wait(250)
  await click(alpha, '#tools-button')
  await click(alpha, '#space-import')
  await wait(600)
  assert.equal(await active(), 'Import from another Space')
  await click(alpha, '.space-tools header button')
  console.log('Passed Space tools navigation')
}
finish(smoke())
