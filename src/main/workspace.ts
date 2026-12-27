import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BrowserWindow, dialog, shell, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { format } from 'date-fns'
import type {
  AttachmentRecord,
  ExportRequest,
  ExportResult,
  NoteRecord,
  SaveAttachmentInput,
  StorageUsage
} from '../shared/types'
import { NotesDatabase } from './database'
import { normalizeDate, sanitizeFileName } from './utils'
import { createBackupArchive } from './backup'
import { pdfNotes, printNotes } from './pdf'
import type { PdfRequest } from '../shared/media'
import { renderExportDocument, resolveExportNotes } from './export-format'

const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif'
}

export class WorkspaceService {
  constructor(private readonly db: NotesDatabase) {}

  getSnapshot(): {
    projects: ReturnType<NotesDatabase['listProjects']>
    activeProjects: ReturnType<NotesDatabase['listProjects']>
    archivedProjects: ReturnType<NotesDatabase['listProjects']>
    settings: ReturnType<NotesDatabase['getSettings']>
    storage: StorageUsage
    currentDateByProject: Record<string, string>
    weeklyReviewEnabledByProject: Record<string, boolean>
    dataRoot: string
  } {
    const projects = this.db.listProjects(true)
    const activeProjects = projects.filter((project) => !project.archivedAt)
    const storedSettings = this.db.getSettings()
    const currentProjectExists = activeProjects.some((project) => project.id === storedSettings.currentProjectId)
    const currentProjectId = currentProjectExists ? storedSettings.currentProjectId : activeProjects[0]?.id ?? null
    if (currentProjectId !== storedSettings.currentProjectId) {
      this.db.setSetting('currentProjectId', currentProjectId)
    }
    const settings = this.db.getSettings()
    return {
      projects,
      activeProjects,
      archivedProjects: projects.filter((project) => Boolean(project.archivedAt)),
      settings: { ...settings, currentProjectId },
      storage: this.db.getStorageUsage(),
      currentDateByProject: this.db.getCurrentDateMap(projects.map((project) => project.id)),
      weeklyReviewEnabledByProject: Object.fromEntries(
        projects.map((project) => [project.id, project.weeklyReviewEnabled])
      ),
      dataRoot: this.db.dataRoot
    }
  }

