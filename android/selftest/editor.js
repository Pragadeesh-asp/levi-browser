// A stand-in for the box on claude.ai: the same kind of editor, which tells the test what is in it.
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
setTimeout(() => {
  const editor = new Editor({ element: document.querySelector('#box'), extensions: [StarterKit], content: '' })
  setInterval(async () => {
    const answer = await fetch('/box', { method: 'POST', body: editor.getText({ blockSeparator: '\n' }) })
    if (await answer.text() !== 'send' || editor.isEmpty) return
    await fetch('/sent', { method: 'POST', body: editor.getText({ blockSeparator: '\n' }) })
    editor.commands.clearContent(); history.pushState({}, '', '/chat/123')
  }, 500)
}, 800)
