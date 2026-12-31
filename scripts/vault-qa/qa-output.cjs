'use strict'
const fs = require('node:fs')
const { format } = require('node:util')

// Only install this on this harness's stdout/stderr. Failures on sockets,
// database files and other application streams must still fail the run.
function output(file, streams, fail) {
  const append = (line) => fs.appendFileSync(file, new Date().toISOString() + ' ' + line + '\n')
  const pipes = streams.map((stream, index) => {
    let detached = false
    function onError(err) {
      if (err?.code !== 'EPIPE') return fail(err)
      if (detached) return
      detached = true
      append((index ? 'stderr' : 'stdout') + ' closed (EPIPE). Continuing with file log.')
    }
    stream.on('error', onError)
    stream.on('close', () => {
      detached = true
    })
    return (...args) => {
      const line = format(...args)
      append(line)
      if (detached || stream.destroyed || stream.writableEnded) return
      try {
        stream.write(line + '\n')
      } catch (err) {
        onError(err)
      }
    }
  })
  return { append, log: pipes[0], error: pipes[1] }
}
module.exports = { output }