  saveAttachment(input: SaveAttachmentInput): AttachmentRecord {
    const note = this.db.getNote(input.noteId)
    if (!note || note.projectId !== input.projectId) throw new Error('目标笔记不存在')
    const mimeType = input.mimeType.toLowerCase()
    const isPdf = mimeType === 'application/pdf'
    const extension = isPdf ? '.pdf' : Object.hasOwn(IMAGE_MIME_EXTENSIONS, mimeType) && IMAGE_MIME_EXTENSIONS[mimeType]
    if (!extension) throw new Error('仅支持 PDF 和 PNG、JPEG、WebP、GIF 图片')
    const bytes = Buffer.from(input.bytes)
    if (isPdf && bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('文件不是有效的 PDF')
    if (bytes.byteLength <= 0) throw new Error('附件内容为空')
    if (bytes.byteLength > 50 * 1024 * 1024) throw new Error('单个附件不能超过 50MB')
    this.db.ensureAttachmentCapacity(bytes.byteLength)
    mkdirSync(this.db.attachmentsRoot, { recursive: true })
    const id = randomUUID()
    const originalName = sanitizeFileName(input.fileName || `image${extension}`, `image${extension}`)
    const storedFileName = `${id}${extension}`
    const relativePath = `attachments/${storedFileName}`
    const absolutePath = join(this.db.attachmentsRoot, storedFileName)
    writeFileSync(absolutePath, bytes)
    try {
      return this.db.createAttachmentRecord({
        id,
        noteId: input.noteId,
        projectId: input.projectId,
        fileName: originalName,
        relativePath,
        mimeType,
        sizeBytes: bytes.byteLength
      })
    } catch (error) {
      rmSync(absolutePath, { force: true })
      throw error
    }
  }

  private previews = new Map<string, { bytes: Buffer; name: string }>()

  async previewPdf(request: PdfRequest) {
    const notes = pdfNotes(this.db, request)
    const bytes = await printNotes(this.db, notes, request)
    const token = randomUUID()
    const title = request.scope === 'note' ? notes[0].title : this.db.getProject(request.projectId)!.name
    const name = notes[0].noteDate + '_' + sanitizeFileName(title) + '.pdf'
    // Bound abandoned previews, including after reloading the renderer.
    if (this.previews.size >= 3) this.previews.delete(this.previews.keys().next().value!)
    this.previews.set(token, { bytes, name })
    return { token, bytes }
  }

  discardPdf(token: string) {
    this.previews.delete(token)
  }

  async savePdf(token: string): Promise<ExportResult> {
    const preview = this.previews.get(token)
    if (!preview) throw new Error('请重新预览')
    const result = await this.showSaveDialog({ title: '保存 PDF', defaultPath: preview.name,
      filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (!result.filePath || result.canceled) return { canceled: true }
    const path = /\.pdf$/i.test(result.filePath) ? result.filePath : result.filePath + '.pdf'
    writeFileSync(path, preview.bytes)
    this.discardPdf(token)
    return { canceled: false, path, fileCount: 1 }
  }

  async exportNotes(request: ExportRequest): Promise<ExportResult> {
    const project = this.db.getProject(request.projectId)
    if (!project) throw new Error('项目不存在')
    const extension = request.format === 'md' ? '.md' : '.txt'
    const allNotes = this.db.listNotes({ projectId: request.projectId })

    if (request.scope === 'note') {
      if (!request.noteId) throw new Error('未指定要导出的笔记')
      const note = this.db.getNote(request.noteId)
      if (!note || note.projectId !== request.projectId || note.deletedAt) throw new Error('笔记不存在')
      const result = await this.showSaveDialog({
        title: '导出笔记',
        defaultPath: `${note.noteDate}_${sanitizeFileName(note.title)}${extension}`,
        filters: [{ name: request.format === 'md' ? 'Markdown' : '纯文本', extensions: [request.format] }]
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      const outputPath = result.filePath.endsWith(extension) ? result.filePath : `${result.filePath}${extension}`
      const assetsDir = join(dirname(outputPath), 'assets')
      this.writeExportFile(outputPath, resolveExportNotes(this.db, [note]), request.format, project.name, assetsDir)
      return { canceled: false, path: outputPath, fileCount: 1 }
    }

    const folder = await this.showOpenDialog({
      title: request.scope === 'day' ? '选择当天笔记导出位置' : '选择日期范围导出位置',
      properties: ['openDirectory', 'createDirectory']
    })
    if (folder.canceled || !folder.filePaths[0]) return { canceled: true }

    if (request.scope === 'day') {
      if (!request.date) throw new Error('未指定日期')
      const date = normalizeDate(request.date)
      const notes = allNotes
        .filter((note) => note.noteDate === date)
        .map((note) => this.db.getNote(note.id))
        .filter((note): note is NoteRecord => Boolean(note))
      if (notes.length === 0) throw new Error('当天没有可导出的笔记')
      const filePath = join(folder.filePaths[0], `${date}_${sanitizeFileName(project.name)}${extension}`)
      this.writeExportFile(filePath, resolveExportNotes(this.db, notes), request.format, project.name, join(folder.filePaths[0], 'assets'))
      return { canceled: false, path: filePath, fileCount: 1 }
    }

    if (!request.startDate || !request.endDate) throw new Error('请选择完整的日期范围')
    const startDate = normalizeDate(request.startDate)
    const endDate = normalizeDate(request.endDate)
    if (startDate > endDate) throw new Error('开始日期不能晚于结束日期')
    const notes = allNotes
      .filter((note) => note.noteDate >= startDate && note.noteDate <= endDate)
      .map((note) => this.db.getNote(note.id))
      .filter((note): note is NoteRecord => Boolean(note))
    if (notes.length === 0) throw new Error('所选范围内没有笔记')
    const directory = join(
      folder.filePaths[0],
      `${sanitizeFileName(project.name)}_${startDate}_至_${endDate}`
    )
    mkdirSync(directory, { recursive: true })
    const byDate = new Map<string, NoteRecord[]>()
    for (const note of resolveExportNotes(this.db, notes)) {
      const list = byDate.get(note.noteDate) ?? []
      list.push(note)
      byDate.set(note.noteDate, list)
    }
    let count = 0
    const assetsDir = join(directory, 'assets')
    for (const [date, dayNotes] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const filePath = join(directory, `${date}_${sanitizeFileName(project.name)}${extension}`)
      this.writeExportFile(filePath, dayNotes, request.format, project.name, assetsDir)
      count += 1
    }
    return { canceled: false, path: directory, fileCount: count }
  }

  async backupNow(): Promise<ExportResult> {
    const timestamp = format(new Date(), 'yyyyMMdd-HHmmss')
    const result = await this.showSaveDialog({
      title: '备份我的笔记',
      defaultPath: `我的笔记备份-${timestamp}.zip`,
      filters: [{ name: 'Zip 压缩包', extensions: ['zip'] }]
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    this.db.checkpoint()
    createBackupArchive({
      databasePath: join(this.db.dataRoot, 'notes.db'),
      attachmentsRoot: this.db.attachmentsRoot,
      dataRoot: this.db.dataRoot,
      destination: result.filePath
    })
    this.db.updateSettings({ lastBackupAt: new Date().toISOString() })
    return { canceled: false, path: result.filePath, fileCount: 1 }
  }

  async openDataFolder(): Promise<void> {
    const error = await shell.openPath(this.db.dataRoot)
    if (error) throw new Error(error)
  }

  async openExternal(url: string): Promise<void> {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new Error('链接格式无效')
    }
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) throw new Error('不支持该链接类型')
    await shell.openExternal(parsed.toString())
  }

  private writeExportFile(
    filePath: string,
    notes: NoteRecord[],
    formatType: 'md' | 'txt',
    projectName: string,
    assetsDir: string
  ): void {
    writeFileSync(
      filePath,
      renderExportDocument(notes, formatType, projectName, assetsDir, this.db.dataRoot),
      'utf8'
    )
  }

  private parentWindow(): BrowserWindow | undefined {
    return BrowserWindow.getFocusedWindow() ?? undefined
  }

  private showSaveDialog(options: SaveDialogOptions) {
    const parent = this.parentWindow()
    return parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options)
  }

  private showOpenDialog(options: OpenDialogOptions) {
    const parent = this.parentWindow()
    return parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options)
  }
}
