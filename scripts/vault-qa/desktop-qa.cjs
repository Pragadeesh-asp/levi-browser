const { app, BrowserWindow } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('os'),
  assert = require('assert/strict')
const { output } = require('./qa-output.cjs')
const root = path.resolve(__dirname, '../..')
const results = path.join(root, 'release/v040')
const file = path.join(results, 'desktop-run.log')
fs.mkdirSync(path.join(results, 'qa'), { recursive: true })
let finishing = false
function finish(error) {
  if (finishing) return
  finishing = true
  const failed = arguments.length > 0
  let code = failed ? 1 : 0
  try {
    fs.appendFileSync(
      file,
      new Date().toISOString() +
        ' pid=' +
        process.pid +
        ' ' +
        (failed ? 'FAIL ' + (error?.stack || String(error)) : 'PASS verification complete') +
        '\n',
    )
  } catch (logError) {
    code = 1
    process.exitCode = 1
    try {
      fs.writeSync(2, String(logError) + '\n' + String(error || '') + '\n')
    } catch {
      /* exit code remains nonzero */
    }
  } finally {
    try {
      if (app.isReady())
        for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.destroy()
    } catch (cleanupError) {
      code = 1
      fs.appendFileSync(file, 'FAIL cleanup ' + String(cleanupError) + '\n')
    } finally {
      app.exit(code)
    }
  }
}
const io = output(file, [process.stdout, process.stderr], finish)
process.on('uncaughtException', finish)
process.on('unhandledRejection', finish)
process.once('disconnect', () => finish(Error('QA launcher IPC disconnected')))
// spawnSync has no IPC channel. Check the original launcher independently of
// stdout/stderr so a disappearing reader alone cannot abort a valid test.
const launcher = process.ppid
if (launcher > 1)
  setInterval(() => {
    try {
      process.kill(launcher, 0)
    } catch (err) {
      // signal 0 only queries existence
      finish(err.code === 'ESRCH' ? Error('QA launcher exited') : err)
    }
  }, 2500).unref()
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => finish(Error(signal)))
setTimeout(() => finish(Error('QA watchdog timed out')), 150000).unref()
const resume = process.argv.includes('--resume-nav')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'levi-vault-qa-'))
io.append(
  'START pid=' +
    process.pid +
    ' parent=' +
    process.ppid +
    ' profile=' +
    path.basename(dir) +
    ' resume=' +
    resume,
)
if (resume) {
  const recovery = process.env.LEVI_QA_CHECKPOINT
  assert.match(recovery || '', /^levi-vault-qa-[a-zA-Z0-9]{6}$/)
  const prior = path.join(os.tmpdir(), recovery)
  assert.match(fs.readFileSync(path.join(prior, 'test.cjs'), 'utf8'), /inbox_next.*example\.com/)
  for (const name of ['IndexedDB', 'Local Storage']) {
    fs.cpSync(path.join(prior, name), path.join(dir, name), {
      recursive: true,
      filter: (p) => !fs.lstatSync(p).isSymbolicLink(),
    })
  }
}
app.setPath('userData', dir)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
fs.writeFileSync(
  path.join(dir, 'test.cjs'),
  "require('electron').contextBridge.exposeInMainWorld('__TAURI__',{core:{invoke:async cmd=>cmd==='inbox_next'?['id','https://example.com/']:cmd==='http'?{error:'offline'}:null}})",
)
app
  .whenReady()
  .then(async () => {
    const b = new BrowserWindow({
      show: false,
      width: 1220,
      height: 740,
      useContentSize: true,
      webPreferences: { backgroundThrottling: false, preload: path.join(dir, 'test.cjs') },
    })
    b.webContents.on('console-message', (event) => {
      if (event.level === 'error') io.error(event.message.slice(0, 180))
    })
    b.webContents.on('render-process-gone', (_e, d) => finish(Error('Renderer exited: ' + d.reason)))
    const ev = (js) => b.webContents.executeJavaScript(js)
    const until = async (js) => {
      for (let i = 0; i < 70; i++) {
        if (await ev(js)) return
        await wait(250)
      }
      throw Error('Timeout ' + js)
    }
    const load = async (hash) => b.loadFile(path.resolve(root, '../LEVI Vault/app/index.html'), { hash })
    const click = async (s) => {
      await ev('document.querySelector(' + JSON.stringify(s) + ').click()')
      await wait(300)
    }
    const shot = async (name) => {
      await ev(
        'document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))',
      )
      await wait(750)
      const im = await b.webContents.capturePage(
        { x: 0, y: 0, width: 1220, height: 740 },
        { stayAwake: true },
      )
      fs.writeFileSync(path.join(results, 'qa/checked-' + name + '.png'), im.toPNG())
      fs.writeFileSync(
        path.join(results, 'qa/checked-' + name + '-small.png'),
        im.resize({ width: 824 }).toPNG(),
      )
    }
    if (resume) {
      await load('favourites')
      await until(
        'document.querySelector("h1")?.textContent==="Favourites" && !!document.querySelector(".card")',
      )
      const saved = await ev('document.querySelectorAll(".card").length')
      io.log('Favourites recovered:', saved)
      assert.equal(saved, 1)
      await shot('favourites')
    } else {
      await load('')
      await until('!!document.querySelector("#strip")')
      await ev('document.fonts.ready.then(()=>true)')
      await shot('desktop')
      await click('[data-do=inbox]')
      await until('!!document.querySelector(".browser-inbox")')
      await click('.browser-inbox button')
      await until('!!document.querySelector(".result-title")')
      await shot('completed')
      io.log('PASS Capture', await ev('document.querySelectorAll("#strip li").length'))
      await click('.nav a[href="#vault"]')
      await until('!!document.querySelector(".card")')
      await click('.card')
      await click('[data-do=love]')
      await click('.nav a[href="#favourites"]')
      await until('!!document.querySelector(".card")')
      await shot('favourites')
    }
    for (const where of ['collections', 'ask', 'settings', 'trash', 'save']) {
      await click('.nav a[href="#' + where + '"]')
      const expected = {
        collections: 'Collections',
        ask: 'Ask my vault',
        settings: 'Settings',
        trash: 'Trash',
        save: 'Capture',
      }[where]
      await until('document.querySelector("h1")?.textContent===' + JSON.stringify(expected))
      io.log('PASS navigation', where, expected)
    }
    await shot('desktop')
    await ev(
      'document.querySelector("#text").value="A local note";document.querySelector("#save-form").requestSubmit()',
    )
    await until('document.querySelectorAll(".recent li").length===2')
    io.log('PASS desktop note')
    await click('[data-do=profiles]')
    await until('!!document.querySelector("input[type=password]")')
    const login = async (pass) =>
      ev(
        'document.querySelector("input").value="Test";document.querySelector("input[type=password]").value="' +
          pass +
          '";document.querySelector("form").requestSubmit()',
      )
    await login('isolated-test-profile')
    await until('!!document.querySelector(".side .nav")')
    assert(!(await ev('document.body.innerText.includes("example.com")')))
    await ev('location.reload()')
    await wait(750)
    await until('!!document.querySelector("input[type=password]")')
    await login('wrong-test-password')
    await until('document.body.innerText.includes("Incorrect")')
    await login('isolated-test-profile')
    await until('!!document.querySelector(".side .nav")')
    io.log('PASS separate library, incorrect password refused, sign in')
  })
  .then(() => finish(), finish)
