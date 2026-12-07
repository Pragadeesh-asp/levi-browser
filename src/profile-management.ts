import { invoke } from '@tauri-apps/api/core'
import { applySpaceColour, spacePalette, swatchPicker } from './appearance'

export interface BrowserProfile { id: string; name: string; avatar: string; accent: string; createdAt: string }

/** Add or edit a Space: name, initial and colour. `onOpenChange` lets the toolbar hide the
 *  page while the dialog is open, since websites are drawn above the toolbar's own surface. */
export function createProfileDialog(currentProfileId: string | null, onCreated: (id: string) => void, onOpenChange?: (open: boolean) => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'profile-dialog'
  dialog.innerHTML = `<form method="dialog" class="profile-dialog-card">
    <header><div><span class="eyebrow">Browser Spaces</span><h2 id="profile-dialog-title">Add Space</h2></div><button type="button" class="dialog-close lift" aria-label="Close">×</button></header>
    <div class="space-preview"><span class="space-preview-av" aria-hidden="true">L</span><span><strong class="space-preview-name">New Space</strong><small>Own sign-ins, cookies and history</small></span></div>
    <label>Space name<input name="name" maxlength="40" required autocomplete="off" /></label>
    <label>Initial<input name="avatar" maxlength="3" value="L" required autocomplete="off" /></label>
    <fieldset><legend>Colour</legend><div data-swatches></div></fieldset>
    <p class="profile-dialog-error" role="alert"></p>
    <footer><button type="button" class="neo-btn lift" data-cancel>Cancel</button><button type="submit" class="neo-btn primary lift" data-save>Create Space</button></footer>
  </form>`
  document.body.append(dialog)
  const form = dialog.querySelector<HTMLFormElement>('form')!
  const name = form.elements.namedItem('name') as HTMLInputElement
  const avatar = form.elements.namedItem('avatar') as HTMLInputElement
  const error = dialog.querySelector<HTMLElement>('.profile-dialog-error')!
  const preview = dialog.querySelector<HTMLElement>('.space-preview')!
  let editingId: string | null = null
  let accent = spacePalette[0]
  const picker = swatchPicker(() => accent, value => { accent = value; paintPreview() })
  dialog.querySelector('[data-swatches]')!.append(picker.element)

  function paintPreview() {
    applySpaceColour(accent, preview)
    preview.querySelector('.space-preview-av')!.textContent = avatar.value.trim() || '?'
    preview.querySelector('.space-preview-name')!.textContent = name.value.trim() || 'New Space'
  }
  name.addEventListener('input', paintPreview)
  avatar.addEventListener('input', paintPreview)

  const close = () => dialog.close()
  dialog.querySelector('[data-cancel]')!.addEventListener('click', close)
  dialog.querySelector('.dialog-close')!.addEventListener('click', close)
  dialog.addEventListener('click', event => { if (event.target === dialog) close() })
  dialog.addEventListener('close', () => onOpenChange?.(false))
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = dialog.querySelector<HTMLButtonElement>('[data-save]')!
    submit.disabled = true; error.textContent = ''
    try {
      if (editingId) {
        await invoke('update_profile', { currentProfileId, profileId: editingId, name: name.value, avatar: avatar.value, accent })
      } else {
        const profile = await invoke<BrowserProfile>('create_profile', { currentProfileId, name: name.value, avatar: avatar.value, accent })
        onCreated(profile.id)
      }
      dialog.close()
      window.dispatchEvent(new CustomEvent('levi:profiles-changed'))
    } catch (cause) { error.textContent = String(cause) }
    finally { submit.disabled = false }
  })

  return {
    /** `taken` lets a new Space start on a colour no other Space uses yet. */
    open(profile?: BrowserProfile, taken: string[] = []) {
      editingId = profile?.id ?? null
      name.value = profile?.name ?? ''
      avatar.value = profile?.avatar ?? 'L'
      const used = new Set(taken.map(colour => colour.toUpperCase()))
      accent = profile?.accent.toUpperCase() ?? spacePalette.find(colour => !used.has(colour)) ?? spacePalette[0]
      error.textContent = ''
      dialog.querySelector('#profile-dialog-title')!.textContent = profile ? 'Edit Space' : 'Add Space'
      dialog.querySelector<HTMLButtonElement>('[data-save]')!.textContent = profile ? 'Save changes' : 'Create Space'
      picker.refresh(); paintPreview()
      onOpenChange?.(true)
      dialog.showModal()
      name.focus()
    },
  }
}
