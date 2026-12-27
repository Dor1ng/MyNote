import type { TemplateInput } from '../shared/notebook'
import { ipcMain } from 'electron'
import type { TaskInput } from '../shared/tasks'
import type {
  CreateProjectInput,
  ExportRequest,
  MoveNoteInput,
  NoteListQuery,
  SaveAttachmentInput,
  SaveNoteInput,
  SearchQuery,
  StorageQuota,
  UpdateProjectInput,
  AppSettings
} from '../shared/types'
import { NotesDatabase } from './database'
import { WorkspaceService } from './workspace'

export function registerIpc(db: NotesDatabase, workspace: WorkspaceService): void {
  ipcMain.handle('notebook:index', (_, project: string) => db.referenceIndex(project))
  ipcMain.handle('templates:list', (_, project: string) => db.templates.list(project))
  ipcMain.handle('templates:get', (_, project: string, id: string) => db.templates.get(project, id))
  ipcMain.handle('templates:save', (_, project: string, input: TemplateInput) => db.templates.save(project, input))
  ipcMain.handle('templates:remove', (_, project: string, id: string) => db.templates.remove(project, id))
  ipcMain.handle('templates:apply', (_, project: string, id: string, date: string) => db.templates.apply(project, id, date))
  ipcMain.handle('tasks:list', (_, project: string) => db.tasks.list(project))
  ipcMain.handle('tasks:save', (_, project: string, task: TaskInput, id?: string) => db.tasks.save(project, task, id))
  ipcMain.handle('tasks:remove', (_, project: string, id: string) => db.tasks.remove(project, id))
  ipcMain.handle('tasks:toggle', (_, project: string, id: string, done: boolean, date: string) => {
    const noteId = db.tasks.toggle(project, id, done, date)
    return noteId ? db.getNote(noteId) : null
  })
  ipcMain.handle('app:getSnapshot', () => workspace.getSnapshot())
  ipcMain.handle('app:setCurrentProject', (_event, projectId: string) => db.setCurrentProject(projectId))
  ipcMain.handle('app:setCurrentDate', (_event, projectId: string, date: string) =>
    db.setCurrentDate(projectId, date)
  )
  ipcMain.handle('project:list', (_event, includeArchived = false) => db.listProjects(includeArchived))
  ipcMain.handle('project:create', (_event, input: CreateProjectInput) => db.createProject(input))
  ipcMain.handle('project:update', (_event, input: UpdateProjectInput) => db.updateProject(input))
  ipcMain.handle('project:archive', (_event, projectId: string) => db.archiveProject(projectId))
  ipcMain.handle('project:restore', (_event, projectId: string) => db.restoreProject(projectId))
  ipcMain.handle('project:delete', (_event, projectId: string) => db.deleteProject(projectId))

  ipcMain.handle('notes:list', (_event, query: NoteListQuery) => db.listNotes(query))
  ipcMain.handle('notes:get', (_event, noteId: string) => db.getNote(noteId))
  ipcMain.handle('notes:save', (_event, input: SaveNoteInput) => db.saveNote(input))
  ipcMain.handle('notes:move', (_event, input: MoveNoteInput) => db.moveNote(input))
  ipcMain.handle('notes:delete', (_event, noteId: string) => db.deleteNote(noteId))
  ipcMain.handle('notes:restore', (_event, noteId: string) => db.restoreNote(noteId))
  ipcMain.handle('notes:permanentlyDelete', (_event, noteId: string) => db.permanentlyDeleteNote(noteId))
  ipcMain.handle('notes:emptyTrash', (_event, projectId: string) => db.emptyTrash(projectId))
  ipcMain.handle('notes:search', (_event, query: SearchQuery) => db.searchNotes(query))
  ipcMain.handle('notes:getOrCreateDailyReview', (_event, projectId: string, date: string) =>
    db.getOrCreateDailyReview(projectId, date)
  )
  ipcMain.handle('notes:getOrCreateWeeklyReview', (_event, projectId: string, weekStart: string) =>
    db.getOrCreateWeeklyReview(projectId, weekStart)
  )
  ipcMain.handle('tags:list', (_event, projectId: string) => db.listTags(projectId))

  ipcMain.handle('attachments:save', (_event, input: SaveAttachmentInput) => workspace.saveAttachment(input))
  ipcMain.handle('media:read', (_, note, id) => db.media.read(note, id))
  ipcMain.handle('media:ocr', (_, note, id, text) => db.media.saveOcr(note, id, text))
  ipcMain.handle('media:marks', (_, note, id) => db.media.marks(note, id))
  ipcMain.handle('media:saveMark', (_, note, id, mark) => db.media.saveMark(note, id, mark))
  ipcMain.handle('media:deleteMark', (_, note, id, markId) => db.media.deleteMark(note, id, markId))
  ipcMain.handle('pdf:preview', (_, request) => workspace.previewPdf(request))
  ipcMain.handle('pdf:save', (_, token) => workspace.savePdf(token))
  ipcMain.handle('pdf:discard', (_, token) => workspace.discardPdf(token))
  ipcMain.handle('export:notes', (_event, request: ExportRequest) => workspace.exportNotes(request))
  ipcMain.handle('backup:now', () => workspace.backupNow())
  ipcMain.handle('storage:getUsage', () => db.getStorageUsage())
  ipcMain.handle('storage:updateQuota', (_event, quota: StorageQuota) => db.updateStorageQuota(quota))
  ipcMain.handle('settings:update', (_event, settings: Partial<AppSettings>) => db.updateSettings(settings))
  ipcMain.handle('app:openDataFolder', () => workspace.openDataFolder())
  ipcMain.handle('app:getDataRoot', () => db.dataRoot)
  ipcMain.handle('app:openExternal', (_event, url: string) => workspace.openExternal(url))
}
