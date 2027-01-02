/* The floating AI button and the mini chat it opens, in one small view above the page. */
import { applySpaceColour } from './appearance'
import { mountChat } from './ai-chat'
import { icon } from './icons'
import { invoke, listen } from './runtime'
import './page-ai.css'

const profileId = new URLSearchParams(location.search).get('profile') ?? ''
const button = document.querySelector<HTMLButtonElement>('#ai-button')!
const panel = document.querySelector<HTMLElement>('#ai-panel')!
button.innerHTML = icon('ai')
const chat = mountChat(panel, profileId, 'mini')

/** Moves the whole view with the pointer. The main process follows the cursor, since this view moves under it. */
function draggable(handle: HTMLElement, click?: () => void) {
  handle.addEventListener('pointerdown', event => {
    const pressed = (event.target as Element).closest('button')
    if (event.button !== 0 || (pressed && pressed !== handle)) return
    const from = { x: event.screenX, y: event.screenY }
    let moved = false
    handle.setPointerCapture(event.pointerId)
    void invoke('ai_drag', { profileId, phase: 'start' })
    const move = (next: PointerEvent) => {
      if (!moved && Math.hypot(next.screenX - from.x, next.screenY - from.y) < 5) return
      moved = true; handle.classList.add('is-dragging')
      void invoke('ai_drag', { profileId, phase: 'move' })
    }
    const end = (last: PointerEvent) => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end)
      handle.classList.remove('is-dragging')
      void invoke('ai_drag', { profileId, phase: moved ? 'end' : 'cancel' })
      if (!moved && last.type === 'pointerup') click?.()
    }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end)
  })
}
const open = () => void invoke('ai_mini', { profileId, open: true })
draggable(button, open)
// Enter and Space arrive as a click without a pointer.
button.addEventListener('click', event => { if (event.detail === 0) open() })
draggable(panel.querySelector<HTMLElement>('.ai-head')!)

async function colour() {
  const profiles = await invoke<{ id: string; accent: string }[]>('list_profiles', { currentProfileId: profileId }).catch(() => [])
  const own = profiles.find(profile => profile.id === profileId)
  if (own) applySpaceColour(own.accent)
}
void listen('browser:profiles-changed', () => void colour())
void listen<{ open: boolean; chatId: string | null }>('ai:mini', event => {
  button.hidden = event.payload.open; panel.hidden = !event.payload.open
  if (event.payload.open) void chat.start(event.payload.chatId)
  else chat.resetScreen()
})
void colour()
