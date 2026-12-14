/* The pictures behind the skins that have one. Drawn here from scratch, so nothing is borrowed from
 * a film or a comic. Each fills 1200 × 700 and is anchored to the bottom of the window. */
import type { ThemeId } from './appearance'

/** The same "random" numbers every time, so the picture never changes between windows. */
function numbers(seed: number) {
  let state = seed
  return (from: number, to: number) => { state = (state * 16807) % 2147483647; return from + (state / 2147483647) * (to - from) }
}

type City = { seed: number; low: number; high: number; fill: string; window?: string; lit?: number; broken?: boolean }
function city({ seed, low, high, fill, window, lit = 0, broken = false }: City) {
  const pick = numbers(seed), shapes: string[] = [], lights: string[] = []
  for (let x = -10; x < 1210;) {
    const width = Math.round(pick(46, 104)), top = Math.round(700 - pick(low, high))
    const roof = broken
      ? `L${x} ${top + pick(10, 44)}L${x + width * 0.3} ${top + pick(0, 16)}L${x + width * 0.46} ${top + pick(30, 62)}L${x + width * 0.7} ${top}L${x + width} ${top + pick(18, 54)}`
      : pick(0, 1) > 0.6 ? `L${x} ${top}H${x + width * 0.35}V${top - 18}H${x + width * 0.65}V${top}H${x + width}` : `L${x} ${top}H${x + width}`
    shapes.push(`M${x} 700${roof}V700Z`)
    if (window) for (let y = top + (broken ? 76 : 18); y < 690; y += 20) for (let at = x + 9; at < x + width - 12; at += 15) if (pick(0, 1) < lit) lights.push(`M${at} ${y}h6v8h-6z`)
    x += width + (broken ? Math.round(pick(0, 16)) : 0)
  }
  return `<path d="${shapes.join('')}" fill="${fill}"/>${window ? `<path d="${lights.join('')}" fill="${window}"/>` : ''}`
}
function specks(seed: number, count: number, colour: string, bottom = 420) {
  const pick = numbers(seed)
  return Array.from({ length: count }, () => `<rect x="${Math.round(pick(0, 1200))}" y="${Math.round(pick(0, bottom))}" width="3" height="3" fill="${colour}" opacity="${pick(0.3, 0.9).toFixed(2)}"/>`).join('')
}

const draw = (inside: string) => `<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice" focusable="false">${inside}</svg>`
export const scenes: Partial<Record<ThemeId, () => string>> = {
  // A sleeping city, one searchlight, and somebody on a roof who looks after it.
  d: () => draw(`<defs><linearGradient id="nw-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1020"/><stop offset="1" stop-color="#26356B"/></linearGradient><linearGradient id="nw-beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FFC53D" stop-opacity=".5"/><stop offset="1" stop-color="#FFC53D" stop-opacity="0"/></linearGradient></defs>
    <path d="M0 0h1200v700H0z" fill="url(#nw-sky)"/>${specks(11, 70, '#EAF0FF')}
    <circle cx="930" cy="190" r="120" fill="#FFC53D" opacity=".1"/><circle cx="930" cy="190" r="82" fill="#FFE3A0"/><circle cx="905" cy="168" r="15" fill="#F2C970"/><circle cx="952" cy="214" r="22" fill="#F2C970"/>
    <path class="scene-beam" d="M318 520 120-40h230Z" fill="url(#nw-beam)"/>
    ${city({ seed: 5, low: 210, high: 340, fill: '#1A2550' })}${city({ seed: 23, low: 90, high: 240, fill: '#0D142C', window: '#FFC53D', lit: 0.13 })}
    <path d="M1010 410h170v290h-170z" fill="#090E20"/><path d="M1078 410c-4-30 0-52 12-62a13 13 0 1 1 18 0c12 10 14 26 13 40 14 8 26 18 37 22-20 6-62 6-80 0Z" fill="#090E20"/><path d="M1094 338h12" stroke="#FFC53D" stroke-width="4" stroke-linecap="round"/>`),
  // The morning after the end of the world: a huge sun, broken towers, falling embers.
  e: () => draw(`<defs><linearGradient id="ld-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17100E"/><stop offset=".6" stop-color="#5A1F14"/><stop offset="1" stop-color="#C2410C"/></linearGradient><pattern id="ld-tape" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="skewX(-35)"><path d="M0 0h28v56H0z" fill="#FFC53D"/></pattern></defs>
    <path d="M0 0h1200v700H0z" fill="url(#ld-sky)"/><circle cx="600" cy="520" r="270" fill="#FF6B35" opacity=".2"/><circle cx="600" cy="520" r="200" fill="#FF8A4C"/>
    <path d="M140 60 300 176M860 40l120 88M1010 190l70 52" stroke="#FFB27A" stroke-width="5" stroke-linecap="round" opacity=".7"/><circle cx="300" cy="176" r="9" fill="#FFE3C2"/><circle cx="980" cy="128" r="8" fill="#FFE3C2"/><circle cx="1080" cy="242" r="6" fill="#FFE3C2"/>
    <g class="scene-embers">${specks(41, 60, '#FFB27A', 640)}</g>
    ${city({ seed: 77, low: 190, high: 330, fill: '#4A1C14', broken: true })}${city({ seed: 31, low: 80, high: 230, fill: '#1B110E', window: '#FF6B35', lit: 0.04, broken: true })}
    <path d="M0 672h1200v28H0z" fill="#17100E"/><path d="M0 678h1200v22H0z" fill="url(#ld-tape)"/>`),
  // A coin-op sunset.
  f: () => {
    let grid = ''
    for (let x = -1200; x <= 2400; x += 120) grid += `M600 470 ${x} 700`
    for (let i = 0; i < 9; i++) grid += `M0 ${Math.round(470 + 230 * (i / 8) ** 2)}h1200`
    const bars = Array.from({ length: 6 }, (_, i) => `<path d="M380 ${330 + i * 25}h440v${4 + i * 2}H380z" fill="#2A1253"/>`).join('')
    return draw(`<defs><linearGradient id="na-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120A24"/><stop offset="1" stop-color="#3B1670"/></linearGradient><linearGradient id="na-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE14D"/><stop offset="1" stop-color="#FF4FD8"/></linearGradient></defs>
      <path d="M0 0h1200v700H0z" fill="url(#na-sky)"/>${specks(9, 80, '#6FF3FF')}<circle cx="600" cy="330" r="170" fill="url(#na-sun)"/>${bars}
      <path d="M0 470 130 380l90 50 120-100 130 140ZM1200 470l-110-110-90 60-130-70-110 120Z" fill="#1E0E3D" stroke="#FF4FD8" stroke-width="3"/><path d="M0 470h1200v230H0z" fill="#160B2E"/><path d="${grid}" stroke="#6FF3FF" stroke-width="2" opacity=".55"/>`)
  },
}
