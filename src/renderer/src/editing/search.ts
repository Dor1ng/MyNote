import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface Match { from: number; to: number }

export function findMatches(doc: Node, query: string, caseSensitive: boolean): Match[] {
  const result: Match[] = []
  if (!query) return result
  const pattern = new RegExp(query.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), caseSensitive ? 'gu' : 'giu')
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return
    // Marks split text into several nodes, but non-text nodes interrupt a match.
    let run = ''
    let start = pos + 1
    const flush = () => {
      for (const match of run.matchAll(pattern)) {
        const from = start + match.index
        result.push({ from, to: from + match[0].length })
      }
      run = ''
    }
    block.forEach((child, offset) => {
      if (child.isText) {
        if (!run) start = pos + 1 + offset
        run += child.text
      } else flush()
    })
    flush()
    return false
  })
  return result
}

export function replaceMatches(state: EditorState, matches: Match[], replacement: string) {
  const tr = closeHistory(state.tr)
  for (const { from, to } of [...matches].reverse()) {
    const marks = state.doc.resolve(from).nodeAfter?.marks
    if (replacement) tr.replaceWith(from, to, state.schema.text(replacement, marks))
    else tr.delete(from, to)
  }
  return tr
}

export const searchKey = new PluginKey<DecorationSet>('noteSearch')

export const SearchHighlights = Extension.create({
  name: 'searchHighlights',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: searchKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, previous) {
          const update: { matches: Match[]; index: number } | undefined = tr.getMeta(searchKey)
          if (!update) return previous.map(tr.mapping, tr.doc)
          return DecorationSet.create(tr.doc, update.matches.map(({ from, to }, i) =>
            Decoration.inline(from, to, { class: i === update.index ? 'note-match current' : 'note-match' })
          ))
        }
      },
      props: { decorations: state => searchKey.getState(state) }
    })]
  }
})
