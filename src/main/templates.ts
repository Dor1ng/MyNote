import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { NotesDatabase } from './database'
import { visitContent, type TemplateInfo, type TemplateInput } from '../shared/notebook'
import { NOTE_TYPES } from '../shared/types'
import type { PdfMark } from '../shared/media'

interface Asset {
  key: string
  fileName: string
  mimeType: string
  bytes: Uint8Array
  ocr: string
  marks: PdfMark[]
}

function rewriteImages(content: TemplateInput, mapping: Map<string, string>) {
  visitContent(content.contentJson, node => {
    if (node.type === 'image' && node.attrs && mapping.has(node.attrs.src)) {
      node.attrs.src = mapping.get(node.attrs.src)
    }
  })
  for (const [src, replacement] of mapping) content.contentHtml = content.contentHtml.replaceAll(src, () => replacement)
}

function asData(asset: Asset) {
  return 'data:' + asset.mimeType + ';base64,' + Buffer.from(asset.bytes).toString('base64')
}

export class TemplateStore {
  constructor(private db: DatabaseSync, private notes: NotesDatabase, private transaction: <T>(work: () => T) => T) {}

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS note_templates (
        id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS template_assets (
        template_id TEXT REFERENCES note_templates(id) ON DELETE CASCADE,
        key TEXT, meta TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(template_id,key)
      );
    `)
  }

  list(project: string): TemplateInfo[] {
    return this.db.prepare('SELECT id, project_id, name, type FROM note_templates WHERE project_id=? OR project_id IS NULL ORDER BY name')
      .all(project).map(row => ({ id: String(row.id), name: String(row.name), global: row.project_id == null, type: row.type as TemplateInfo['type'] }))
  }

  private read(project: string, id: string): TemplateInput {
    const row = this.db.prepare('SELECT payload FROM note_templates WHERE id=? AND (project_id=? OR project_id IS NULL)').get(id, project)
    if (!row) throw new Error('当前项目中找不到模板')
    return JSON.parse(String(row.payload))
  }

  private assets(id: string): Asset[] {
    return this.db.prepare('SELECT meta, bytes FROM template_assets WHERE template_id=?').all(id)
      .map(row => ({ ...JSON.parse(String(row.meta)), bytes: row.bytes }))
  }

  get(project: string, id: string) {
    const doc = this.read(project, id)
    const images = this.assets(id).filter(a => a.mimeType.startsWith('image/'))
    rewriteImages(doc, new Map(images.map(a => [a.key, asData(a)])))
    return doc
  }

  save(project: string, input: TemplateInput): TemplateInfo {
    if (input.id) this.read(project, input.id)
    const id = input.id || randomUUID()
    const name = input.name.trim().slice(0, 100)
    if (!name) throw new Error('请填写模板名称')
    if (!NOTE_TYPES.includes(input.type)) throw new Error('笔记类型无效')
    if (input.type === 'quick' && Array.from(input.plainText).length > 50) throw new Error('小记模板最多 50 字，请缩短正文或选择其他类型')
    const info = { id, name, global: input.global, type: input.type }
    const doc = { ...info, contentJson: structuredClone(input.contentJson), contentHtml: input.contentHtml,
      plainText: input.plainText, tags: input.tags }
    const urls = new Set<string>()
    visitContent(doc.contentJson, node => { if (node.type === 'image' && node.attrs?.src) urls.add(node.attrs.src) })
    const assets: Asset[] = []
    const mapping = new Map<string,string>()
    if (input.sourceId) {
      const note = this.notes.getNote(input.sourceId)
      if (!note || note.deletedAt || note.projectId !== project) throw new Error('源笔记不可用')
      for (const file of note.attachments) {
        const pdf = file.mimeType === 'application/pdf'
        if (!pdf && !urls.has(file.url)) continue
        const key = 'template-asset:' + randomUUID()
        assets.push({ key, fileName: file.fileName, mimeType: file.mimeType, ...this.notes.media.read(note.id, file.id),
          marks: pdf ? this.notes.media.marks(note.id, file.id) : [] })
        mapping.set(file.url, key)
      }
    } else if (input.id) {
      for (const asset of this.assets(id)) {
        if (asset.mimeType !== 'application/pdf') {
          const url = asData(asset)
          if (!urls.has(url)) continue
          mapping.set(url, asset.key)
        }
        assets.push(asset)
      }
    }
    for (const url of urls) {
      if (mapping.has(url)) continue
      const match = /^data:(image\/(png|jpeg|gif|webp));base64,([a-zA-Z0-9+/=]+)$/.exec(url)
      if (!match) throw new Error('模板图片不可用，请在源笔记中重新插入')
      const bytes = Buffer.from(match[3], 'base64')
      if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error('模板图片为空或超过 50 MB')
      const key = 'template-asset:' + randomUUID()
      assets.push({ key, fileName: '模板图片.' + match[2], mimeType: match[1], bytes, ocr: '', marks: [] })
      mapping.set(url, key)
    }
    rewriteImages(doc, mapping)
    const size = assets.reduce((sum, a) => sum + a.bytes.byteLength, 0)
    const oldSize = this.db.prepare('SELECT SUM(length(bytes)) AS size FROM template_assets WHERE template_id=?').get(id)
    if (size > Number(oldSize?.size)) this.notes.ensureAttachmentCapacity(size - Number(oldSize?.size))
    this.transaction(() => {
      this.db.prepare('INSERT OR REPLACE INTO note_templates VALUES (?,?,?,?,?)')
        .run(id, input.global ? null : project, name, info.type, JSON.stringify(doc))
      const insert = this.db.prepare('INSERT INTO template_assets VALUES (?,?,?,?)')
      for (const {bytes, ...meta} of assets) insert.run(id, meta.key, JSON.stringify(meta), bytes)
    })
    return info
  }

  remove(project: string, id: string) {
    this.read(project, id)
    this.db.prepare('DELETE FROM note_templates WHERE id=?').run(id)
  }

  apply(project: string, id: string, date: string) {
    const doc = this.read(project, id)
    const assets = this.assets(id)
    const files = assets.map(asset => {
      const fileId = randomUUID()
      const name = fileId + '.' + asset.mimeType.split('/')[1]
      return { asset, fileId, name, path: join(this.notes.attachmentsRoot, name) }
    })
    if (files.length) {
      this.notes.ensureAttachmentCapacity(assets.reduce((sum, a) => sum + a.bytes.byteLength, 0))
      mkdirSync(this.notes.attachmentsRoot, {recursive: true})
    }
    rewriteImages(doc, new Map(files.map(f => [f.asset.key, 'my-notes-asset://attachments/' + f.name])))
    const written: string[] = []
    try {
      return this.notes.saveNote({
        projectId: project, noteDate: date, type: doc.type, title: doc.name, status: null, tags: doc.tags,
        contentJson: doc.contentJson, contentHtml: doc.contentHtml, plainText: doc.plainText
      }, noteId => {
        for (const { asset, fileId, name, path } of files) {
          writeFileSync(path, asset.bytes, { flag: 'wx' })
          written.push(path)
          this.notes.createAttachmentRecord({ id: fileId, noteId, projectId: project, fileName: asset.fileName,
            relativePath: 'attachments/' + name, mimeType: asset.mimeType, sizeBytes: asset.bytes.byteLength })
          if (asset.ocr) this.notes.media.saveOcr(noteId, fileId, asset.ocr)
          for (const mark of asset.marks) this.notes.media.saveMark(noteId, fileId, { ...mark, id: undefined })
        }
      })
    } catch (error) {
      for (const path of written) rmSync(path, {force:true})
      throw error
    }
  }
}
