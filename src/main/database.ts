import { indexDocument } from '../shared/notebook'
import { TemplateStore } from './templates'
import { managedPath, MediaStore } from './media'
import { identifyBoxes, TaskStore } from './tasks'
import { randomUUID } from 'node:crypto'
import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { prepareUpgrade, UPGRADE_VERSION } from './upgrade'
import {
  DEFAULT_QUOTA_BYTES,
  MAX_QUOTA_BYTES,
  MIN_QUOTA_BYTES,
  NOTE_TYPE_META
} from '../shared/constants'
import type {
  AppSettings,
  AttachmentRecord,
  CreateProjectInput,
  MoveNoteInput,
  NoteListQuery,
  NoteRecord,
  NoteStatus,
  NoteSummary,
  NoteType,
  ProjectRecord,
  SaveNoteInput,
  SearchQuery,
  StorageProjectUsage,
  StorageQuota,
  StorageUsage,
  TagRecord,
  UpdateProjectInput
} from '../shared/types'
import {
  escapeHtml,
  jsonParse,
  normalizeDate,
  nowIso,
  localDateString,
  storageWarningForUsage,
  weekEndForStart,
  weekStartForDate
} from './utils'

type Row = Record<string, unknown>

interface TemplateContent {
  contentJson: Record<string, unknown>
  contentHtml: string
  plainText: string
}

const DEFAULT_SETTINGS: AppSettings = {
  trashRetentionDays: 30,
  quotaEnabled: true,
  quotaBytes: DEFAULT_QUOTA_BYTES,
  leftWidth: 470,
  pageMargin: 64,
  bodyFont: 'DengXian',
  bodyFontSize: 16,
  codeFont: 'Consolas',
  codeFontSize: 14,
  codeHighlight: false,
  saveMode: 'auto',
  autoSaveSeconds: 5,
  currentProjectId: null,
  lastBackupAt: null
}

