import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NotesDatabase } from '../src/main/database'
import type { NoteRecord, NoteType, ProjectRecord, SaveNoteInput } from '../src/shared/types'

let dataRoot = ''
let db: NotesDatabase

function basicNote(
  projectId: string,
  type: NoteType,
  overrides: Partial<SaveNoteInput> = {}
): SaveNoteInput {
  return {
    projectId,
    noteDate: '2026-11-30',
    type,
    title: `${type} 标题`,
    contentJson: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '二叉搜索树学习记录' }] }]
    },
    contentHtml: '<p>二叉搜索树学习记录</p>',
    plainText: '二叉搜索树学习记录',
    status: type === 'question' ? 'open' : type === 'mistake' ? 'review' : null,
    tags: ['数据结构'],
    ...overrides
  }
}

function setup(): { defaultProject: ProjectRecord; secondProject: ProjectRecord } {
  const projects = db.listProjects()
  const defaultProject = projects[0]
  const secondProject = db.createProject({ name: '英语', color: '#0d7b6d' })
  return { defaultProject, secondProject }
}

function expectRecord(value: NoteRecord | null): NoteRecord {
  expect(value).not.toBeNull()
  return value as NoteRecord
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-30T10:00:00+08:00'))
  dataRoot = mkdtempSync(join(tmpdir(), 'my-notes-test-'))
  mkdirSync(join(dataRoot, 'attachments'), { recursive: true })
  db = new NotesDatabase(dataRoot)
})

afterEach(() => {
  db.close()
  rmSync(dataRoot, { recursive: true, force: true })
  vi.useRealTimers()
})

describe('projects and notes', () => {
  it('isolates projects while allowing the same date and note type', () => {
    const { defaultProject, secondProject } = setup()
    const first = db.saveNote(basicNote(defaultProject.id, 'daily_review', { title: '中文项目复盘' }))
    const second = db.saveNote(basicNote(secondProject.id, 'daily_review', { title: 'English review' }))

    expect(first.projectId).toBe(defaultProject.id)
    expect(second.projectId).toBe(secondProject.id)
    expect(db.listNotes({ projectId: defaultProject.id, date: '2026-11-30' })).toHaveLength(1)
    expect(db.listNotes({ projectId: secondProject.id, date: '2026-11-30' })).toHaveLength(1)

    expect(() => db.saveNote(basicNote(defaultProject.id, 'daily_review', { title: '重复复盘' }))).toThrow(
      '已经存在一篇每日复盘'
    )
  })

  it('searches Chinese text only inside the selected project', () => {
    const { defaultProject, secondProject } = setup()
    db.saveNote(basicNote(defaultProject.id, 'tip', { title: '搜索树节点', plainText: '删除节点先找中序后继' }))
    db.saveNote(basicNote(secondProject.id, 'tip', { title: 'grammar tip', plainText: 'present perfect tense' }))

    const chinese = db.searchNotes({ projectId: defaultProject.id, query: '中序后继' })
    expect(chinese).toHaveLength(1)
    expect(chinese[0].title).toBe('搜索树节点')
    expect(db.searchNotes({ projectId: secondProject.id, query: '中序后继' })).toHaveLength(0)
  })

  it('moves notes across projects, dates and scoped tags', () => {
    const { defaultProject, secondProject } = setup()
    const note = db.saveNote(
      basicNote(defaultProject.id, 'question', {
        title: '为什么高度稳定',
        tags: ['平衡树', '算法']
      })
    )
    const moved = db.moveNote({
      noteId: note.id,
      projectId: secondProject.id,
      noteDate: '2026-12-01'
    })

    expect(moved.projectId).toBe(secondProject.id)
    expect(moved.noteDate).toBe('2026-12-01')
    expect(moved.tags).toEqual(expect.arrayContaining(['平衡树', '算法']))
    expect(db.listNotes({ projectId: defaultProject.id, date: '2026-11-30' })).toHaveLength(0)
    expect(db.listNotes({ projectId: secondProject.id, date: '2026-12-01' })).toHaveLength(1)
    expect(db.listTags(secondProject.id).map((tag) => tag.name)).toEqual(
      expect.arrayContaining(['平衡树', '算法'])
    )
  })

  it('creates one weekly review per project and week', () => {
    const { defaultProject, secondProject } = setup()
    db.updateProject({ id: defaultProject.id, weeklyReviewEnabled: true })
    db.updateProject({ id: secondProject.id, weeklyReviewEnabled: true })

    const first = db.getOrCreateWeeklyReview(defaultProject.id, '2026-11-30')
    const same = db.getOrCreateWeeklyReview(defaultProject.id, '2026-11-30')
    const otherProject = db.getOrCreateWeeklyReview(secondProject.id, '2026-11-30')

    expect(first.id).toBe(same.id)
    expect(first.noteDate).toBe('2026-12-06')
    expect(otherProject.id).not.toBe(first.id)
  })

  it('derives quick-note titles from at most 50 characters of content', () => {
    const { defaultProject } = setup()
    const content = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十'
    const note = db.saveNote(
      basicNote(defaultProject.id, 'quick', {
        title: '',
        plainText: content,
        contentHtml: `<p>${content}</p>`,
        contentJson: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: content }] }]
        }
      })
    )
    expect(Array.from(note.title)).toHaveLength(50)
    expect(note.excerpt).toBe(content)
  })

  it('hides tags that are only referenced by deleted notes', () => {
    const { defaultProject } = setup()
    const note = db.saveNote(basicNote(defaultProject.id, 'tip', { tags: ['临时标签'] }))
    expect(db.listTags(defaultProject.id).map((tag) => tag.name)).toContain('临时标签')
    db.deleteNote(note.id)
    expect(db.listTags(defaultProject.id).map((tag) => tag.name)).not.toContain('临时标签')
    db.restoreNote(note.id)
    expect(db.listTags(defaultProject.id).map((tag) => tag.name)).toContain('临时标签')
  })
})

