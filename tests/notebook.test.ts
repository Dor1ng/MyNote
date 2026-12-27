import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NotesDatabase } from '../src/main/database'
import { pdfNotes } from '../src/main/pdf'
import { renderExportDocument } from '../src/main/export-format'
import { resolveReference, backlinks } from '../src/shared/notebook'
import { activeDate, closeTab, openTab, reorder, split } from '../src/renderer/src/notebook/tabs'

let db: NotesDatabase, root: string, project: string, other: string
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const input = () => ({
  projectId: project, noteDate: '2026-12-15', type: 'summary' as const, title: '原文',
  contentJson: { type: 'doc', content: [para('同文'), para('同文')] },
  contentHtml: '<p>同文</p><p>同文</p>', plainText: '同文\n同文', tags: [], status: null
})
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'notebook-'))
  mkdirSync(join(root, 'attachments'))
  db = new NotesDatabase(root)
  project = db.listProjects()[0].id
  other = db.createProject({ name: '其他', color: '#000000' }).id
})
afterEach(() => { db.close(); rmSync(root, { recursive: true, force: true }) })

it('follows a specific identical paragraph after title, text and order change, hides moved or deleted targets', () => {
  const target = db.saveNote(input())
  const firstIndex = db.referenceIndex(project)
  const blockId = firstIndex[0].blocks[1].id
  expect(blockId).toBeTruthy()
  expect(blockId).not.toEqual(firstIndex[0].blocks[0].id)
  const attrs = { noteId: target.id, blockId }
  const source = db.saveNote({ ...input(), contentJson: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'noteReference', attrs }] }
  ] } })
  const content = target.contentJson.content as any[]
  content.reverse()
  content[0].content[0].text = '新段落'
  db.saveNote({ ...target, title: '新标题' })
  const index = db.referenceIndex(project)
  expect(resolveReference(index, attrs)).toBe('新标题 · 新段落')
  expect(backlinks(index, target.id).map(item => item.id)).toEqual([source.id])
  db.deleteNote(target.id)
  expect(resolveReference(db.referenceIndex(project), attrs)).toBeNull()
  db.restoreNote(target.id)
  db.moveNote({ noteId: target.id, projectId: other, noteDate: target.noteDate })
  expect(resolveReference(db.referenceIndex(project), attrs)).toBeNull()
  expect(backlinks(db.referenceIndex(other), target.id)).toEqual([])
})

it('copies rich templates with their own image, PDF, OCR and annotation data after permanent deletion', () => {
  const original = db.saveNote(input())
  function asset(file: string, mimeType: string) {
    writeFileSync(join(root, 'attachments', file), 'sample')
    return db.createAttachmentRecord({ id: file, fileName: file, mimeType, noteId: original.id,
      projectId: project, relativePath: 'attachments/' + file, sizeBytes: 6 })
  }
  const image = asset('a.png', 'image/png'), pdf = asset('b.pdf', 'application/pdf')
  db.media.saveOcr(original.id, image.id, '图片文字')
  db.media.saveMark(original.id, pdf.id, { comment: '批注', page: 1, text: '', rects: [] })
  const template = db.templates.save(project, {
    ...input(), sourceId: original.id, name: '课堂', global: false,
    contentHtml: '<strong>关键词</strong><img src="' + image.url + '">',
    contentJson: { type: 'doc', content: [{type:'image', attrs:{src:image.url}}, para('关键词')] }
  })
  expect(db.templates.list(other)).toHaveLength(0)
  expect(() => db.templates.get(other, template.id)).toThrow()
  db.deleteNote(original.id)
  db.permanentlyDeleteNote(original.id)
  expect(() => db.deleteProject(project)).toThrow(/模板/)
  expect(db.getProject(project)?.id).toBe(project)
  expect(db.templates.list(project)).toEqual([template])
  db.templates.save(project, { ...db.templates.get(project, template.id), global: true, name: '新课堂' })
  expect(db.templates.list(other)[0].name).toBe('新课堂')
  const templateCopy = db.templates.apply(other, template.id, '2026-12-21')
  expect(templateCopy.id).not.toEqual(original.id)
  expect(templateCopy.projectId).toEqual(other)
  expect(templateCopy.contentHtml).toContain('<strong>关键词</strong>')
  expect(templateCopy.attachments).toHaveLength(2)
  const img = templateCopy.attachments.find(item => item.fileName === 'a.png')!
  expect(img.url).not.toBe(image.url)
  expect(templateCopy.contentHtml).toContain(img.url)
  expect(JSON.stringify(templateCopy.contentJson)).toContain(img.url)
  db.templates.remove(other, template.id)
  expect(db.templates.list(project)).toEqual([])
  expect(db.media.read(templateCopy.id, img.id).ocr).toBe('图片文字')
  expect(db.media.marks(templateCopy.id, templateCopy.attachments.find(a => a.fileName === 'b.pdf')!.id)[0].comment).toBe('批注')
})

