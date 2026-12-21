/* LEVI's mascots, one per theme, drawn as SVG. They share one behaviour: they watch the pointer,
 * blink, fidget, answer a click and fall asleep when nothing happens for a while. */
import { currentTheme, onAppearanceChange, reducedMotion, type ThemeId } from './appearance'

type Character = { name: string; kind: string; art: string; hello: string[]; idle: string[]; poke: string[] }

const eye = (x: number, y: number, size: number, white: string, pupil: string) => `<g class="m-eye" style="transform-origin:${x}px ${y}px"><ellipse cx="${x}" cy="${y}" rx="${size}" ry="${size * 1.12}" fill="${white}" stroke="#121212" stroke-width="3"/><g class="m-pupil"><circle cx="${x}" cy="${y}" r="${size * 0.52}" fill="${pupil}"/><circle cx="${x + size * 0.18}" cy="${y - size * 0.2}" r="${size * 0.17}" fill="#fff"/></g></g>`
const closed = (x: number, y: number, size: number, colour = '#121212') => `<path class="m-closed" d="M${x - size} ${y}q${size} ${size * 0.9} ${size * 2} 0" fill="none" stroke="${colour}" stroke-width="4" stroke-linecap="round"/>`
const mouth = (x: number, y: number, colour = '#121212') => `
  <path class="m-mouth-calm" d="M${x - 9} ${y}q9 8 18 0" fill="none" stroke="${colour}" stroke-width="4" stroke-linecap="round"/>
  <path class="m-mouth-glad" d="M${x - 13} ${y - 3}h26q-2 17-13 17t-13-17Z" fill="#A11B1B" stroke="${colour}" stroke-width="3.5" stroke-linejoin="round"/>`

