/** One small dialog for anything that has a name and an address: bookmarks and side panel sites. */
export type AddressDialog = ReturnType<typeof createAddressDialog>
type Entry = {
  heading: string
  eyebrow: string
  name: string
  url: string
  nameHint?: string
  save: (name: string, url: string) => Promise<unknown>
  remove: () => Promise<unknown>
}

/** Electron wraps errors from the main process; only the last part is written for people. */
export function plainError(error: unknown) { return String(error instanceof Error ? error.message : error).replace(/^.*?Error invoking remote method '[^']*': (?:\w*Error: )?/, '').replace(/^Error: /, '') }

export function createAddressDialog(onOpenChange: (open: boolean) => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'profile-dialog address-dialog'
  dialog.setAttribute('aria-labelledby', 'address-dialog-title')
  dialog.innerHTML = `<form method="dialog" class="profile-dialog-card">
    <header><div><span class="eyebrow"></span><h2 id="address-dialog-title"></h2></div><button type="button" class="dialog-close lift" aria-label="Close">×</button></header>
    <label>Name<input name="name" maxlength="300" autocomplete="off" /></label>
    <label>Address<input name="url" maxlength="4096" required autocomplete="off" spellcheck="false" /></label>
    <p class="profile-dialog-error" role="alert"></p>
    <footer><button type="button" class="neo-btn danger lift" data-remove>Remove</button><span class="dialog-gap"></span><button type="button" class="neo-btn lift" data-cancel>Cancel</button><button type="submit" class="neo-btn primary lift" data-save>Save</button></footer>
  </form>`
  document.body.append(dialog)
  const form = dialog.querySelector<HTMLFormElement>('form')!
  const name = form.elements.namedItem('name') as HTMLInputElement
  const url = form.elements.namedItem('url') as HTMLInputElement
  const problem = dialog.querySelector<HTMLElement>('.profile-dialog-error')!
  const buttons = dialog.querySelectorAll<HTMLButtonElement>('[data-save], [data-remove]')
  let entry: Entry | null = null

  async function run(work: () => Promise<unknown>) {
    for (const button of buttons) button.disabled = true
    problem.textContent = ''
    try { await work(); dialog.close() } catch (error) { problem.textContent = plainError(error) }
    finally { for (const button of buttons) button.disabled = false }
  }
  const close = () => dialog.close()
  dialog.querySelector('.dialog-close')!.addEventListener('click', close)
  dialog.querySelector('[data-cancel]')!.addEventListener('click', close)
  dialog.addEventListener('mousedown', event => { if (event.target === dialog) close() })
  dialog.addEventListener('close', () => onOpenChange(false))
  dialog.querySelector('[data-remove]')!.addEventListener('click', () => { const now = entry; if (now) void run(now.remove) })
  form.addEventListener('submit', event => {
    event.preventDefault()
    const now = entry
    if (now) void run(() => now.save(name.value, url.value))
  })

  return {
    open(next: Entry) {
      entry = next
      dialog.querySelector('.eyebrow')!.textContent = next.eyebrow
      dialog.querySelector('h2')!.textContent = next.heading
      name.value = next.name; name.placeholder = next.nameHint ?? ''; url.value = next.url; problem.textContent = ''
      if (!dialog.open) { dialog.showModal(); onOpenChange(true) }
      dialog.classList.toggle('bookmark-anchor', next.eyebrow === 'Bookmark')
      name.focus(); name.select()
    },
  }
}
