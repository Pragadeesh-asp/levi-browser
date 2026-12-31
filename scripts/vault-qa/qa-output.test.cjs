const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Writable } = require('node:stream')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { output } = require('./qa-output.cjs')
for (const index of [0, 1])
  for (const sync of [false, true]) {
    test('broken ' + ['stdout', 'stderr'][index] + (sync ? ' sync' : ' async'), async () => {
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'levi-output-')), 'qa.log')
      const failures = []
      const delivered = []
      const pipes = [0, 1].map(
        (n) =>
          new Writable({
            write(chunk, enc, cb) {
              if (n !== index) {
                delivered.push(chunk.toString())
                return cb()
              }
              const broken = Object.assign(Error('closed'), { code: 'EPIPE' })
              if (sync) throw broken
              else setImmediate(cb, broken)
            },
          }),
      )
      const io = output(file, pipes, (error) => failures.push(error))
      const write = index === 0 ? io.log : io.error
      const intact = index === 0 ? io.error : io.log
      const broken = sync
        ? Promise.resolve()
        : new Promise((resolve) => pipes[index].once('error', resolve))
      write('checkpoint')
      await broken
      write('next step')
      intact('other stream')
      assert.deepEqual(delivered, ['other stream\n'])
      assert.deepEqual(failures, [])
      assert.match(fs.readFileSync(file, 'utf8'), /checkpoint[\s\S]*EPIPE[\s\S]*next step/)
      const unrelated = Object.assign(Error('disk'), { code: 'EIO' })
      pipes[index].emit('error', unrelated)
      assert.deepEqual(failures, [unrelated])
    })
  }

test('a file log failure still fails the run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'levi-qa-log-'))
  const io = output(path.join(dir, 'missing', 'run.log'), [new Writable(), new Writable()], assert.fail)
  assert.throws(() => io.log('checkpoint'), { code: 'ENOENT' })
})

test(
  'real Windows pipe readers disconnect while the launcher stays alive',
  { skip: process.platform !== 'win32' },
  async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'levi-pipes-')), 'run.log')
    const source = `
  const {output}=require('./qa-output.cjs')
  const io=output(process.argv[1],[process.stdout,process.stderr],err=>{throw err})
  process.once('message',async()=>{
   const {once}=require('node:events')
   const closed=Promise.all([process.stdout,process.stderr].map(s=>once(s,'error')))
   io.log('before')
   io.error('diagnostic')
   await closed
   io.log('after')
   process.disconnect()
  })
 `
    const child = spawn(process.execPath, ['-e', source, file], {
      cwd: __dirname,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      timeout: 10000,
    })
    const exited = once(child, 'exit')
    child.stdout.destroy()
    child.stderr.destroy()
    child.send('go')
    assert.deepEqual(await exited, [0, null])
    const lines = fs.readFileSync(file, 'utf8')
    assert.match(lines, /stdout closed \(EPIPE\)/)
    assert.match(lines, /stderr closed \(EPIPE\)/)
    assert.match(lines, /after\s*$/)
  },
)
