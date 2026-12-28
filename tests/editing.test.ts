import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, FontSize } from '@tiptap/extension-text-style'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { NotesDatabase } from '../src/main/database'
import { findMatches, replaceMatches } from '../src/renderer/src/editing/search'
import { indentSelection } from '../src/renderer/src/editing/indent'
import { groupByDate } from '../src/renderer/src/editing/dates'

const schema = getSchema([StarterKit, TextStyle, FontSize])
const text = (value: string) => schema.text(value)
const para = (...children: ReturnType<typeof text>[]) => schema.node('paragraph', null, children)
const doc = schema.node('doc', null, [
  para(schema.text('a', [schema.mark('textStyle', { fontSize: '27px' })]), schema.text('b', [schema.mark('bold')])),
  para(text('AB')), para(text('a'), schema.node('hardBreak'), text('b')), para(text('a')), para(text('b'))
])

describe('current note search', () => {
  it('matches across marks but stops at inline breaks and block boundaries', () => {
    const matches = findMatches(doc, 'ab', false)
    expect(matches.map(m => m.from)).toEqual([1, 5])
    expect(findMatches(doc, 'ab', true)).toEqual([{ from: 1, to: 3 }])
    expect(findMatches(doc, '', false)).toEqual([])
  })
  it('treats punctuation literally, keeps first format and undoes all in one step', () => {
    let state = EditorState.create({ doc, plugins: [history()] })
    state = state.apply(replaceMatches(state, findMatches(doc, 'ab', false), '$.*'))
    expect(state.doc.child(1).textContent).toBe('$.*')
    expect(state.doc.child(0).child(0).marks[0].attrs.fontSize).toBe('27px')
    expect(findMatches(state.doc, '$.*', false)).toHaveLength(2)
    undo(state, tr => { state = state.apply(tr) })
    expect(state.doc.eq(doc)).toBe(true)
  })
  it('can delete one match and preserve the second', () => {
    const state = EditorState.create({ doc })
    const changed = replaceMatches(state, findMatches(doc, 'ab', false).slice(0, 1), '').doc
    expect(changed.child(0).textContent).toBe('')
    expect(changed.child(1).textContent).toBe('AB')
  })
})

describe('indentation', () => {
  it('round-trips a multiline backward selection while retaining marks', () => {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 7, 1) })
    const indented = state.apply(indentSelection(state, false))
    expect(indented.doc.child(0).textContent).toBe('    ab')
    expect(indented.doc.child(1).textContent).toBe('    AB')
    expect(indented.doc.child(2).textContent).toBe('ab')
    expect(indented.selection.anchor).toBeGreaterThan(indented.selection.head)
    expect(indentSelection(indented, true).doc.eq(doc)).toBe(true)
  })
  it('handles existing tabs and excludes the line starting at the selection end', () => {
    const code = schema.node('doc', null, [schema.node('codeBlock', null, text('\ta\n  b\nc'))])
    const state = EditorState.create({ doc: code, selection: TextSelection.create(code, 1, 8) })
    expect(indentSelection(state, true).doc.textContent).toBe('a\nb\nc')
    expect(indentSelection(state, false).doc.textContent).toBe('    \ta\n      b\nc')
  })
  it.each(['codeBlock', 'hardBreak'])('outdents only the caret line in a %s', kind => {
    const block = kind === 'codeBlock'
      ? schema.node('codeBlock', null, text('a\n    b\n    c'))
      : para(text('a'), schema.node('hardBreak'), text('    b'), schema.node('hardBreak'), text('    c'))
    const lines = schema.node('doc', null, [block])
    const at = (pos: number) => EditorState.create({ doc: lines, selection: TextSelection.create(lines, pos) })
    expect(indentSelection(at(2), true).doc.eq(lines)).toBe(true)
    const changed = indentSelection(at(3), true).doc
    expect(changed.textBetween(0, changed.content.size, '', '\n')).toBe('a\nb\n    c')
  })
  it('inserts spaces at a caret and outdents after a hard break', () => {
    const lines = schema.node('doc', null, [para(text('abc'), schema.node('hardBreak'), text('    d'))])
    const at = (pos: number) => EditorState.create({ doc: lines, selection: TextSelection.create(lines, pos) })
    expect(indentSelection(at(2), false).doc.child(0).child(0).text).toBe('a    bc')
    expect(indentSelection(at(10), true).doc.child(0).lastChild?.text).toBe('d')
  })
})

it('groups all dates across years in either direction', () => {
  const notes = [{ noteDate: '2025-01-01' }, { noteDate: '2026-01-01' }, { noteDate: '2025-01-01' }]
  expect(groupByDate(notes, 'desc')[0][0]).toBe('2026-01-01')
  expect(groupByDate(notes, 'asc')[0][1]).toHaveLength(2)
})

it('persists independent font settings and rejects invalid sizes in an isolated database', () => {
  const root = mkdtempSync(join(tmpdir(), 'my-notes-fonts-'))
  let db = new NotesDatabase(root)
  try {
    expect(db.getSettings().codeHighlight).toBe(false)
    db.updateSettings({ codeHighlight: true })
    expect(db.getSettings().codeHighlight).toBe(true)
    const settings = { bodyFont: 'KaiTi', bodyFontSize: 23, codeFont: 'Consolas', codeFontSize: 17 }
    db.updateSettings(settings)
    db.close()
    db = new NotesDatabase(root)
    expect(db.getSettings()).toMatchObject(settings)
    expect(() => db.updateSettings({ codeFontSize: -1 })).toThrow()
    expect(db.getSettings().codeFontSize).toBe(17)
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

it('undoes a Tab inserted in the middle of a line with Shift+Tab', () => {
  const line = schema.node('doc', null, [para(text('abc'))])
  const state = EditorState.create({ doc: line, selection: TextSelection.create(line, 2) })
  const tabbed = state.apply(indentSelection(state, false))
  expect(indentSelection(tabbed, true).doc.eq(line)).toBe(true)
})

it('keeps a selected empty paragraph between other blocks when indenting', () => {
  const lines = schema.node('doc', null, [para(text('a')), para(), para(text('b'))])
  const state = EditorState.create({ doc: lines, selection: TextSelection.create(lines, 1, 7) })
  const indented = state.apply(indentSelection(state, false))
  expect(indented.doc.child(1).textContent).toBe('    ')
  expect(indentSelection(indented, true).doc.eq(lines)).toBe(true)
})