export function openNotesDatabase(root: string): NotesDatabase {
  const db = new NotesDatabase(root)
  try {
    db.purgeExpiredTrash()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export class NotesDatabase {
  private readonly db: DatabaseSync
  readonly templates: TemplateStore
  readonly media: MediaStore
  readonly tasks: TaskStore
  readonly dataRoot: string
  readonly attachmentsRoot: string

  constructor(dataRoot: string) {
    prepareUpgrade(dataRoot)
    this.dataRoot = dataRoot
    this.attachmentsRoot = join(dataRoot, 'attachments')
    this.db = new DatabaseSync(join(dataRoot, 'notes.db'))
    this.templates = new TemplateStore(this.db, this, work => this.transaction(work))
    this.media = new MediaStore(this.db, this.attachmentsRoot)
    this.tasks = new TaskStore(this.db, work => this.transaction(work))
    try {
      const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
      const upgrading = version < UPGRADE_VERSION &&
        Boolean(this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'notes'").get())
      this.db.exec('PRAGMA journal_mode = WAL;')
      this.db.exec('PRAGMA synchronous = NORMAL;')
      this.db.exec('PRAGMA foreign_keys = ON;')
      this.transaction(() => {
        this.migrate()
        this.media.migrate()
        this.templates.migrate()
        this.tasks.migrate()
        this.ensureDefaultProject()
        if (upgrading) {
          this.db.prepare('INSERT INTO upgrade_history(version, upgraded_at) VALUES (?, ?)')
            .run(UPGRADE_VERSION, nowIso())
        }
        if (version < UPGRADE_VERSION) this.db.exec(`PRAGMA user_version = ${UPGRADE_VERSION}`)
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close(): void {
    this.db.close()
  }

  checkpoint(): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS upgrade_history (
        version INTEGER PRIMARY KEY,
        upgraded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        archived_at TEXT,
        weekly_review_enabled INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
        note_date TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content_json TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}',
        content_html TEXT NOT NULL DEFAULT '',
        plain_text TEXT NOT NULL DEFAULT '',
        status TEXT,
        tags_text TEXT NOT NULL DEFAULT '',
        week_start TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL COLLATE NOCASE,
        created_at TEXT NOT NULL,
        UNIQUE(project_id, name)
      );

      CREATE TABLE IF NOT EXISTS note_tags (
        note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY(note_id, tag_id)
      );

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
        file_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notes_project_date ON notes(project_id, note_date, deleted_at);
      CREATE INDEX IF NOT EXISTS idx_notes_project_updated ON notes(project_id, updated_at);
      CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted_at);
      CREATE INDEX IF NOT EXISTS idx_tags_project ON tags(project_id);
      CREATE INDEX IF NOT EXISTS idx_attachments_project ON attachments(project_id);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_review
        ON notes(project_id, note_date)
        WHERE deleted_at IS NULL AND type = 'daily_review';

      CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_review
        ON notes(project_id, week_start)
        WHERE deleted_at IS NULL AND type = 'weekly_review';
    `)

    const projectColumns = this.db.prepare('PRAGMA table_info(projects)').all() as Row[]
    if (!projectColumns.some((column) => column.name === 'weekly_review_enabled')) {
      this.db.exec('ALTER TABLE projects ADD COLUMN weekly_review_enabled INTEGER NOT NULL DEFAULT 0;')
    }

    this.db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        title,
        plain_text,
        tags_text,
        content='notes',
        content_rowid='rowid',
        tokenize='trigram'
      );

      CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
        INSERT INTO notes_fts(rowid, title, plain_text, tags_text)
        VALUES (new.rowid, new.title, new.plain_text, new.tags_text);
      END;

      CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
        INSERT INTO notes_fts(notes_fts, rowid, title, plain_text, tags_text)
        VALUES ('delete', old.rowid, old.title, old.plain_text, old.tags_text);
      END;

      CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE OF title, plain_text, tags_text ON notes BEGIN
        INSERT INTO notes_fts(notes_fts, rowid, title, plain_text, tags_text)
        VALUES ('delete', old.rowid, old.title, old.plain_text, old.tags_text);
        INSERT INTO notes_fts(rowid, title, plain_text, tags_text)
        VALUES (new.rowid, new.title, new.plain_text, new.tags_text);
      END;
    `)

    this.migrateFtsFromExistingRows()
  }

  private migrateFtsFromExistingRows(): void {
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM notes_fts').get() as Row
    const notesCount = this.db.prepare('SELECT COUNT(*) AS count FROM notes').get() as Row
    if (Number(count.count) === 0 && Number(notesCount.count) > 0) {
      this.db.exec(`INSERT INTO notes_fts(notes_fts) VALUES ('rebuild');`)
    }
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;')
    try {
      const result = fn()
      this.db.exec('COMMIT;')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK;')
      throw error
    }
  }

  private ensureDefaultProject(): void {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM projects').get() as Row
    if (Number(row.count) > 0) return
    const createdAt = nowIso()
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO projects(id, name, color, sort_order, created_at, weekly_review_enabled)
         VALUES (?, ?, ?, 0, ?, 0)`
      )
      .run(id, '默认项目', '#116eb8', createdAt)
    this.setSetting('currentProjectId', id)
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as Row | undefined
    if (!row) return fallback
    return jsonParse<T>(String(row.value), fallback)
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings(key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, JSON.stringify(value))
  }

  getSettings(): AppSettings {
    return {
      trashRetentionDays: this.getSetting('trashRetentionDays', DEFAULT_SETTINGS.trashRetentionDays),
      quotaEnabled: this.getSetting('quotaEnabled', DEFAULT_SETTINGS.quotaEnabled),
      quotaBytes: this.getSetting('quotaBytes', DEFAULT_SETTINGS.quotaBytes),
      leftWidth: this.getSetting('leftWidth', DEFAULT_SETTINGS.leftWidth),
      pageMargin: this.getSetting('pageMargin', DEFAULT_SETTINGS.pageMargin),
      bodyFont: this.getSetting('bodyFont', DEFAULT_SETTINGS.bodyFont),
      bodyFontSize: this.getSetting('bodyFontSize', DEFAULT_SETTINGS.bodyFontSize),
      codeFont: this.getSetting('codeFont', DEFAULT_SETTINGS.codeFont),
      codeHighlight: this.getSetting('codeHighlight', DEFAULT_SETTINGS.codeHighlight),
      codeFontSize: this.getSetting('codeFontSize', DEFAULT_SETTINGS.codeFontSize),
      saveMode: this.getSetting('saveMode', DEFAULT_SETTINGS.saveMode),
      autoSaveSeconds: this.getSetting('autoSaveSeconds', DEFAULT_SETTINGS.autoSaveSeconds),
      currentProjectId: this.getSetting('currentProjectId', null),
      lastBackupAt: this.getSetting('lastBackupAt', null)
    }
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const fonts = ['bodyFont', 'codeFont'] as const
    const sizes = ['bodyFontSize', 'codeFontSize'] as const
    for (const key of fonts) {
      const value = patch[key]
      if (value === undefined) continue
      if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[;"{}\\\r\n]/.test(value)) {
        throw new Error('请选择有效字体')
      }
    }
    for (const key of sizes) {
      const value = patch[key]
      if (value !== undefined && (!Number.isFinite(value) || value < 8 || value > 128)) {
        throw new Error('字号必须在 8 至 128 像素之间')
      }
    }
    if (patch.trashRetentionDays !== undefined) {
      const days = Math.round(patch.trashRetentionDays)
      if (days < 1 || days > 3650) throw new Error('回收站保留天数必须在 1 至 3650 天之间')
      this.setSetting('trashRetentionDays', days)
    }
    if (patch.quotaEnabled !== undefined) this.setSetting('quotaEnabled', Boolean(patch.quotaEnabled))
    if (patch.quotaBytes !== undefined) {
      const bytes = Math.round(patch.quotaBytes)
      if (bytes < MIN_QUOTA_BYTES || bytes > MAX_QUOTA_BYTES) {
        throw new Error('存储上限必须在 500MB 至 100GB 之间')
      }
      this.setSetting('quotaBytes', bytes)
    }
    if (patch.leftWidth !== undefined) {
      this.setSetting('leftWidth', Math.min(620, Math.max(360, Math.round(patch.leftWidth))))
    }
    if (patch.pageMargin !== undefined) {
      this.setSetting('pageMargin', Math.min(160, Math.max(24, Math.round(patch.pageMargin))))
    }
    for (const key of [...fonts, ...sizes]) {
      if (patch[key] !== undefined) this.setSetting(key, patch[key])
    }
    if (patch.codeHighlight !== undefined) this.setSetting('codeHighlight', Boolean(patch.codeHighlight))
    if (patch.saveMode !== undefined) {
      this.setSetting('saveMode', patch.saveMode === 'manual' ? 'manual' : 'auto')
    }
    if (patch.autoSaveSeconds !== undefined) {
      this.setSetting('autoSaveSeconds', Math.min(60, Math.max(1, Math.round(patch.autoSaveSeconds))))
    }
    if (patch.currentProjectId !== undefined) this.setSetting('currentProjectId', patch.currentProjectId)
    if (patch.lastBackupAt !== undefined) this.setSetting('lastBackupAt', patch.lastBackupAt)
    return this.getSettings()
  }

  getCurrentDate(projectId: string): string {
    return this.getSetting(`currentDate:${projectId}`, localDateString())
  }

  setCurrentDate(projectId: string, date: string): void {
    this.setSetting(`currentDate:${projectId}`, normalizeDate(date))
  }

  getCurrentDateMap(projectIds: string[]): Record<string, string> {
    return Object.fromEntries(projectIds.map((id) => [id, this.getCurrentDate(id)]))
  }

  getWeeklyReviewSettings(projectIds: string[]): Record<string, boolean> {
    const rows = this.db
      .prepare(`SELECT id, weekly_review_enabled FROM projects WHERE id IN (${projectIds.map(() => '?').join(',') || 'NULL'})`)
      .all(...projectIds) as Row[]
    return Object.fromEntries(rows.map((row) => [String(row.id), Boolean(row.weekly_review_enabled)]))
  }

  listProjects(includeArchived = false): ProjectRecord[] {
    const sql = includeArchived
      ? 'SELECT * FROM projects ORDER BY archived_at IS NOT NULL, sort_order, created_at'
      : 'SELECT * FROM projects WHERE archived_at IS NULL ORDER BY sort_order, created_at'
    return (this.db.prepare(sql).all() as Row[]).map((row) => this.mapProject(row))
  }

  getProject(projectId: string): ProjectRecord | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Row | undefined
    return row ? this.mapProject(row) : null
  }

  createProject(input: CreateProjectInput): ProjectRecord {
    const name = input.name.trim()
    if (!name) throw new Error('项目名称不能为空')
    const max = this.db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM projects').get() as Row
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO projects(id, name, color, sort_order, created_at, weekly_review_enabled)
         VALUES (?, ?, ?, ?, ?, 0)`
      )
      .run(id, name.slice(0, 60), input.color || '#116eb8', Number(max.value) + 1, nowIso())
    const project = this.getProject(id)
    if (!project) throw new Error('项目创建失败')
    return project
  }

  updateProject(input: UpdateProjectInput): ProjectRecord {
    const project = this.getProject(input.id)
    if (!project) throw new Error('项目不存在')
    const name = input.name?.trim()
    if (input.name !== undefined && !name) throw new Error('项目名称不能为空')
    this.db
      .prepare(
        `UPDATE projects
         SET name = COALESCE(?, name),
             color = COALESCE(?, color),
             weekly_review_enabled = COALESCE(?, weekly_review_enabled)
         WHERE id = ?`
      )
      .run(
        input.name === undefined ? null : (name ?? '').slice(0, 60),
        input.color ?? null,
        input.weeklyReviewEnabled === undefined ? null : input.weeklyReviewEnabled ? 1 : 0,
        input.id
      )
    return this.getProject(input.id) as ProjectRecord
  }

  archiveProject(projectId: string): void {
    const active = this.listProjects(false)
    if (active.length <= 1) throw new Error('至少需要保留一个活动项目')
    const project = this.getProject(projectId)
    if (!project) throw new Error('项目不存在')
    this.db.prepare('UPDATE projects SET archived_at = ? WHERE id = ?').run(nowIso(), projectId)
    const settings = this.getSettings()
    if (settings.currentProjectId === projectId) {
      const next = active.find((item) => item.id !== projectId)
      if (next) this.setSetting('currentProjectId', next.id)
    }
  }

  restoreProject(projectId: string): void {
    this.db.prepare('UPDATE projects SET archived_at = NULL WHERE id = ?').run(projectId)
  }

  deleteProject(projectId: string): void {
    const active = this.listProjects(false)
    const project = this.getProject(projectId)
    if (!project) throw new Error('项目不存在')
    if (!project.archivedAt && active.length <= 1) throw new Error('至少需要保留一个活动项目')
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM notes WHERE project_id = ?').get(projectId) as Row
    if (Number(count.count) > 0) throw new Error('项目内仍有笔记，只能归档，不能永久删除')
    if (this.db.prepare('SELECT 1 FROM tasks WHERE project_id=?').get(projectId)) {
      throw new Error('项目内仍有待办，请先归档项目或删除待办')
    }
    if (this.db.prepare('SELECT 1 FROM note_templates WHERE project_id=?').get(projectId)) {
      throw new Error('项目内仍有模板，请先归档项目、将模板改为全局或删除模板')
    }
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
    const settings = this.getSettings()
    if (settings.currentProjectId === projectId) {
      const next = this.listProjects(false)[0]
      this.setSetting('currentProjectId', next?.id ?? null)
    }
  }

  setCurrentProject(projectId: string): void {
    const project = this.getProject(projectId)
    if (!project) throw new Error('项目不存在')
    if (project.archivedAt) throw new Error('归档项目不能设为当前项目')
    this.setSetting('currentProjectId', projectId)
  }

  listNotes(query: NoteListQuery): NoteSummary[] {
    const params: any[] = [query.projectId]
    let sql = `
      SELECT n.*,
        COALESCE(GROUP_CONCAT(t.name, char(31)), '') AS tag_names
      FROM notes n
      LEFT JOIN note_tags nt ON nt.note_id = n.id
      LEFT JOIN tags t ON t.id = nt.tag_id
      WHERE n.project_id = ? AND ${query.deleted ? 'n.deleted_at IS NOT NULL' : 'n.deleted_at IS NULL'}
    `
    if (query.date) {
      sql += ' AND n.note_date = ?'
      params.push(normalizeDate(query.date))
    }
    if (query.type && query.type !== 'all') {
      sql += ' AND n.type = ?'
      params.push(query.type)
    }
    sql += `
      GROUP BY n.id
      ORDER BY
        CASE WHEN n.type = 'daily_review' THEN 0 WHEN n.type = 'weekly_review' THEN 1 ELSE 2 END,
        n.created_at ASC
    `
    return (this.db.prepare(sql).all(...params) as Row[]).map((row) => this.mapSummary(row))
  }

  getNote(noteId: string): NoteRecord | null {
    const row = this.db
      .prepare(
        `SELECT n.*, COALESCE(GROUP_CONCAT(t.name, char(31)), '') AS tag_names
         FROM notes n
         LEFT JOIN note_tags nt ON nt.note_id = n.id
         LEFT JOIN tags t ON t.id = nt.tag_id
         WHERE n.id = ?
         GROUP BY n.id`
      )
      .get(noteId) as Row | undefined
    if (!row) return null
    const summary = this.mapSummary(row)
    const contentJson = jsonParse<Record<string, unknown>>(String(row.content_json), {type: 'doc', content: []})
    identifyBoxes(contentJson)
    indexDocument(noteId, summary.title, contentJson)
    return {
      ...summary,
      contentJson,
      contentHtml: String(row.content_html ?? ''),
      plainText: String(row.plain_text ?? ''),
      attachments: this.listAttachments(noteId)
    }
  }

  referenceIndex(project: string) {
    return this.db.prepare('SELECT id, title, content_json FROM notes WHERE project_id=? AND deleted_at IS NULL')
      .all(project).map(row => indexDocument(String(row.id), String(row.title), jsonParse(String(row.content_json), {})))
  }

  saveNote(input: SaveNoteInput, attach?: (id: string) => void): NoteRecord {
    const project = this.getProject(input.projectId)
    if (!project || project.archivedAt) throw new Error('当前项目不可用')
    if (!NOTE_TYPE_META[input.type]) throw new Error('笔记类型无效')
    const noteDate = normalizeDate(input.noteDate)
    const quickTitle =
      input.type === 'quick' ? Array.from(input.plainText.trim()).slice(0, 50).join('') : ''
    const title =
      quickTitle || input.title.trim().slice(0, 200) || NOTE_TYPE_META[input.type].defaultTitle
    const tags = [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 20)
    const tagsText = tags.join('\n')
    const status = this.normalizeStatus(input.type, input.status)
    const weekStart =
      input.type === 'weekly_review'
        ? input.weekStart
          ? weekStartForDate(input.weekStart)
          : weekStartForDate(noteDate)
        : null
    const savedDate = input.type === 'weekly_review' && weekStart ? weekEndForStart(weekStart) : noteDate
    const timestamp = nowIso()

    try {
      return this.transaction(() => {
        let id = input.id
        if (id) {
          const existing = this.db.prepare('SELECT id FROM notes WHERE id = ?').get(id) as Row | undefined
          if (!existing) throw new Error('笔记不存在')
          this.db
            .prepare(
              `UPDATE notes SET
                project_id = ?, note_date = ?, type = ?, title = ?, content_json = ?,
                content_html = ?, plain_text = ?, status = ?, tags_text = ?, week_start = ?,
                updated_at = ?
               WHERE id = ?`
            )
            .run(
              input.projectId,
              savedDate,
              input.type,
              title,
              JSON.stringify(input.contentJson),
              input.contentHtml,
              input.plainText,
              status,
              tagsText,
              weekStart,
              timestamp,
              id
            )
        } else {
          id = randomUUID()
          this.db
            .prepare(
              `INSERT INTO notes(
                id, project_id, note_date, type, title, content_json, content_html,
                plain_text, status, tags_text, week_start, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              id,
              input.projectId,
              savedDate,
              input.type,
              title,
              JSON.stringify(input.contentJson),
              input.contentHtml,
              input.plainText,
              status,
              tagsText,
              weekStart,
              timestamp,
              timestamp
            )
        }
        this.syncTags(id, input.projectId, tags)
        attach?.(id)
        this.tasks.sync(id, input.projectId, savedDate, structuredClone(input.contentJson), input.contentHtml)
        const note = this.getNote(id)
        if (!note) throw new Error('笔记保存失败')
        return note
      })
    } catch (error) {
      if (String(error).includes('UNIQUE constraint failed')) {
        if (input.type === 'daily_review') throw new Error('该项目当天已经存在一篇每日复盘')
        if (input.type === 'weekly_review') throw new Error('该项目本周已经存在一篇周复盘')
      }
      throw error
    }
  }

  private normalizeStatus(type: NoteType, status: NoteStatus): NoteStatus {
    if (type === 'question') {
      return status === 'resolved' ? 'resolved' : 'open'
    }
    if (type === 'mistake') {
      return status === 'mastered' ? 'mastered' : 'review'
    }
    return null
  }

  private syncTags(noteId: string, projectId: string, tags: string[]): void {
    this.db.prepare('DELETE FROM note_tags WHERE note_id = ?').run(noteId)
    for (const name of tags) {
      let tag = this.db
        .prepare('SELECT id FROM tags WHERE project_id = ? AND name = ? COLLATE NOCASE')
        .get(projectId, name) as Row | undefined
      if (!tag) {
        const id = randomUUID()
        this.db
          .prepare('INSERT INTO tags(id, project_id, name, created_at) VALUES (?, ?, ?, ?)')
          .run(id, projectId, name, nowIso())
        tag = { id }
      }
      this.db
        .prepare('INSERT OR IGNORE INTO note_tags(note_id, tag_id) VALUES (?, ?)')
        .run(noteId, String(tag.id))
    }
  }

  moveNote(input: MoveNoteInput): NoteRecord {
    const note = this.getNote(input.noteId)
    if (!note) throw new Error('笔记不存在')
    const project = this.getProject(input.projectId)
    if (!project || project.archivedAt) throw new Error('目标项目不可用')
    const targetDate = normalizeDate(input.noteDate)
    const date = note.type === 'weekly_review' ? weekEndForStart(weekStartForDate(targetDate)) : targetDate
    const weekStart = note.type === 'weekly_review' ? weekStartForDate(targetDate) : null
    const tags = note.tags
    try {
      this.transaction(() => {
        this.db
          .prepare(
            'UPDATE notes SET project_id = ?, note_date = ?, week_start = ?, updated_at = ? WHERE id = ?'
          )
          .run(input.projectId, date, weekStart, nowIso(), input.noteId)
        this.db
          .prepare('UPDATE attachments SET project_id = ? WHERE note_id = ?')
          .run(input.projectId, input.noteId)
        this.syncTags(input.noteId, input.projectId, tags)
        this.db
          .prepare('UPDATE notes SET tags_text = ? WHERE id = ?')
          .run(tags.join('\n'), input.noteId)
      })
    } catch (error) {
      if (String(error).includes('UNIQUE constraint failed')) {
        throw new Error('目标位置已经存在同类型的每日或周复盘')
      }
      throw error
    }
    const moved = this.getNote(input.noteId)
    if (!moved) throw new Error('笔记移动失败')
    return moved
  }

  deleteNote(noteId: string): void {
    const result = this.db
      .prepare('UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(nowIso(), nowIso(), noteId)
    if (Number(result.changes) === 0) throw new Error('笔记不存在或已经删除')
  }

  restoreNote(noteId: string): void {
    const note = this.getNote(noteId)
    if (!note || !note.deletedAt) throw new Error('回收站中没有这篇笔记')
    try {
      this.db.prepare('UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(nowIso(), noteId)
    } catch (error) {
      if (String(error).includes('UNIQUE')) {
        throw new Error('该日期已存在同类型的每日或周复盘，无法恢复')
      }
      throw error
    }
  }

  permanentlyDeleteNote(noteId: string): void {
    const row = this.db.prepare('SELECT id, deleted_at FROM notes WHERE id = ?').get(noteId) as Row | undefined
    if (!row) return
    if (!row.deleted_at) throw new Error('只能永久删除回收站中的笔记')
    const paths = this.attachmentPathsForNotes([noteId])
    this.transaction(() => {
      this.db.prepare('DELETE FROM notes WHERE id = ?').run(noteId)
    })
    this.removeAttachmentFiles(paths)
  }

  emptyTrash(projectId: string): number {
    const ids = (this.db
      .prepare('SELECT id FROM notes WHERE project_id = ? AND deleted_at IS NOT NULL')
      .all(projectId) as Row[]).map((row) => String(row.id))
    if (ids.length === 0) return 0
    const paths = this.attachmentPathsForNotes(ids)
    this.transaction(() => {
      for (const id of ids) this.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
    })
    this.removeAttachmentFiles(paths)
    return ids.length
  }

  purgeExpiredTrash(): number {
    const days = this.getSettings().trashRetentionDays
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    // No note can expire before a full retention period has passed since upgrade.
    const upgrade = this.db.prepare('SELECT upgraded_at FROM upgrade_history WHERE version = ?').get(UPGRADE_VERSION)
    if (upgrade && cutoff <= String(upgrade.upgraded_at)) return 0
    const ids = (this.db
      .prepare('SELECT id FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?')
      .all(cutoff) as Row[]).map((row) => String(row.id))
    if (ids.length === 0) return 0
    const paths = this.attachmentPathsForNotes(ids)
    this.transaction(() => {
      for (const id of ids) this.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
    })
    this.removeAttachmentFiles(paths)
    return ids.length
  }

  private attachmentPathsForNotes(noteIds: string[]): string[] {
    if (noteIds.length === 0) return []
    return (
      this.db
        .prepare(`SELECT relative_path FROM attachments WHERE note_id IN (${noteIds.map(() => '?').join(',')})`)
        .all(...noteIds) as Row[]
    ).flatMap(row => {
      try { return [managedPath(this.attachmentsRoot, String(row.relative_path))] }
      catch { return [] } // Missing or outside managed storage: leave it untouched.
    })
  }

  private removeAttachmentFiles(paths: string[]): void {
    for (const path of paths) {
      try {
        rmSync(path, { force: true })
      } catch {
        // Orphaned attachment cleanup can be retried by storage maintenance.
      }
    }
  }

  listTags(projectId: string): TagRecord[] {
    return (
      this.db
        .prepare(
          `SELECT t.id, t.project_id, t.name, COUNT(n.id) AS note_count
           FROM tags t
           LEFT JOIN note_tags nt ON nt.tag_id = t.id
           LEFT JOIN notes n ON n.id = nt.note_id AND n.deleted_at IS NULL
           WHERE t.project_id = ?
           GROUP BY t.id
           HAVING COUNT(n.id) > 0
           ORDER BY t.name COLLATE NOCASE`
        )
        .all(projectId) as Row[]
    ).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      name: String(row.name),
      noteCount: Number(row.note_count)
    }))
  }

  searchNotes(query: SearchQuery): NoteSummary[] {
    const value = query.query.trim()
    if (!value) return this.listNotes({ projectId: query.projectId, type: query.type })
    const params: any[] = [query.projectId]
    const ocrMatch = 'SELECT a.note_id FROM image_ocr o JOIN attachments a ON a.id = o.attachment_id WHERE instr(lower(o.text), lower(?)) > 0'
    let sql: string
    if ([...value].length >= 3) {
      const ftsQuery = `"${value.replace(/"/g, '""')}"`
      sql = `
        SELECT n.*, COALESCE(GROUP_CONCAT(t.name, char(31)), '') AS tag_names
        FROM notes n
        LEFT JOIN note_tags nt ON nt.note_id = n.id
        LEFT JOIN tags t ON t.id = nt.tag_id
        WHERE n.project_id = ? AND n.deleted_at IS NULL
          AND (n.rowid IN (SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?) OR n.id IN (${ocrMatch}))
      `
      params.push(ftsQuery, value)
    } else {
      const like = `%${value}%`
      sql = `
        SELECT n.*, COALESCE(GROUP_CONCAT(t.name, char(31)), '') AS tag_names
        FROM notes n
        LEFT JOIN note_tags nt ON nt.note_id = n.id
        LEFT JOIN tags t ON t.id = nt.tag_id
        WHERE n.project_id = ? AND n.deleted_at IS NULL
          AND (n.title LIKE ? OR n.plain_text LIKE ? OR n.tags_text LIKE ? OR n.id IN (${ocrMatch}))
      `
      params.push(like, like, like, value)
    }
    if (query.type && query.type !== 'all') {
      sql += ' AND n.type = ?'
      params.push(query.type)
    }
    sql += ' GROUP BY n.id ORDER BY n.note_date DESC, n.updated_at DESC LIMIT 100'
    return (this.db.prepare(sql).all(...params) as Row[]).map((row) => this.mapSummary(row))
  }

  getOrCreateDailyReview(projectId: string, date: string): NoteRecord {
    const noteDate = normalizeDate(date)
    const existing = this.db
      .prepare(
        `SELECT id FROM notes
         WHERE project_id = ? AND note_date = ? AND type = 'daily_review' AND deleted_at IS NULL`
      )
      .get(projectId, noteDate) as Row | undefined
    if (existing) return this.getNote(String(existing.id)) as NoteRecord
    const template = this.dailyReviewTemplate()
    return this.saveNote({
      projectId,
      noteDate,
      type: 'daily_review',
      title: `${noteDate.slice(5, 7)}月${noteDate.slice(8, 10)}日学习复盘`,
      status: null,
      tags: [],
      ...template
    })
  }

  getOrCreateWeeklyReview(projectId: string, weekStartInput: string): NoteRecord {
    const weekStart = weekStartForDate(weekStartInput)
    const existing = this.db
      .prepare(
        `SELECT id FROM notes
         WHERE project_id = ? AND week_start = ? AND type = 'weekly_review' AND deleted_at IS NULL`
      )
      .get(projectId, weekStart) as Row | undefined
    if (existing) return this.getNote(String(existing.id)) as NoteRecord
    const summary = this.weeklySummary(projectId, weekStart)
    const template = this.weeklyReviewTemplate(weekStart, summary)
    return this.saveNote({
      projectId,
      noteDate: weekEndForStart(weekStart),
      type: 'weekly_review',
      title: `${weekStart.slice(5, 7)}月${weekStart.slice(8, 10)}日起本周复盘`,
      status: null,
      tags: [],
      weekStart,
      ...template
    })
  }

  private dailyReviewTemplate(): TemplateContent {
    return this.templateFromSections([
      ['今日学习', '记录今天学习的内容、完成情况和投入时间。'],
      ['关键收获', '写下最重要的 1 至 3 个收获。'],
      ['还没解决的问题', '记录仍然模糊、没有理解或需要继续查证的问题。'],
      ['明天第一步', '只写明天开始行动的第一步，避免计划过大。']
    ])
  }

  private weeklyReviewTemplate(
    weekStart: string,
    summary: { activeDays: number; noteCount: number; openQuestions: number; reviewMistakes: number }
  ): TemplateContent {
    return this.templateFromSections([
      [
        '本周概览',
        `${weekStart} 起这一周，共记录 ${summary.activeDays} 天、${summary.noteCount} 篇笔记；待解决疑问 ${summary.openQuestions} 个，待复习易错点 ${summary.reviewMistakes} 个。`
      ],
      ['本周最大收获', '从本周的每日复盘、学习 Tip 和学习摘要中提炼最重要的收获。'],
      ['仍然薄弱的环节', '写出反复出现的问题，以及下周需要重新练习的部分。'],
      ['下周行动', '安排下周最重要的三件事，并写清第一步。']
    ])
  }

  private templateFromSections(sections: [string, string][]): TemplateContent {
    const jsonContent: Record<string, unknown>[] = []
    let html = ''
    const plain: string[] = []
    for (const [heading, paragraph] of sections) {
      jsonContent.push({
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: heading }]
      })
      jsonContent.push({
        type: 'paragraph',
        content: [{ type: 'text', text: paragraph }]
      })
      html += `<h2>${escapeHtml(heading)}</h2><p>${escapeHtml(paragraph)}</p>`
      plain.push(heading, paragraph)
    }
    return {
      contentJson: { type: 'doc', content: jsonContent },
      contentHtml: html,
      plainText: plain.join('\n\n')
    }
  }

  private weeklySummary(
    projectId: string,
    weekStart: string
  ): { activeDays: number; noteCount: number; openQuestions: number; reviewMistakes: number } {
    const weekEnd = weekEndForStart(weekStart)
    const counts = this.db
      .prepare(
        `SELECT COUNT(DISTINCT note_date) AS active_days,
                COUNT(*) AS note_count,
                SUM(CASE WHEN type = 'question' AND status = 'open' THEN 1 ELSE 0 END) AS open_questions,
                SUM(CASE WHEN type = 'mistake' AND status = 'review' THEN 1 ELSE 0 END) AS review_mistakes
         FROM notes
         WHERE project_id = ? AND deleted_at IS NULL AND note_date BETWEEN ? AND ?`
      )
      .get(projectId, weekStart, weekEnd) as Row
    return {
      activeDays: Number(counts.active_days ?? 0),
      noteCount: Number(counts.note_count ?? 0),
      openQuestions: Number(counts.open_questions ?? 0),
      reviewMistakes: Number(counts.review_mistakes ?? 0)
    }
  }

  listAttachments(noteId: string): AttachmentRecord[] {
    return (this.db.prepare('SELECT * FROM attachments WHERE note_id = ? ORDER BY created_at').all(noteId) as Row[]).map(
      (row) => this.mapAttachment(row)
    )
  }

  createAttachmentRecord(input: {
    id: string
    noteId: string
    projectId: string
    fileName: string
    relativePath: string
    mimeType: string
    sizeBytes: number
  }): AttachmentRecord {
    const createdAt = nowIso()
    this.db
      .prepare(
        `INSERT INTO attachments(id, note_id, project_id, file_name, relative_path, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.id,
        input.noteId,
        input.projectId,
        input.fileName,
        input.relativePath,
        input.mimeType,
        input.sizeBytes,
        createdAt
      )
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(input.id) as Row
    return this.mapAttachment(row)
  }

  getAttachmentByRelativePath(relativePath: string): AttachmentRecord | null {
    const row = this.db.prepare('SELECT * FROM attachments WHERE relative_path = ?').get(relativePath) as Row | undefined
    return row ? this.mapAttachment(row) : null
  }

  getStorageUsage(): StorageUsage {
    const settings = this.getSettings()
    const databaseBytes = ['notes.db', 'notes.db-wal', 'notes.db-shm'].reduce((sum, name) => {
      const path = join(this.dataRoot, name)
      return sum + (existsSync(path) ? statSync(path).size : 0)
    }, 0)
    const attachmentRows = this.db.prepare('SELECT * FROM attachments').all() as Row[]
    const attachmentBytes = attachmentRows.reduce((sum, row) => {
      const path = join(this.attachmentsRoot, String(row.relative_path).replace(/^attachments[\\/]/, ''))
      return sum + (existsSync(path) ? statSync(path).size : Number(row.size_bytes ?? 0))
    }, 0)
    const totalBytes = databaseBytes + attachmentBytes
    const limitBytes = settings.quotaEnabled ? settings.quotaBytes : null
    const percent = limitBytes ? Math.round((totalBytes / limitBytes) * 1000) / 10 : 0
    const warning: StorageUsage['warning'] = storageWarningForUsage(totalBytes, limitBytes)
    const trashContent = this.db
      .prepare(
        `SELECT COALESCE(SUM(
           LENGTH(CAST(content_json AS BLOB)) +
           LENGTH(CAST(content_html AS BLOB)) +
           LENGTH(CAST(plain_text AS BLOB))
         ), 0) AS bytes
         FROM notes WHERE deleted_at IS NOT NULL`
      )
      .get() as Row
    const trashAttachments = this.db
      .prepare(
        `SELECT COALESCE(SUM(a.size_bytes), 0) AS bytes
         FROM attachments a JOIN notes n ON n.id = a.note_id
         WHERE n.deleted_at IS NOT NULL`
      )
      .get() as Row
    const projectRows = this.db
      .prepare(
        `SELECT p.id, p.name,
          COUNT(DISTINCT CASE WHEN n.deleted_at IS NULL THEN n.id END) AS note_count,
          COALESCE(SUM(CASE WHEN n.deleted_at IS NULL THEN
            LENGTH(CAST(n.content_json AS BLOB)) +
            LENGTH(CAST(n.content_html AS BLOB)) +
            LENGTH(CAST(n.plain_text AS BLOB))
          ELSE 0 END), 0) AS content_bytes,
          COALESCE((SELECT SUM(a.size_bytes) FROM attachments a WHERE a.project_id = p.id), 0) AS attachment_bytes
         FROM projects p
         LEFT JOIN notes n ON n.project_id = p.id
         GROUP BY p.id
         ORDER BY p.sort_order`
      )
      .all() as Row[]
    const projects: StorageProjectUsage[] = projectRows.map((row) => {
      const contentBytes = Number(row.content_bytes ?? 0)
      const projectAttachmentBytes = Number(row.attachment_bytes ?? 0)
      return {
        projectId: String(row.id),
        projectName: String(row.name),
        bytes: contentBytes + projectAttachmentBytes,
        attachmentBytes: projectAttachmentBytes,
        contentBytes,
        noteCount: Number(row.note_count ?? 0)
      }
    })
    return {
      totalBytes,
      limitBytes,
      quotaEnabled: settings.quotaEnabled,
      percent,
      warning,
      databaseBytes,
      attachmentBytes,
      trashBytes: Number(trashContent.bytes ?? 0) + Number(trashAttachments.bytes ?? 0),
      remainingBytes: limitBytes ? Math.max(0, limitBytes - totalBytes) : null,
      projects,
      calculatedAt: nowIso()
    }
  }

  ensureAttachmentCapacity(additionalBytes: number): void {
    const usage = this.getStorageUsage()
    if (usage.quotaEnabled && usage.limitBytes !== null && usage.totalBytes + additionalBytes > usage.limitBytes) {
      throw new Error('存储空间已达到上限，暂时不能添加图片附件；文字笔记仍可继续保存')
    }
  }

  updateStorageQuota(quota: StorageQuota): StorageUsage {
    this.updateSettings({ quotaEnabled: quota.enabled, quotaBytes: quota.bytes })
    return this.getStorageUsage()
  }

  private mapProject(row: Row): ProjectRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      color: String(row.color),
      sortOrder: Number(row.sort_order),
      createdAt: String(row.created_at),
      archivedAt: row.archived_at ? String(row.archived_at) : null,
      weeklyReviewEnabled: Boolean(row.weekly_review_enabled)
    }
  }

  private mapSummary(row: Row): NoteSummary {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      noteDate: String(row.note_date),
      type: String(row.type) as NoteType,
      title: String(row.title),
      excerpt: Array.from(String(row.plain_text ?? '').replace(/\s+/g, ' ').trim()).slice(0, 60).join(''),
      status: (row.status ?? null) as NoteStatus,
      tags: String(row.tag_names ?? '')
        .split(String.fromCharCode(31))
        .filter(Boolean),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
      weekStart: row.week_start ? String(row.week_start) : null
    }
  }

  private mapAttachment(row: Row): AttachmentRecord {
    const relativePath = String(row.relative_path)
    const protocolPath = relativePath.replace(/^attachments[\\/]/, '').split('\\').join('/')
    return {
      id: String(row.id),
      noteId: String(row.note_id),
      projectId: String(row.project_id),
      fileName: String(row.file_name),
      relativePath,
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      url: `my-notes-asset://attachments/${protocolPath.split('/').map(encodeURIComponent).join('/')}`,
      createdAt: String(row.created_at)
    }
  }
}
