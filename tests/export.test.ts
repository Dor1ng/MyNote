import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import type { NoteRecord } from '../src/shared/types'
import { renderExportDocument } from '../src/main/export-format'
import { createBackupArchive } from '../src/main/backup'

let root = ''

function note(): NoteRecord {
  return {
    id: 'note-1',
    projectId: 'project-1',
    noteDate: '2026-11-30',
    type: 'tip',
    title: '删除节点先找后继',
    excerpt: '技巧 先找中序后继。',
    status: null,
    tags: ['数据结构', '二叉搜索树'],
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
    deletedAt: null,
    weekStart: null,
    contentJson: { type: 'doc', content: [] },
    contentHtml:
      '<h2>技巧</h2><p>先找中序后继。</p><ul><li>替换值</li><li>删除后继</li></ul><table><thead><tr><th>情况</th><th>操作</th></tr></thead><tbody><tr><td>双子树</td><td>找后继</td></tr></tbody></table><img src="my-notes-asset://attachments/image.png" alt="示意图">',
    plainText: '技巧\n先找中序后继。\n替换值\n删除后继',
    attachments: [
      {
        id: 'attachment-1',
        noteId: 'note-1',
        projectId: 'project-1',
        fileName: '示意图.png',
        relativePath: 'attachments/image.png',
        mimeType: 'image/png',
        sizeBytes: 4,
        url: 'my-notes-asset://attachments/image.png',
        createdAt: '2026-11-30T10:00:00.000Z'
      }
    ]
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'my-notes-export-'))
  mkdirSync(join(root, 'attachments'), { recursive: true })
  writeFileSync(join(root, 'attachments', 'image.png'), Buffer.from('png!'))
  writeFileSync(join(root, 'notes.db'), Buffer.from('database'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('export formatting', () => {
  it('renders markdown with metadata, content and copied assets', () => {
    const assets = join(root, 'export-assets')
    const markdown = renderExportDocument([note()], 'md', '数据结构', assets, root)

    expect(markdown).toContain('# 数据结构 · 2026-11-30')
    expect(markdown).toContain('类型：学习 Tip')
    expect(markdown).toContain('标签：数据结构、二叉搜索树')
    expect(markdown).toContain('## 技巧')
    expect(markdown).toContain('| 情况 | 操作 |')
    expect(markdown).toContain('assets/image.png')
    expect(existsSync(join(assets, 'image.png'))).toBe(true)
  })

  it('renders plain text without copying image assets', () => {
    const assets = join(root, 'txt-assets')
    const text = renderExportDocument([note()], 'txt', '数据结构', assets, root)

    expect(text).toContain('==== 删除节点先找后继')
    expect(text).toContain('技巧\n先找中序后继。')
    expect(existsSync(assets)).toBe(false)
  })
})

describe('backup archive', () => {
  it('contains the database, attachments and manifest', () => {
    const destination = join(root, 'backup.zip')
    createBackupArchive({
      databasePath: join(root, 'notes.db'),
      attachmentsRoot: join(root, 'attachments'),
      dataRoot: root,
      destination
    })
    const entries = new AdmZip(destination).getEntries().map((entry) => entry.entryName)

    expect(entries).toEqual(expect.arrayContaining(['notes.db', 'attachments/image.png', 'backup-manifest.json']))
  })
})
