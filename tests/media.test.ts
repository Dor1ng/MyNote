import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NotesDatabase } from '../src/main/database'
import type { NoteRecord } from '../src/shared/types'

let root: string, db: NotesDatabase, note: NoteRecord
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), '资料测试-'))
  db = new NotesDatabase(root)
  mkdirSync(db.attachmentsRoot, { recursive: true })
  note = db.saveNote({ projectId: db.listProjects()[0].id, noteDate: '2026-12-12', type: 'summary',
    title: '示例', tags: [], status: null, contentHtml: '<p>示例</p>', plainText: '示例', contentJson: { type: 'doc' } })
})
afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
})
function asset(name = 'demo.pdf', mimeType = 'application/pdf') {
  const relativePath = 'attachments/' + name
  if (!name.includes('..')) writeFileSync(join(root, relativePath), 'fixture')
  return db.createAttachmentRecord({ id: name, noteId: note.id, projectId: note.projectId,
    fileName: name, relativePath, mimeType, sizeBytes: 7 })
}
const mark = { page: 3, text: '第三页', comment: '重要', rects: [{ x: 0, y: 0, w: 0.5, h: 0.1 }] }

it('persists highlights by page and attachment, allows editing and deleting a single entry', () => {
  const pdf = asset()
  const a = db.media.saveMark(note.id, pdf.id, mark)
  db.media.saveMark(note.id, pdf.id, { ...mark, text: '第一页', page: 1 })
  db.media.saveMark(note.id, pdf.id, { ...a, comment: '已读' })
  db.close()
  db = new NotesDatabase(root)
  const pages = db.media.marks(note.id, pdf.id)
  expect(pages.map(p => p.page)).toEqual([1, 3])
  expect(pages[1]).toEqual({ ...a, comment: '已读' })
  expect(db.media.marks(note.id, asset('two.pdf').id)).toEqual([])
  db.media.deleteMark(note.id, pdf.id, a.id)
  expect(db.media.marks(note.id, pdf.id).map(p => p.page)).toEqual([1])
})

it('rejects unrelated notes, invalid page positions and traversal in stored paths', () => {
  const pdf = asset()
  expect(() => db.media.read('other', pdf.id)).toThrow()
  expect(() => db.media.saveMark(note.id, pdf.id, { ...mark, page: 0 })).toThrow()
  expect(() => db.media.saveMark(note.id, pdf.id, { ...mark, rects: [{ x: -1, y: 0, w: 1, h: 1 }] })).toThrow()
  writeFileSync(join(root, 'private.pdf'), 'secret')
  const bad = asset('../private.pdf')
  expect(() => db.media.read(note.id, bad.id)).toThrow()
  expect(Buffer.from(db.media.read(note.id, pdf.id).bytes).toString()).toBe('fixture')
})

it('finds Chinese and English OCR before insertion only in its current project and active notes', () => {
  const image = asset('图.png', 'image/png')
  db.media.saveOcr(note.id, image.id, '中文识别 Offline Example')
  expect(db.media.read(note.id, image.id).ocr).toContain('Offline')
  const find = (query: string, projectId = note.projectId) => db.searchNotes({ query, projectId }).map(n => n.id)
  expect(find('中文')).toEqual([note.id])
  expect(find('offline')).toEqual([note.id])
  expect(find('识别', 'other')).toEqual([])
  expect(db.getNote(note.id)?.plainText).toEqual('示例')
  db.deleteNote(note.id)
  expect(find('offline')).toEqual([])
})

it('merges a PDF range by date with no deleted notes and limits day and note scopes', async () => {
  const { pdfNotes } = await import('../src/main/pdf')
  const earlier = db.saveNote({ ...note, id: undefined, noteDate: '2026-12-01', title: '上篇' })
  const gone = db.saveNote({ ...note, id: undefined, title: '隐藏' })
  db.deleteNote(gone.id)
  const input = { projectId: note.projectId, startDate: '2026-12-01', endDate: '2026-12-12', paper: 'A4' as const, margin: 15 }
  expect(pdfNotes(db, { ...input, scope: 'range' }).map(n => n.id)).toEqual([earlier.id, note.id])
  expect(pdfNotes(db, { ...input, scope: 'day', date: note.noteDate }).map(n => n.id)).toEqual([note.id])
  expect(pdfNotes(db, { ...input, scope: 'note', noteId: earlier.id }).map(n => n.id)).toEqual([earlier.id])
  expect(() => pdfNotes(db, { ...input, scope: 'range', margin: 120 })).toThrow()
  expect(() => pdfNotes(db, { ...input, scope: 'range', startDate: '2026-12-25' })).toThrow()
})

it('limits protocol access to registered images and does not unlink outside files', () => {
  const image = asset('图.png', 'image/png')
  const file = asset('handout.pdf')
  writeFileSync(join(db.attachmentsRoot, 'orphan.png'), 'unknown')
  expect(db.media.imagePath('图.png')).toEqual(join(db.attachmentsRoot, '图.png'))
  expect(() => db.media.imagePath('orphan.png')).toThrow()
  expect(() => db.media.imagePath(file.fileName)).toThrow()
  expect(() => db.media.saveOcr(note.id, file.id, 'invalid')).toThrow()
  expect(() => db.media.saveMark(note.id, image.id, mark)).toThrow()
  const outside = join(root, 'private.pdf')
  writeFileSync(outside, 'keep')
  asset('../private.pdf')
  db.deleteNote(note.id)
  db.permanentlyDeleteNote(note.id)
  expect(readFileSync(outside, 'utf8')).toEqual('keep')
  expect(() => db.media.imagePath('图.png')).toThrow()
})