const characters: Record<ThemeId, Character> = {
  // Frosted Brutal: a block of frosted glass with the Space colour inside.
  b: {
    name: 'Floe', kind: 'the frosted cube',
    hello: ['Hi, I’m Floe. Pick a Space and off we go.', 'Cool to see you again.'],
    idle: ['Every Space keeps its own sign-ins. I checked.', 'I’m see-through. Your Spaces aren’t.', 'Alt+click a link to open it beside the page.'],
    poke: ['Brr! That tickles.', 'Careful, I’m slippery.', 'Ice to meet you!'],
    art: `<defs><linearGradient id="floe-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#B7A6FF" stop-opacity=".75"/></linearGradient></defs>
      <ellipse class="m-shadow" cx="110" cy="188" rx="58" ry="8" fill="#121212" opacity=".22"/>
      <g class="m-spark"><path d="M34 60v16m-8-8h16" stroke="#121212" stroke-width="4" stroke-linecap="round"/></g><g class="m-spark late"><path d="M190 44v14m-7-7h14" stroke="#121212" stroke-width="4" stroke-linecap="round"/></g><circle class="m-spark later" cx="186" cy="112" r="5" fill="var(--c4)" stroke="#121212" stroke-width="3"/>
      <g class="m-body">
        <path class="m-arm left" d="M52 122q-22 4-24 22" fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round"/>
        <path class="m-arm right" d="M168 122q22 4 24 22" fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round"/>
        <path d="M86 176v10m48-10v10" stroke="#121212" stroke-width="8" stroke-linecap="round"/>
        <rect x="56" y="62" width="120" height="120" rx="26" fill="#121212"/>
        <rect x="50" y="56" width="120" height="120" rx="26" fill="var(--space-fill)"/>
        <circle class="m-drift" cx="78" cy="148" r="30" fill="var(--c4)" opacity=".85" clip-path="inset(0 round 20px)"/>
        <rect x="50" y="56" width="120" height="120" rx="26" fill="url(#floe-glass)" stroke="#121212" stroke-width="5"/>
        <path d="M66 88q2-16 18-18" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
        <path d="m150 72 8 8-10 4Z" fill="#fff" stroke="#121212" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="74" cy="134" rx="9" ry="6" fill="#FF7A6B" opacity=".7"/><ellipse cx="146" cy="134" rx="9" ry="6" fill="#FF7A6B" opacity=".7"/>
        ${eye(90, 114, 15, '#fff', '#121212')}${eye(130, 114, 15, '#fff', '#121212')}${closed(90, 116, 13)}${closed(130, 116, 13)}${mouth(110, 141)}
      </g>`,
  },
  // Sticker Lab: a die-cut sticker star with a corner that won't stay down.
  a: {
    name: 'Patch', kind: 'the sticker star',
    hello: ['I’m Patch! Stick with me.', 'Back again? I never left. I’m a sticker.'],
    idle: ['☆ saves a page. The pencil renames it.', 'My corner keeps peeling. Don’t look.', 'Give each Space its own colour. It helps.'],
    poke: ['Hey! No peeling!', 'Boing.', 'That’s my good side.'],
    art: `<ellipse class="m-shadow" cx="112" cy="190" rx="52" ry="7" fill="#121212" opacity=".25"/>
      <rect class="m-spark" x="22" y="46" width="20" height="20" rx="5" fill="var(--c3)" stroke="#121212" stroke-width="3.5" transform="rotate(-14 32 56)"/><circle class="m-spark late" cx="192" cy="60" r="10" fill="var(--c1)" stroke="#121212" stroke-width="3.5"/><path class="m-spark later" d="m186 130 14 5-10 11Z" fill="var(--c2)" stroke="#121212" stroke-width="3.5" stroke-linejoin="round"/>
      <g class="m-body">
        <path d="M92 168v16m36-16v16" stroke="#121212" stroke-width="8" stroke-linecap="round"/>
        <path class="m-arm left" d="M54 116q-20-2-28 14" fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round"/>
        <path class="m-arm right" d="M166 116q20-2 28 14" fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round"/>
        <path d="M110 34l24 34 42-4-10 42 26 34-42 14-16 36-30-20-38 12-2-40-34-26 34-28 0-42 40 10Z" transform="translate(5 5) translate(110 108) scale(.86) translate(-110 -108)" fill="#121212" stroke="#121212" stroke-width="24" stroke-linejoin="round"/>
        <path d="M110 34l24 34 42-4-10 42 26 34-42 14-16 36-30-20-38 12-2-40-34-26 34-28 0-42 40 10Z" transform="translate(110 108) scale(.86) translate(-110 -108)" fill="#fff" stroke="#121212" stroke-width="26" stroke-linejoin="round"/>
        <path d="M110 34l24 34 42-4-10 42 26 34-42 14-16 36-30-20-38 12-2-40-34-26 34-28 0-42 40 10Z" transform="translate(110 108) scale(.86) translate(-110 -108)" fill="var(--space-fill)" stroke="#fff" stroke-width="17" stroke-linejoin="round"/>
        <path d="M110 34l24 34 42-4-10 42 26 34-42 14-16 36-30-20-38 12-2-40-34-26 34-28 0-42 40 10Z" transform="translate(110 108) scale(.82) translate(-110 -108)" fill="var(--space-fill)" stroke="#121212" stroke-width="4" stroke-linejoin="round"/>
        <path class="m-peel" d="M164 70q-16 2-20 14l22 4Z" fill="#FFFDF7" stroke="#121212" stroke-width="3.5" stroke-linejoin="round"/>
        <ellipse cx="76" cy="126" rx="9" ry="6" fill="#FF7A6B" stroke="#121212" stroke-width="2"/><ellipse cx="142" cy="126" rx="9" ry="6" fill="#FF7A6B" stroke="#121212" stroke-width="2"/>
        ${eye(92, 106, 14, '#fff', '#121212')}${eye(126, 106, 14, '#fff', '#121212')}${closed(92, 108, 12)}${closed(126, 108, 12)}${mouth(109, 133)}
      </g>`,
  },
  // Night Glass: an owl that only wakes for you.
  c: {
    name: 'Nox', kind: 'the night owl',
    hello: ['Nox here. The night shift is mine.', 'Good. You brought the dark theme.'],
    idle: ['Two hundred tabs? I’ve seen worse at 3 a.m.', 'I tidy old tabs away. They’re safe in the library.', 'Focus mode is under the leaf button.'],
    poke: ['Hoo did that?', 'I was resting my eyes.', 'Feathers. Mind the feathers.'],
    art: `<defs><radialGradient id="nox-moon"><stop offset="0" stop-color="var(--space-fill)" stop-opacity=".55"/><stop offset="1" stop-color="var(--space-fill)" stop-opacity="0"/></radialGradient></defs>
      <circle class="m-glow" cx="110" cy="102" r="96" fill="url(#nox-moon)"/>
      <path transform="translate(22 -14) rotate(-12 178 46)" d="M168 26a24 24 0 1 0 18 40 20 20 0 0 1-18-40Z" fill="#FFD84D"/>
      <circle class="m-spark" cx="36" cy="46" r="3.500" fill="#F5F1E8"/><circle class="m-spark late" cx="60" cy="24" r="2.500" fill="#F5F1E8"/><circle class="m-spark later" cx="196" cy="112" r="3" fill="#F5F1E8"/><circle class="m-spark late" cx="22" cy="104" r="2.500" fill="var(--space-fill)"/>
      <path d="M26 184h168" stroke="#F5F1E8" stroke-width="6" stroke-linecap="round"/><path d="M168 184q12-8 22-6" stroke="#F5F1E8" stroke-width="4" stroke-linecap="round" fill="none"/>
      <g class="m-body">
        <path d="M60 66 68 34l24 18h36l24-18 8 32q12 18 12 46 0 70-62 70T48 112q0-28 12-46Z" fill="#23232F" stroke="#F5F1E8" stroke-width="4" stroke-linejoin="round"/>
        <path d="M110 104q34 8 34 40 0 34-34 34t-34-34q0-32 34-40Z" fill="var(--space-fill)" opacity=".92"/>
        <path d="M94 132q6 7 12 0m8 0q6 7 12 0m-26 16q6 7 12 0m8 0q6 7 12 0" transform="translate(-4 0)" fill="none" stroke="#121212" stroke-width="3.500" stroke-linecap="round"/>
        <path class="m-arm left" d="M52 108q-18 26-2 58 14-20 12-50Z" fill="#33333F" stroke="#F5F1E8" stroke-width="4" stroke-linejoin="round"/>
        <path class="m-arm right" d="M168 108q18 26 2 58-14-20-12-50Z" fill="#33333F" stroke="#F5F1E8" stroke-width="4" stroke-linejoin="round"/>
        <path d="M94 180v8m8-8v8m16-8v8m8-8v8" stroke="#FFD84D" stroke-width="5" stroke-linecap="round"/>
        ${eye(88, 86, 20, '#FFD84D', '#121212')}${eye(132, 86, 20, '#FFD84D', '#121212')}${closed(88, 88, 16, '#FFD84D')}${closed(132, 88, 16, '#FFD84D')}
        <path class="m-beak" d="M102 100h16l-8 14Z" fill="#FFB067" stroke="#121212" stroke-width="3" stroke-linejoin="round"/>
      </g>`,
  },
  // Night Watch: a raccoon, born with the mask.
  d: {
    name: 'Dusk', kind: 'the rooftop raccoon',
    hello: ['Dusk here. The city is quiet tonight.', 'I was born with the mask. It’s not a costume.'],
    idle: ['Adult and scam sites don’t get past me.', 'I watch the rooftops. You watch your videos.', 'Every hero keeps a separate Space for work.'],
    poke: ['Shh! I’m undercover.', 'Mind the cape.', 'That was my stealth side.'],
    art: `<circle class="m-glow" cx="110" cy="96" r="88" fill="#FFC53D" opacity=".16"/><circle class="m-spark" cx="34" cy="50" r="3.500" fill="#EAF0FF"/><circle class="m-spark late" cx="192" cy="40" r="3" fill="#EAF0FF"/><circle class="m-spark later" cx="198" cy="106" r="2.500" fill="#EAF0FF"/>
      <path d="M20 186h180" stroke="#EAF0FF" stroke-width="6" stroke-linecap="round"/>
      <g class="m-body">
        <path d="M74 112q-28 34-36 72h144q-8-38-36-72Z" fill="var(--space-fill)" stroke="#EAF0FF" stroke-width="4" stroke-linejoin="round"/>
        <path d="M82 126h56q10 30 4 58H78q-6-28 4-58Z" fill="#55618C" stroke="#EAF0FF" stroke-width="4" stroke-linejoin="round"/>
        <path class="m-arm left" d="M80 140q-16 8-14 28" fill="none" stroke="#EAF0FF" stroke-width="7" stroke-linecap="round"/><path class="m-arm right" d="M140 140q16 8 14 28" fill="none" stroke="#EAF0FF" stroke-width="7" stroke-linecap="round"/>
        <path d="M62 62 58 30l28 14h48l28-14-4 32q12 20 4 40-14 30-52 30t-52-30q-8-20 4-40Z" fill="#7C89B8" stroke="#EAF0FF" stroke-width="4" stroke-linejoin="round"/>
        <path d="M58 84q24-22 52-6 28-16 52 6-4 26-26 26-16 0-26-12-10 12-26 12-22 0-26-26Z" fill="#131A33"/>
        <path d="M110 104q16 4 18 16-8 10-18 10t-18-10q2-12 18-16Z" fill="#EAF0FF"/><ellipse cx="110" cy="107" rx="7" ry="5" fill="#131A33"/>
        <path d="m96 136 14 8 14-8-2 16-12-4-12 4Z" fill="#FFC53D" stroke="#131A33" stroke-width="3" stroke-linejoin="round"/>
        ${eye(87, 88, 12, '#FFE3A0', '#131A33')}${eye(133, 88, 12, '#FFE3A0', '#131A33')}${closed(87, 90, 10, '#FFE3A0')}${closed(133, 90, 10, '#FFE3A0')}${mouth(110, 119, '#131A33')}
      </g>`,
  },
  // Last Dawn: a repair robot that outlived the repair shop.
  e: {
    name: 'Rivet', kind: 'the last robot',
    hello: ['Rivet online. 1 human found.', 'Good morning. The internet survived.'],
    idle: ['Your tabs are backed up. So is my left arm.', 'Forecast: ash, then bookmarks.', 'I keep the logins locked. Old habit.'],
    poke: ['Ow. That panel is load-bearing.', 'Rebooting… just kidding.', 'Please do not shake the last robot.'],
    art: `<circle class="m-glow" cx="110" cy="100" r="88" fill="#FF6B35" opacity=".18"/><rect class="m-spark" x="30" y="46" width="7" height="7" fill="#FFB27A"/><rect class="m-spark late" x="190" y="60" width="6" height="6" fill="#FFB27A"/><rect class="m-spark later" x="196" y="122" width="7" height="7" fill="#FFC53D"/>
      <ellipse class="m-shadow" cx="110" cy="190" rx="58" ry="7" fill="#000" opacity=".4"/>
      <g class="m-body">
        <path d="M110 46V26" stroke="#FBEDE0" stroke-width="5" stroke-linecap="round"/><circle cx="110" cy="22" r="7" fill="#FF6B35" stroke="#FBEDE0" stroke-width="3"/>
        <path d="M90 170v14m40-14v14" stroke="#FBEDE0" stroke-width="10" stroke-linecap="round"/>
        <path class="m-arm left" d="M52 122q-20 4-20 26" fill="none" stroke="#FBEDE0" stroke-width="7" stroke-linecap="round"/><path class="m-arm right" d="M168 122q20 4 20 26" fill="none" stroke="#FBEDE0" stroke-width="7" stroke-linecap="round"/>
        <rect x="52" y="46" width="116" height="80" rx="10" fill="var(--space-fill)" stroke="#FBEDE0" stroke-width="4"/><rect x="66" y="60" width="88" height="54" rx="6" fill="#1B110E"/>
        <rect x="66" y="130" width="88" height="42" rx="6" fill="#8A5A44" stroke="#FBEDE0" stroke-width="4"/><path d="M72 160l14-24h14l-14 24Zm28 0 14-24h14l-14 24Zm28 0 12-22h10v4l-10 18Z" fill="#FFC53D"/>
        <path d="m146 46 10 12-8 8 8 8" fill="none" stroke="#1B110E" stroke-width="3.500"/><circle cx="59" cy="53" r="2.500" fill="#1B110E"/><circle cx="59" cy="119" r="2.500" fill="#1B110E"/><circle cx="161" cy="119" r="2.500" fill="#1B110E"/>
        ${eye(91, 82, 12, '#FFC53D', '#1B110E')}${eye(129, 82, 12, '#FF8A4C', '#1B110E')}${closed(91, 84, 10, '#FFC53D')}${closed(129, 84, 10, '#FF8A4C')}${mouth(110, 101, '#FFC53D')}
      </g>`,
  },
  // Neon Arcade: a small cabinet that wants one more round.
  f: {
    name: 'Coin', kind: 'the arcade cabinet',
    hello: ['Player one, welcome back!', 'Insert tab to continue.'],
    idle: ['High score: 94 open tabs. Yours.', 'Right-click, draw left: that’s a combo. It goes back.', 'New skin, same lives.'],
    poke: ['+100!', 'Combo!', 'Hey, that’s the reset button.'],
    art: `<circle class="m-glow" cx="110" cy="100" r="90" fill="#FF4FD8" opacity=".18"/><path class="m-spark" d="M30 56h8v-8h8v8h8v8h-8v8h-8v-8h-8Z" fill="#6FF3FF"/><path class="m-spark late" d="M180 40h6v-6h6v6h6v6h-6v6h-6v-6h-6Z" fill="#FFE14D"/><rect class="m-spark later" x="192" y="118" width="9" height="9" fill="#FF4FD8"/>
      <ellipse class="m-shadow" cx="110" cy="192" rx="56" ry="6" fill="#000" opacity=".4"/>
      <g class="m-body">
        <path class="m-arm left" d="M58 124q-22 2-24 22" fill="none" stroke="#6FF3FF" stroke-width="7" stroke-linecap="round"/><path class="m-arm right" d="M162 124q22 2 24 22" fill="none" stroke="#6FF3FF" stroke-width="7" stroke-linecap="round"/>
        <path d="M60 34h100l6 26-8 56 12 22v48H50v-48l12-22-8-56Z" fill="var(--space-fill)" stroke="#6FF3FF" stroke-width="4" stroke-linejoin="round"/>
        <path d="M66 40h88l3 14H63Z" fill="#FF4FD8"/><path d="M84 47h6m8 0h6m8 0h6m8 0h6" stroke="#FFE14D" stroke-width="5"/>
        <rect x="66" y="62" width="88" height="56" rx="6" fill="#160B2E" stroke="#121212" stroke-width="3"/>
        <path d="M56 138h108" stroke="#121212" stroke-width="3"/><path d="M82 138v-12" stroke="#121212" stroke-width="5"/><circle cx="82" cy="124" r="7" fill="#FF4FD8" stroke="#121212" stroke-width="3"/><circle cx="122" cy="130" r="5" fill="#FFE14D" stroke="#121212" stroke-width="2.500"/><circle cx="140" cy="130" r="5" fill="#6FF3FF" stroke="#121212" stroke-width="2.500"/>
        <rect x="94" y="150" width="32" height="24" rx="4" fill="#160B2E"/><path d="M110 156v12" stroke="#FFE14D" stroke-width="4" stroke-linecap="round"/>
        ${eye(92, 84, 11, '#6FF3FF', '#160B2E')}${eye(128, 84, 11, '#6FF3FF', '#160B2E')}${closed(92, 86, 9, '#6FF3FF')}${closed(128, 86, 9, '#6FF3FF')}${mouth(110, 102, '#FFE14D')}
      </g>`,
  },
}

