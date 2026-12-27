import { Extension, type Editor } from '@tiptap/core'
import { TextSelection, type EditorState } from '@tiptap/pm/state'

const spaces = '    '

export function indentSelection(state: EditorState, outdent: boolean) {
  const { from, to, empty, anchor, head } = state.selection
  const tr = state.tr
  if (empty && !outdent) return tr.insertText(spaces)
  if (empty) {
    const { parent, parentOffset } = state.selection.$from
    const before = parent.textBetween(Math.max(0, parentOffset - spaces.length), parentOffset, '', '\ufffc')
    if (before === spaces) return tr.delete(from - spaces.length, from)
    if (before.endsWith('\t')) return tr.delete(from - 1, from)
  }
  const lines: { pos: number; length: number }[] = []
  state.doc.nodesBetween(from, to, (block, pos) => {
    if (!block.isTextblock) return
    const text = block.textBetween(0, block.content.size, '', node => node.type.name === 'hardBreak' ? '\n' : '\ufffc')
    let start = pos + 1
    for (const line of text.split('\n')) {
      if (start + line.length >= from && (empty ? start <= from : start < to)) {
        lines.push({ pos: start, length: line.match(/^(?:\t| {1,4})/)?.[0].length ?? 0 })
      }
      start += line.length + 1
    }
    return false
  })
  for (const { pos, length } of lines.reverse()) {
    if (!outdent) tr.insertText(spaces, pos)
    else if (length) tr.delete(pos, pos + length)
  }
  return tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(anchor), tr.mapping.map(head)))
}

function tab(editor: Editor, outdent: boolean) {
  if (!editor.isEditable || editor.isActive('table')) return false
  for (const item of ['taskItem', 'listItem']) {
    if (editor.isActive(item) && !editor.isActive('codeBlock')) {
      if (outdent) editor.commands.liftListItem(item)
      else editor.commands.sinkListItem(item)
      return true
    }
  }
  if (!(editor.state.selection instanceof TextSelection)) return false
  editor.view.dispatch(indentSelection(editor.state, outdent).scrollIntoView())
  return true
}

export const Indent = Extension.create({
  name: 'indent',
  priority: 1100,
  addKeyboardShortcuts() {
    return {
      Tab: () => tab(this.editor, false),
      'Shift-Tab': () => tab(this.editor, true)
    }
  }
})
