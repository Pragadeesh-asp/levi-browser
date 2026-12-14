/* Bookmarks from another browser: which browsers on this PC have some, one button for each. The
 * other browser is only read after the person opens this box. */
import { invoke } from './runtime'

type Source = { id: string; name: string; person: string; count: number }
type Result = { added?: number; known?: number; saved?: number } | null

export function installImport({ root, profileId, showMessage }: { root: HTMLElement; profileId: string; showMessage: (text: string) => void }) {
  const toggle = root.querySelector<HTMLButtonElement>('#library-import')!, box = root.querySelector<HTMLElement>('#import-box')!
  const count = (number: number) => `${number.toLocaleString()} ${number === 1 ? 'bookmark' : 'bookmarks'}`

  async function run(args: Record<string, unknown>) {
    try {
      const done = await invoke<Result>('browser_import', { profileId, ...args })
      if (!done) return
      showMessage(done.saved !== undefined ? `${count(done.saved)} saved to the file.`
        : done.added ? `${count(done.added)} added to this Space.${done.known ? ` ${done.known.toLocaleString()} were already here.` : ''}` : 'Nothing new: they are all in this Space already.')
      if (done.added) open(false)
    } catch (error) { showMessage(String(error)) }
  }
  function choice(label: string, detail: string, go: () => void) {
    const button = document.createElement('button'), strong = document.createElement('strong'), small = document.createElement('small')
    button.type = 'button'; button.className = 'import-choice lift'
    strong.textContent = label; small.textContent = detail; button.append(strong, small); button.addEventListener('click', go)
    return button
  }
  async function paint() {
    const about = document.createElement('p')
    about.textContent = 'Looking for other browsers on this PC…'; box.replaceChildren(about)
    const sources = await invoke<Source[]>('browser_import', { profileId, action: 'sources' }).catch(error => { showMessage(String(error)); return [] as Source[] })
    about.textContent = sources.length ? 'Copy bookmarks into this Space. The other browser keeps its own.' : 'No other browser with bookmarks was found. In Firefox or Safari, export your bookmarks to a file and choose it here.'
    const choices = document.createElement('div')
    choices.className = 'import-choices'
    choices.append(
      ...sources.map(source => choice(source.name, `${source.person} · ${count(source.count)}`, () => void run({ action: 'add', id: source.id }))),
      choice('From a file…', 'An exported .html file', () => void run({ action: 'file' })),
      choice('Save to a file…', 'This Space’s bookmarks', () => void run({ action: 'export' })),
    )
    box.append(choices)
  }
  function open(on: boolean) { box.hidden = !on; toggle.setAttribute('aria-expanded', String(on)); if (on) void paint() }
  toggle.addEventListener('click', () => open(box.hidden !== false))
  return { show(on: boolean) { toggle.hidden = !on; if (!on) open(false) }, open: () => open(true) }
}
