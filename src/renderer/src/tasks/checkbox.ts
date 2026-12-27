import { useEffect } from 'react'
import { TaskItem } from '@tiptap/extension-task-item'
import type { Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { taskBoxes } from '../../../shared/tasks'
import type { NoteRecord } from '../../../shared/types'
import { isDirty } from '../editing/drafts'

// Keep identifiers in the document, out of pasted HTML and split items.
export const SyncedTaskItem = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      taskId: { default: null, rendered: false, keepOnSplit: false },
      taskVersion: { default: 0, rendered: false, keepOnSplit: false }
    }
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _old, state) {
        if (!transactions.some(tr => tr.docChanged)) return null
        const seen = new Set<string>()
        const tr = state.tr
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'taskItem') return
          const id = node.attrs.taskId
          if (!id || seen.has(id)) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, taskId: crypto.randomUUID(), taskVersion: 0 })
          } else seen.add(id)
        })
        return tr.docChanged ? tr : null
      }
    })]
  }
}).configure({ nested: true })

const events = new EventTarget()
export function syncSavedBoxes(note: NoteRecord) {
  events.dispatchEvent(new CustomEvent('saved', { detail: note }))
}

export function useSavedBoxes(editor: Editor | null, id: string | undefined,
  latest: { current: Pick<NoteRecord, 'contentJson' | 'contentHtml'> | null }) {
  useEffect(() => {
    if (!editor || !id) return
    function sync(event: Event) {
      const saved = (event as CustomEvent<NoteRecord>).detail
      if (id !== saved.id || !editor || editor.isDestroyed || isDirty(id) || !latest.current) return
      const boxes = new Map(taskBoxes(saved.contentJson).map(box => [box.attrs?.taskId, box.attrs]))
      if (!boxes.size) return
      const tr = editor.state.tr
      editor.state.doc.descendants((node,pos) => {
        if (node.type.name !== 'taskItem') return
        const box = boxes.get(node.attrs.taskId)
        if (!box || node.attrs.taskVersion === box.taskVersion && node.attrs.checked === box.checked) return
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: box.checked, taskVersion: box.taskVersion })
      })
      if (tr.docChanged) {
        editor.view.dispatch(tr.setMeta('preventUpdate', true).setMeta('addToHistory', false))
        latest.current.contentJson = editor.getJSON()
        latest.current.contentHtml = editor.getHTML()
      }
    }
    events.addEventListener('saved', sync)
    return () => events.removeEventListener('saved', sync)
  }, [editor, id, latest])
}
