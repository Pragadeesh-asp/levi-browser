import { mkdir, writeFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'

const sizes = [16, 32, 48, 64, 128, 256, 512]
const output = new URL('../build/icons/', import.meta.url)
const colors = { background: [28, 33, 38, 255], accent: [199, 240, 0, 255], transparent: [0, 0, 0, 0] }

function roundedRect(x, y, width, height, radius, px, py) {
  if (px < x || py < y || px >= x + width || py >= y + height) return false
  const cx = px < x + radius ? x + radius : px >= x + width - radius ? x + width - radius : px
  const cy = py < y + radius ? y + radius : py >= y + height - radius ? y + height - radius : py
  return (px - cx) ** 2 + (py - cy) ** 2 <= radius ** 2
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(name, data) {
  const type = Buffer.from(name)
  const body = Buffer.concat([type, data])
  const size = Buffer.alloc(4); size.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, crc])
}

function png(size) {
  const pixels = Buffer.alloc((size * 4 + 1) * size)
  const scale = size / 512
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1); pixels[row] = 0
    for (let x = 0; x < size; x++) {
      const px = x / scale, py = y / scale
      let color = roundedRect(20, 20, 472, 472, 112, px, py) ? colors.background : colors.transparent
      if (roundedRect(142, 104, 74, 268, 24, px, py) || roundedRect(171, 300, 201, 72, 24, px, py)) color = colors.accent
      const offset = row + 1 + x * 4
      pixels[offset] = color[0]; pixels[offset + 1] = color[1]; pixels[offset + 2] = color[2]; pixels[offset + 3] = color[3]
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4)
  header[8] = 8; header[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
  ])
}

function ico(frames) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4)
  const entries = []
  let offset = 6 + frames.length * 16
  for (const { size, data } of frames) {
    const entry = Buffer.alloc(16)
    entry[0] = size === 256 ? 0 : size
    entry[1] = size === 256 ? 0 : size
    entry[2] = 0; entry[3] = 0
    entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(data.length, 8); entry.writeUInt32LE(offset, 12)
    entries.push(entry); offset += data.length
  }
  return Buffer.concat([header, ...entries, ...frames.map(frame => frame.data)])
}

await mkdir(output, { recursive: true })
for (const size of sizes) await writeFile(new URL(`${size}x${size}.png`, output), png(size))
const windowsFrames = [16, 32, 48, 64, 128, 256].map(size => ({ size, data: png(size) }))
await writeFile(new URL('icon.ico', output), ico(windowsFrames))
console.log(`Wrote ${sizes.length} Linux PNG icons and a ${windowsFrames.length}-size Windows ICO to ${output.pathname}`)