it('exports live note and paragraph references while preserving literal arrows and hiding inaccessible targets', () => {
  const target = db.saveNote(input())
  const blockId = db.referenceIndex(project)[0].blocks[0].id
  const foreign = db.saveNote({ ...input(), projectId: other, title: '其他项目的秘密' })
  const refs = [{ noteId: target.id }, { noteId: target.id, blockId }, { noteId: foreign.id }]
  const source = db.saveNote({ ...input(),
    contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '箭头↗ ' }, ...refs.map(attrs => ({type:'noteReference', attrs}))
    ] }] },
    plainText: '箭头↗ ↗↗↗',
    contentHtml: '<p>箭头↗ ' + refs.map(r => '<span data-reference="' + r.noteId + '"' +
      (r.blockId ? ' data-block="' + r.blockId + '"' : '') + '>〔笔记引用〕</span>').join('') + '</p>'
  })
  db.saveNote({ ...target, title: '新标题<&' })
  const request = { projectId: project, scope: 'note' as const, noteId: source.id, paper:'A4' as const, margin: 15 }
  const notes = pdfNotes(db, request)
  expect(notes[0].contentHtml).toContain('新标题&lt;&amp; · 同文')
  for (const format of ['txt','md'] as const) {
    const text = renderExportDocument(notes, format, '导出', root, root)
    expect(text).toContain('箭头↗ ')
    expect(text.match(/新标题/g)).toHaveLength(2)
    expect(text).toContain(' · 同文')
    expect(text).toContain('引用已失效')
    expect(text).not.toContain('秘密')
  }
  db.deleteNote(target.id)
  expect(pdfNotes(db, request)[0].contentHtml.match(/引用已失效/g)).toHaveLength(3)
  expect(db.getNote(source.id)?.plainText).toBe('箭头↗ ↗↗↗')
})

it('does not duplicate a live pane on tab activation, preserves tab order and keeps the peer on close', () => {
  const initial = { tabs:['a','b','c'], panes:['a'], active:'a' }
  const both = split(initial, 'b')
  expect(both.panes).toEqual(['a','b'])
  const left = openTab(both, 'a')
  expect(left.panes).toEqual(['a','b'])
  expect(left.active).toEqual('a')
  expect(openTab(left, 'c').panes).toEqual(['c','b'])
  expect(reorder(left.tabs,'c','a')).toEqual(['c','a','b'])
  expect(closeTab(left, 'a')).toMatchObject({ panes:['b'], active:'b', tabs:['b','c'] })
})

it('does not replay a paragraph jump on returning to a note from the sidebar', () => {
  const source = { tabs:['a'], panes:['a'], active:'a' }
  const jump = {id:'b', blockId:'p2'}
  const linked = openTab(source, 'b', jump)
  expect(linked.destination).toBe(jump)
  const elsewhere = openTab(linked, 'c')
  expect(openTab(elsewhere, 'b').destination).toBeUndefined()
  expect(openTab(closeTab(linked, 'b'), 'b').destination).toBeUndefined()
})

it('follows the newly active date on split, focus transfer, and closing the active pane', () => {
  const notes = [{id:'a',noteDate:'2026-12-15'}, {id:'b',noteDate:'2026-11-01'}]
  const source = { tabs:['a','b'], panes:['a'], active:'a' }
  const both = split(source, 'b')
  expect(activeDate(both, notes)).toBe('2026-11-01')
  const left = openTab(both, 'a')
  expect(activeDate(left, notes)).toBe('2026-12-15')
  const right = closeTab(left,'a')
  expect(activeDate(right, notes)).toBe('2026-11-01')
  expect(activeDate(closeTab(right,'b'), notes)).toBeUndefined()
})

it('rejects overlong quick templates before opening an editor that would truncate them', () => {
  expect(() => db.templates.save(project, {
    ...input(), type: 'quick', name: '过长', global: false, plainText: '测'.repeat(51)
  })).toThrow(/50/)
  expect(db.templates.list(project)).toEqual([])
})

it('does not export an inaccessible source through a global template', () => {
  const original = db.saveNote(input())
  expect(() => db.templates.save(other, {
    ...input(), sourceId: original.id, name: '越界', global: true
  })).toThrow(/源笔记/)
  expect(db.templates.list(project)).toEqual([])
})