const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]

/** A small window with the theme's mascot living in it. `card: false` gives only the figure. */
export function createMascot({ card = true, greet = true } = {}) {
  const element = document.createElement('section')
  element.className = `mascot${card ? ' mascot-card glass' : ''}`
  element.setAttribute('aria-label', 'LEVI mascot')
  element.innerHTML = `${card ? '<header><i aria-hidden="true"></i><strong></strong><span class="mascot-state"></span></header>' : ''}
    <div class="mascot-stage"><button type="button" class="mascot-figure"></button><span class="mascot-nap" aria-hidden="true"><b>z</b><b>z</b><b>z</b></span></div>
    ${card ? '<p class="mascot-says" role="status"></p>' : ''}`
  const figure = element.querySelector<HTMLButtonElement>('.mascot-figure')!
  const says = element.querySelector<HTMLElement>('.mascot-says')
  let who = characters[currentTheme()], drawn: ThemeId | null = null
  let moodTimer = 0, blinkTimer = 0, idleTimer = 0, quietSince = Date.now()

  function state(text: string) { const label = element.querySelector('.mascot-state'); if (label && label.textContent !== text) label.textContent = text }
  function say(text: string) {
    if (!says) return
    says.textContent = text
    says.classList.remove('is-new'); void says.offsetWidth; says.classList.add('is-new')
  }
  function mood(name: string, ms = 0) {
    window.clearTimeout(moodTimer)
    element.dataset.mood = name
    state(name === 'nap' ? 'Napping' : name === 'watch' ? 'Curious' : name === 'idle' ? 'Awake' : 'Happy')
    if (ms) moodTimer = window.setTimeout(() => mood('idle'), ms)
  }
  function draw() {
    const theme = currentTheme()
    if (theme === drawn) return
    const first = drawn === null
    drawn = theme; who = characters[theme]
    element.dataset.look = theme
    figure.innerHTML = `<svg viewBox="0 0 220 200" aria-hidden="true">${who.art}</svg>`
    figure.setAttribute('aria-label', `${who.name}, ${who.kind}. Say hello.`); figure.title = who.name
    const name = element.querySelector('header strong')
    if (name) name.textContent = who.name
    element.classList.remove('is-arriving'); void element.offsetWidth; element.classList.add('is-arriving')
    if (greet || !first) say(first ? any(who.hello) : `${who.name} is on duty now.`)
    mood(first ? 'wave' : 'glad', 1800)
  }
  function look(x: number, y: number) {
    const box = figure.getBoundingClientRect()
    if (!box.width) return
    const dx = x - (box.left + box.width / 2), dy = y - (box.top + box.height * 0.5), far = Math.hypot(dx, dy) || 1
    const reach = Math.min(1, far / 160)
    figure.style.setProperty('--look-x', `${(dx / far * reach * 6).toFixed(1)}px`)
    figure.style.setProperty('--look-y', `${(dy / far * reach * 5).toFixed(1)}px`)
    figure.style.setProperty('--lean', `${(dx / far * reach * 4).toFixed(1)}deg`)
  }
  function wake() {
    quietSince = Date.now()
    if (element.dataset.mood !== 'nap') return
    say(any(['Huh? I’m up, I’m up.', 'Just resting my eyes.', 'You’re back!'])); mood('glad', 1500)
  }
  const alive = () => element.isConnected || Date.now() - born < 5000
  const born = Date.now()
  let frame = 0
  function follow(event: PointerEvent) {
    if (!alive()) { stop(); return }
    wake()
    if (!reducedMotion()) frame ||= requestAnimationFrame(() => { frame = 0; look(event.clientX, event.clientY) })
  }
  function blink() {
    blinkTimer = window.setTimeout(() => {
      if (!alive()) { stop(); return }
      if (!document.hidden && element.dataset.mood !== 'nap' && !reducedMotion()) { element.classList.add('is-blinking'); window.setTimeout(() => element.classList.remove('is-blinking'), 130) }
      blink()
    }, 2200 + Math.random() * 3600)
  }
  function fidget() {
    idleTimer = window.setTimeout(() => {
      if (!alive()) { stop(); return }
      if (!document.hidden) {
        if (Date.now() - quietSince > 60_000) { if (element.dataset.mood !== 'nap') { mood('nap'); say('Zzz…') } }
        else if (element.dataset.mood === 'idle') {
          if (Math.random() < 0.5 && greet) say(any(who.idle))
          mood(any(['wave', 'hop', 'peek']), 1400)
        }
      }
      fidget()
    }, 9000 + Math.random() * 7000)
  }
  function stop() {
    window.clearTimeout(blinkTimer); window.clearTimeout(idleTimer); window.clearTimeout(moodTimer)
    window.removeEventListener('pointermove', follow); window.removeEventListener('keydown', wake)
  }

  let tip = 0
  const tips = [
    'Open Tools while browsing to save a tab snapshot.',
    'Use Tab Islands to group tabs by website.',
    'Try Focus Mode for 25 quiet minutes.',
    'Use LEVI Connect to show a link as a QR code.',
    'Check Pulse to find tabs using the most memory.',
  ]
  figure.addEventListener('click', () => {
    quietSince = Date.now()
    say(card ? tips[tip++ % tips.length] : any(who.poke))
    mood('jump', 900)
  })
  window.addEventListener('pointermove', follow); window.addEventListener('keydown', wake)
  onAppearanceChange(draw)
  draw(); blink(); fidget()

  return {
    element, say,
    /** Looks at something on the page and remarks on it. */
    notice(target: HTMLElement, text: string) {
      quietSince = Date.now()
      const box = target.getBoundingClientRect()
      look(box.left + box.width / 2, box.top + box.height / 2); mood('watch', 2200); say(text)
    },
    cheer(text: string) { quietSince = Date.now(); say(text); mood('jump', 900) },
  }
}
