import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { MarkDraft, PdfMark } from '../shared/media'

const fraction = z.number().min(0).max(1)
const markSchema = z.object({
  id: z.string().uuid().optional(), page: z.number().int().positive(),
  text: z.string().max(100000), comment: z.string().max(10000),
  rects: z.array(z.object({ x: fraction, y: fraction, w: fraction, h: fraction })).max(10000)
}).refine(mark => mark.comment.trim() || mark.text.trim())

export function managedPath(root: string, relative: string) {
  if (!/^attachments[/\\][^:/\\]+\.(?:pdf|png|jpg|jpeg|webp|gif)$/i.test(relative)) throw new Error('附件路径无效')
  const candidate = join(root, relative.slice(12))
  if (!lstatSync(candidate).isFile()) throw new Error('附件必须是本地文件')
  const path = realpathSync(candidate)
  if (dirname(path) !== realpathSync(root)) throw new Error('附件不在受管目录中')
  return path
}

export class MediaStore {
  constructor(private db: DatabaseSync, private root: string) {}

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS image_ocr (
        attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
        text TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pdf_marks (
        id TEXT PRIMARY KEY, attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
        page INTEGER NOT NULL, text TEXT NOT NULL, comment TEXT NOT NULL, rects TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_pdf_marks ON pdf_marks(attachment_id, page);
    `)
  }

  imagePath(file: string) {
    const relative = 'attachments/' + file
    const row = this.db.prepare('SELECT mime_type FROM attachments WHERE relative_path IN (?, ?)')
      .get(relative, 'attachments\\' + file)
    if (!row || !/^image\/(png|jpeg|webp|gif)$/.test(String(row.mime_type))) throw new Error('图片不存在')
    return managedPath(this.root, relative)
  }

  private asset(noteId: string, id: string, kind?: 'image' | 'pdf') {
    const row = this.db.prepare(`SELECT a.relative_path, a.mime_type, o.text FROM attachments a
      JOIN notes n ON n.id=a.note_id AND n.project_id=a.project_id
      LEFT JOIN image_ocr o ON o.attachment_id=a.id
      WHERE a.note_id=? AND a.id=? AND n.deleted_at IS NULL`).get(noteId, id)
    const actual = row?.mime_type === 'application/pdf' ? 'pdf'
      : /^image\/(png|jpeg|webp|gif)$/.test(String(row?.mime_type)) ? 'image' : null
    if (!row || !actual || (kind && kind !== actual)) throw new Error('附件不存在或不属于当前笔记')
    return { path: managedPath(this.root, String(row.relative_path)), ocr: String(row.text ?? '') }
  }

  read(noteId: string, id: string) {
    const { path, ocr } = this.asset(noteId, id)
    return { bytes: readFileSync(path), ocr }
  }

  saveOcr(noteId: string, id: string, text: string) {
    this.asset(noteId, id, 'image')
    this.db.prepare('INSERT OR REPLACE INTO image_ocr VALUES (?, ?)').run(id, z.string().max(2000000).parse(text))
  }

  marks(noteId: string, id: string): PdfMark[] {
    this.asset(noteId, id, 'pdf')
    return this.db.prepare('SELECT * FROM pdf_marks WHERE attachment_id=? ORDER BY page, rowid').all(id)
      .map(row => ({ id: String(row.id), page: Number(row.page), text: String(row.text),
        comment: String(row.comment), rects: JSON.parse(String(row.rects)) }))
  }

  saveMark(noteId: string, attachment: string, input: MarkDraft): PdfMark {
    this.asset(noteId, attachment, 'pdf')
    const mark = markSchema.parse(input)
    const id = mark.id ?? randomUUID()
    if (mark.id) {
      const result = this.db.prepare('UPDATE pdf_marks SET comment=? WHERE attachment_id=? AND id=?')
        .run(mark.comment, attachment, id)
      if (!result.changes) throw new Error('批注不存在')
      return this.marks(noteId, attachment).find(item => item.id === id)!
    }
    this.db.prepare('INSERT INTO pdf_marks VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, attachment, mark.page, mark.text, mark.comment, JSON.stringify(mark.rects))
    return { ...mark, id }
  }

  deleteMark(noteId: string, attachment: string, id: string) {
    this.asset(noteId, attachment, 'pdf')
    this.db.prepare('DELETE FROM pdf_marks WHERE attachment_id=? AND id=?').run(attachment, id)
  }
}
