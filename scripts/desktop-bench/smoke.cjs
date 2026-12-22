const { fs, wait, root, rpc, ev, home, alpha, click, finish } = require('./driver.cjs')

const assert = require('node:assert/strict')
async function shot(name) {
  await wait(400)
  const { data } = await rpc(alpha, 'Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(root + name + '.png', Buffer.from(data, 'base64'))
}
async function smoke() {
  await click(home, '.space-open')
  await wait(2500)
  await click(alpha, '#tools-button')
  await shot('menu')
  await click(alpha, '#space-settings')
  await wait(900)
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