describe('trash lifecycle', () => {
  it('restores notes and blocks restoring a duplicate daily review', () => {
    const { defaultProject } = setup()
    const original = db.saveNote(basicNote(defaultProject.id, 'daily_review'))
    db.deleteNote(original.id)
    expect(db.listNotes({ projectId: defaultProject.id, deleted: true })).toHaveLength(1)
    db.restoreNote(original.id)
    expect(db.listNotes({ projectId: defaultProject.id, deleted: false })).toHaveLength(1)

    db.deleteNote(original.id)
    db.saveNote(basicNote(defaultProject.id, 'daily_review', { title: '新的每日复盘' }))
    expect(() => db.restoreNote(original.id)).toThrow('无法恢复')
  })

  it('purges trash after the configured retention period', () => {
    const { defaultProject } = setup()
    db.updateSettings({ trashRetentionDays: 30 })
    const note = db.saveNote(basicNote(defaultProject.id, 'quick'))
    db.deleteNote(note.id)
    vi.setSystemTime(new Date('2026-12-31T10:00:00+08:00'))

    expect(db.purgeExpiredTrash()).toBe(1)
    expect(db.listNotes({ projectId: defaultProject.id, deleted: true })).toHaveLength(0)
  })

  it('does not resurrect a deleted note when an autosave arrives afterwards', () => {
    const { defaultProject } = setup()
    const note = db.saveNote(basicNote(defaultProject.id, 'quick', { plainText: '删除后的自动保存' }))
    db.deleteNote(note.id)
    db.saveNote({
      ...basicNote(defaultProject.id, 'quick', { plainText: '删除后的自动保存更新' }),
      id: note.id
    })
    const stored = db.getNote(note.id)
    expect(stored?.deletedAt).not.toBeNull()
    expect(db.listNotes({ projectId: defaultProject.id, deleted: true })).toHaveLength(1)
  })
})

describe('project lifecycle and storage', () => {
  it('archives projects with notes and prevents permanent deletion', () => {
    const { defaultProject, secondProject } = setup()
    db.saveNote(basicNote(secondProject.id, 'quick'))
    db.archiveProject(secondProject.id)

    expect(db.getProject(secondProject.id)?.archivedAt).not.toBeNull()
    expect(db.listProjects(false).map((project) => project.id)).not.toContain(secondProject.id)
    expect(() => db.deleteProject(secondProject.id)).toThrow('只能归档')
    expect(db.getProject(defaultProject.id)?.id).toBe(defaultProject.id)
  })

  it('calculates storage, reports warnings and blocks new attachments at the limit', () => {
    const { defaultProject } = setup()
    const note = db.saveNote(basicNote(defaultProject.id, 'tip'))
    const storedName = 'large-image.png'
    const absolutePath = join(dataRoot, 'attachments', storedName)
    const descriptor = openSync(absolutePath, 'w')
    ftruncateSync(descriptor, 501 * 1024 * 1024)
    closeSync(descriptor)
    db.createAttachmentRecord({
      id: 'large-attachment',
      noteId: note.id,
      projectId: defaultProject.id,
      fileName: storedName,
      relativePath: `attachments/${storedName}`,
      mimeType: 'image/png',
      sizeBytes: 501 * 1024 * 1024
    })

    const usage = db.updateStorageQuota({ enabled: true, bytes: 500 * 1024 * 1024 })
    expect(usage.warning).toBe('full')
    expect(usage.totalBytes).toBeGreaterThanOrEqual(501 * 1024 * 1024)
    expect(usage.projects[0].attachmentBytes).toBeGreaterThanOrEqual(501 * 1024 * 1024)
    expect(() => db.ensureAttachmentCapacity(1)).toThrow('存储空间已达到上限')
  })
})
