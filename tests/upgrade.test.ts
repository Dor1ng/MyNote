import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { NotesDatabase, openNotesDatabase } from '../src/main/database'
import { WorkspaceService } from '../src/main/workspace'

const electron = vi.hoisted(() => ({
  app: { whenReady: () => Promise.resolve(), on: vi.fn(), quit: vi.fn() },
  Menu: { setApplicationMenu: vi.fn() },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  dialog: { showErrorBox: vi.fn() }
}))
vi.mock('electron', () => electron)

let root: string
let file: string
let backups: string
const image = Buffer.from([0, 128, 255, 77])
const relative = 'attachments/原图.png'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'notes-upgrade-'))
  file = join(root, 'notes.db')
  backups = join(root, 'backups')
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

function legacy() {
  const db = new NotesDatabase(root)
  try {
    const projectId = db.listProjects()[0].id
    db.updateSettings({ saveMode: 'manual' })
    const note = db.saveNote({
      projectId, type: 'tip', title: '正文', noteDate: '2026-12-27',
      contentJson: { type: 'doc' }, contentHtml: '<p>旧内容</p>', plainText: '旧内容',
      status: null, tags: ['中文']
    })
    mkdirSync(db.attachmentsRoot, { recursive: true })
    writeFileSync(join(root, relative), image)
    db.createAttachmentRecord({
      id: 'image', noteId: note.id, projectId, fileName: '原图.png', relativePath: relative,
      mimeType: 'image/png', sizeBytes: image.length
    })
    db.deleteNote(note.id)
    return { projectId, id: note.id }
  } finally {
    db.close()
    const sql = new DatabaseSync(file)
    sql.exec("PRAGMA user_version = 0; UPDATE notes SET deleted_at = '2020-01-01T00:00:00.000Z'")
    sql.close()
  }
}

function snapshot(path: string) {
  const sql = new DatabaseSync(join(path, 'notes.db'), { readOnly: true })
  try {
    return {
      tables: ['projects', 'notes', 'tags', 'note_tags', 'settings', 'attachments'].map(table =>
        sql.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
      ),
      image: readFileSync(join(path, relative))
    }
  } finally {
    sql.close()
  }
}

it('preserves old notes and trash on upgrade and repeated workspace reads, and restores committed WAL', () => {
  const { id, projectId } = legacy()
  const writer = new DatabaseSync(file)
  try {
    writer.exec("PRAGMA wal_autocheckpoint = 0; UPDATE notes SET title = '仅在日志中'")
    expect(statSync(file + '-wal').size).toBeGreaterThan(0)
    const bare = join(root, 'bare.db')
    copyFileSync(file, bare)
    const raw = new DatabaseSync(bare, { readOnly: true })
    try {
      expect(raw.prepare('SELECT title FROM notes').get()?.title).toBe('正文')
    } finally {
      raw.close()
    }
    const snapshotBefore = snapshot(root)
    for (let open = 0; open < 2; open++) {
      const db = openNotesDatabase(root)
      try {
        const workspace = new WorkspaceService(db)
        expect(workspace.getSnapshot().settings.saveMode).toBe('manual')
        workspace.getSnapshot()
        expect(db.listNotes({ projectId, deleted: true }).map(note => note.id)).toEqual([id])
      } finally {
        db.close()
      }
    }
    const snapshotAfterTwoOpens = snapshot(root)
    expect(snapshotAfterTwoOpens).toEqual(snapshotBefore)
    const entries = readdirSync(backups)
    expect(entries).toHaveLength(1)
    const archived = join(backups, entries[0])
    expect(existsSync(join(archived, 'notes.db-wal'))).toBe(false)
    const restored = join(root, 'restore')
    cpSync(archived, restored, { recursive: true })
    expect(snapshot(restored)).toEqual(snapshotBefore)
    const db = new NotesDatabase(restored)
    try {
      db.restoreNote(id)
      expect(db.getNote(id)).toMatchObject({ title: '仅在日志中', tags: ['中文'] })
    } finally {
      db.close()
    }
  } finally {
    writer.close()
  }
})

it('gives old trash a full configured period from upgrade without resetting it at each startup', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const start = Date.UTC(2026, 11, 27)
  vi.setSystemTime(start)
  const { id, projectId } = legacy()
  const old = new DatabaseSync(file)
  old.exec(`INSERT INTO settings(key, value) VALUES ('trashRetentionDays', '45')
    ON CONFLICT(key) DO UPDATE SET value = '45'`)
  old.close()
  const before = snapshot(root)
  openNotesDatabase(root).close()
  vi.setSystemTime(start + 45 * 86400000 - 1)
  openNotesDatabase(root).close()
  expect(snapshot(root)).toEqual(before)
  vi.setSystemTime(start + 45 * 86400000 + 1)
  const db = openNotesDatabase(root)
  try {
    expect(db.listNotes({ projectId, deleted: true })).toEqual([])
    expect(db.getNote(id)).toBeNull()
    expect(existsSync(join(root, relative))).toBe(false)
  } finally {
    db.close()
  }
})

it.each(['empty', 'permanent'])('honours explicit %s actions during the grace period', action => {
  const { id, projectId } = legacy()
  const db = openNotesDatabase(root)
  try {
    if (action === 'empty') expect(db.emptyTrash(projectId)).toBe(1)
    else db.permanentlyDeleteNote(id)
    expect(db.getNote(id)).toBeNull()
    expect(existsSync(join(root, relative))).toBe(false)
  } finally {
    db.close()
  }
})

it('does not back up a newly created database on its next open', () => {
  new NotesDatabase(root).close()
  new NotesDatabase(root).close()
  expect(existsSync(backups)).toBe(false)
})

it.each(['blocked', 'missing', 'truncated', 'corrupt', 'orphan'])('stops before migration on %s backup', reason => {
  legacy()
  if (reason === 'blocked') writeFileSync(backups, 'occupied')
  if (reason === 'missing') rmSync(join(root, relative))
  if (reason === 'truncated') writeFileSync(join(root, relative), 'x')
  if (reason === 'corrupt') writeFileSync(file, 'invalid database')
  if (reason === 'orphan') {
    const sql = new DatabaseSync(file)
    sql.exec("PRAGMA foreign_keys = OFF; UPDATE attachments SET note_id = 'missing'")
    sql.close()
  }
  const before = readFileSync(file)
  expect(() => new NotesDatabase(root).close()).toThrow(/备份/)
  expect(readFileSync(file)).toEqual(before)
  if (reason !== 'blocked' && existsSync(backups)) expect(readdirSync(backups)).toEqual([])
})

it('shows the failure reason and quits before opening the workspace', async () => {
  legacy()
  rmSync(join(root, relative))
  vi.stubEnv('MY_NOTES_DATA_DIR', root)
  try {
    await import('../src/main/index')
    expect(electron.dialog.showErrorBox).toHaveBeenCalledWith('我的笔记启动失败', expect.stringContaining(relative))
    expect(electron.app.quit).toHaveBeenCalledOnce()
    expect(electron.protocol.handle).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
  }
})
