import { invoke } from './runtime'
import { applySpaceColour, spacePalette, swatchPicker } from './appearance'

export interface BrowserProfile { id: string; name: string; avatar: string; accent: string; createdAt: string; open?: boolean }

/** Add or edit a Space: name, initial and colour. `onOpenChange` lets the toolbar hide the
 *  page while the dialog is open, since websites are drawn above the toolbar's own surface. */
export function createProfileDialog(currentProfileId: string | null, onCreated: (id: string) => void, onOpenChange?: (open: boolean) => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'profile-dialog'
  dialog.innerHTML = `<form method="dialog" class="profile-dialog-card">
    <header><div><span class="eyebrow">Browser Spaces</span><h2 id="profile-dialog-title">Add Space</h2></div><button type="button" class="dialog-close lift" aria-label="Close">×</button></header>
    <section data-edit-step>
      <div class="space-preview"><span class="space-preview-av" aria-hidden="true">L</span><span><strong class="space-preview-name">New Space</strong><small>Own sign-ins, cookies and history</small></span></div>
      <label>Space name<input name="name" maxlength="40" required autocomplete="off" /></label>
      <label>Initial<input name="avatar" maxlength="3" value="L" required autocomplete="off" /></label>
      <fieldset><legend>Colour</legend><div data-swatches></div></fieldset>
      <fieldset class="space-storage" data-storage hidden><legend>Stored on this device</legend><div><code data-path></code><button type="button" class="neo-btn lift" data-open-folder>Open folder</button></div></fieldset>
    </section>
    <section class="profile-delete-step" data-delete-intro hidden>
      <div class="delete-mark" aria-hidden="true">!</div><h3 data-delete-title>Delete this Space?</h3>
      <p>LEVI will close this Space and remove its sign-ins, cookies, browsing history, saved tabs, bookmarks, passwords, AI chats, downloads list and site settings.</p>
      <p class="delete-note">You can move LEVI’s saved information to another Space, or erase it. Website storage and Google/video sign-ins held by Chromium or Edge are always cleared when this Space is deleted.</p>
    </section>
    <section class="profile-delete-step" data-delete-choice hidden>
      <h3>What should happen to its information?</h3>
      <label class="delete-choice"><input type="radio" name="delete-mode" value="transfer"><span><strong>Move saved information</strong><small>Merge LEVI bookmarks, history, passwords, tabs, downloads list, AI chats and site settings into another Space. Cookies are copied too.</small></span></label>
      <label class="delete-choice"><input type="radio" name="delete-mode" value="erase"><span><strong>Erase all Space information</strong><small>Remove the profile’s LEVI data, Chromium site data, Edge sign-ins and tracked downloads still inside LEVI’s current download folder.</small></span></label>
      <label data-destination-wrap hidden>Move into<select data-destination aria-label="Destination Space"></select></label>
      <p class="delete-note" data-delete-note>Chromium website storage cannot be merged safely, so it will be cleared.</p>
    </section>
    <p class="profile-dialog-error" role="alert"></p>
    <footer><button type="button" class="neo-btn danger lift" data-delete hidden>Delete Space</button><button type="button" class="neo-btn lift" data-back hidden>Back</button><button type="button" class="neo-btn lift" data-close-window hidden>Close its window</button><button type="button" class="neo-btn lift" data-cancel>Cancel</button><button type="submit" class="neo-btn primary lift" data-save>Create Space</button><button type="button" class="neo-btn danger lift" data-delete-continue hidden>Continue</button><button type="button" class="neo-btn danger lift" data-delete-confirm hidden disabled>Delete Space</button></footer>
  </form>`
  document.body.append(dialog)
  const form = dialog.querySelector<HTMLFormElement>('form')!
  const name = form.elements.namedItem('name') as HTMLInputElement
  const avatar = form.elements.namedItem('avatar') as HTMLInputElement
  const error = dialog.querySelector<HTMLElement>('.profile-dialog-error')!
  const preview = dialog.querySelector<HTMLElement>('.space-preview')!
  let editingId: string | null = null
  let editingName = ''
  let step: 'edit' | 'intro' | 'choice' = 'edit'
  let availableProfiles: BrowserProfile[] = []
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

  const storage = dialog.querySelector<HTMLElement>('[data-storage]')!
  const storagePath = dialog.querySelector<HTMLElement>('[data-path]')!
  dialog.querySelector('[data-open-folder]')!.addEventListener('click', async () => {
    try { const problem = await invoke<string>('profile_open_folder', { profileId: editingId }); if (problem) error.textContent = problem }
    catch (cause) { error.textContent = String(cause) }
  })

  let deleting = false
  const close = () => { if (!deleting) dialog.close() }
  dialog.addEventListener('cancel', event => { if (deleting) event.preventDefault() })
  const editStep = dialog.querySelector<HTMLElement>('[data-edit-step]')!
  const introStep = dialog.querySelector<HTMLElement>('[data-delete-intro]')!
  const choiceStep = dialog.querySelector<HTMLElement>('[data-delete-choice]')!
  const backButton = dialog.querySelector<HTMLButtonElement>('[data-back]')!
  const deleteButton = dialog.querySelector<HTMLButtonElement>('[data-delete]')!
  const continueButton = dialog.querySelector<HTMLButtonElement>('[data-delete-continue]')!
  const confirmButton = dialog.querySelector<HTMLButtonElement>('[data-delete-confirm]')!
  const destination = dialog.querySelector<HTMLSelectElement>('[data-destination]')!
  const destinationWrap = dialog.querySelector<HTMLElement>('[data-destination-wrap]')!
  const deleteNote = dialog.querySelector<HTMLElement>('[data-delete-note]')!
  const cancelButton = dialog.querySelector<HTMLButtonElement>('[data-cancel]')!
  const saveButton = dialog.querySelector<HTMLButtonElement>('[data-save]')!
  const closeButton = dialog.querySelector<HTMLButtonElement>('.dialog-close')!
  const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[name="delete-mode"]')]
  function showStep(next: 'edit' | 'intro' | 'choice') {
    step = next
    editStep.hidden = next !== 'edit'; introStep.hidden = next !== 'intro'; choiceStep.hidden = next !== 'choice'
    deleteButton.hidden = next !== 'edit' || currentProfileId !== null || !editingId || availableProfiles.length < 2
    backButton.hidden = next === 'edit'
    continueButton.hidden = next !== 'intro'
    confirmButton.hidden = next !== 'choice'
    cancelButton.hidden = next !== 'edit'
    saveButton.hidden = next !== 'edit'
    closeButton.hidden = next !== 'edit'
    closeWindow.hidden = next !== 'edit' || currentProfileId !== null || !availableProfiles.some(item => item.id === editingId && item.open)
    const title = dialog.querySelector<HTMLElement>('#profile-dialog-title')!
    title.textContent = next === 'edit' ? (editingId ? 'Space settings' : 'Add Space') : next === 'intro' ? 'Before you delete' : 'Choose what to keep'
  }
  function updateDeleteChoice() {
    const mode = radios.find(input => input.checked)?.value
    destinationWrap.hidden = mode !== 'transfer'
    confirmButton.disabled = !mode || (mode === 'transfer' && !destination.value)
    confirmButton.textContent = mode === 'transfer' ? 'Delete and move data' : 'Delete Space and erase data'
    deleteNote.textContent = mode === 'transfer'
      ? 'Chromium website storage such as local storage and IndexedDB cannot be merged safely, so it is cleared. The destination Space’s password lock protects the moved logins.'
      : mode === 'erase'
        ? 'Chromium website storage, cookies and Edge sign-ins are erased. Downloaded files outside LEVI’s current download folder remain on disk.'
        : 'Chromium website storage cannot be merged safely, so it will be cleared. Downloaded files outside LEVI’s current download folder remain on disk.'
  }
  deleteButton.addEventListener('click', () => {
    if (!editingId || availableProfiles.length < 2) return
    dialog.querySelector('[data-delete-title]')!.textContent = `Delete ${editingName}?`
    showStep('intro')
  })
  continueButton.addEventListener('click', () => showStep('choice'))
  backButton.addEventListener('click', () => showStep(step === 'choice' ? 'intro' : 'edit'))
  radios.forEach(input => input.addEventListener('change', updateDeleteChoice))
  dialog.querySelector('[data-delete-confirm]')!.addEventListener('click', async () => {
    if (!editingId || deleting) return
    const mode = radios.find(input => input.checked)?.value
    if (mode !== 'transfer' && mode !== 'erase') return
    confirmButton.disabled = true; error.textContent = ''
    confirmButton.textContent = mode === 'transfer' ? 'Moving information…' : 'Deleting Space…'
    deleting = true
    for (const control of [backButton, destination, ...radios]) control.disabled = true
    try {
      const result = await invoke<{ downloadsRemoved: number; transferred: boolean }>('delete_profile', { profileId: editingId, mode, targetProfileId: mode === 'transfer' ? destination.value : null })
      dialog.close()
      window.dispatchEvent(new CustomEvent('levi:profiles-changed'))
      window.dispatchEvent(new CustomEvent('levi:space-deleted', { detail: result }))
    } catch (cause) { error.textContent = String(cause); updateDeleteChoice() }
    finally {
      deleting = false
      for (const control of [backButton, destination, ...radios]) control.disabled = false
    }
  })
  const closeWindow = dialog.querySelector<HTMLButtonElement>('[data-close-window]')!
  closeWindow.addEventListener('click', async () => {
    try { await invoke('close_profile', { profileId: editingId }); close(); window.setTimeout(() => window.dispatchEvent(new CustomEvent('levi:profiles-changed')), 600) }
    catch (cause) { error.textContent = String(cause) }
  })
  dialog.querySelector('[data-cancel]')!.addEventListener('click', close)
  closeButton.addEventListener('click', close)
  dialog.addEventListener('click', event => { if (event.target === dialog) close() })
  dialog.addEventListener('close', () => onOpenChange?.(false))
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (step !== 'edit') return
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
    open(profile?: BrowserProfile, taken: string[] = [], choices: BrowserProfile[] = []) {
      editingId = profile?.id ?? null
      editingName = profile?.name ?? ''
      availableProfiles = choices
      name.value = profile?.name ?? ''
      avatar.value = profile?.avatar ?? 'L'
      const used = new Set(taken.map(colour => colour.toUpperCase()))
      accent = profile?.accent.toUpperCase() ?? spacePalette.find(colour => !used.has(colour)) ?? spacePalette[0]
      error.textContent = ''
      saveButton.textContent = profile ? 'Save changes' : 'Create Space'
      radios.forEach(input => { input.checked = false })
      destination.replaceChildren(...choices.filter(item => item.id !== profile?.id).map(item => new Option(item.name, item.id)))
      updateDeleteChoice()
      showStep('edit')
      picker.refresh(); paintPreview()
      storage.hidden = true
      if (profile) void invoke<string>('profile_directory', { profileId: profile.id }).then(path => {
        if (editingId !== profile.id) return
        storagePath.textContent = path; storagePath.title = path; storage.hidden = false
      }).catch(() => undefined)
      onOpenChange?.(true)
      dialog.showModal()
      if (profile) dialog.querySelector('#profile-dialog-title')!.textContent = 'Space settings'
      name.focus()
    },
  }
}
