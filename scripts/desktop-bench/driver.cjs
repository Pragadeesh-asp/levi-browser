const fs = require('fs'),
  wait = (n) => new Promise((r) => setTimeout(r, n)),
  root = process.env.LEVI_BENCH_DIR + '/',
  record = (f, o) => fs.appendFileSync(root + f + '.jsonl', JSON.stringify(o) + '\n'),
  list = async () => await (await fetch('http://127.0.0.1:19377/json/list')).json()
async function rpc(m, method, params = {}) {
  let t = typeof m === 'object' ? m : (await list()).find((x) => x.url.includes(m) && x.type === 'page')
  if (!t) throw Error('missing ' + m)
  let w = new WebSocket(t.webSocketDebuggerUrl)
  return new Promise((res, rej) => {
    let timer = setTimeout(() => {
      w.close()
      rej(Error('timeout ' + method))
    }, 30000)
    w.onopen = () => w.send(JSON.stringify({ id: 1, method, params }))
    w.onmessage = (e) => {
      let a = JSON.parse(e.data)
      if (a.id) {
        clearTimeout(timer)
        w.close()
        if (a.error) rej(Error(a.error.message))
        else res(a.result)
      }
    }
    w.onerror = rej
  })
}
async function ev(m, expression) {
  let r = await rpc(m, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description)
  return r.result.value
}
const home = 'app.asar/dist/index.html',
  alpha = 'browser-profile.html?profile=alpha',
  a = (c, x = {}) =>
    ev(
      alpha,
      'levi.invoke(' +
        JSON.stringify('browser_' + c) +
        ',' +
        JSON.stringify({ profileId: 'alpha', ...x }) +
        ')',
    ),
  click = (m, s) => ev(m, 'document.querySelector(' + JSON.stringify(s) + ').click()'),
  go = async (u) =>
    ev(
      alpha,
      "var f=document.querySelector('#address');f.focus();f.value=" +
        JSON.stringify(u) +
        ";f.dispatchEvent(new Event('input',{bubbles:true}));f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))",
    )
function finish(task) {
  return task
    .finally(async () => {
      for (let m of [alpha, home]) {
        if (!(await list()).some(t => t.url.includes(m))) continue
        await ev(m, 'setTimeout(()=>levi.window.close(),100)')
        await wait(1000)
      }
    })
    .then(
      () => process.exit(),
      (e) => {
        console.error(e)
        process.exit(1)
      },
    )
}
module.exports = { fs, wait, root, record, list, rpc, ev, home, alpha, a, click, go, finish }
