import type { NotebookApi } from './notebook'
import type { MediaApi } from './media'
import type { TaskApi } from './tasks'

export const NOTE_TYPES = [
  'quick',
  'daily_review',
  'tip',
  'question',
  'mistake',
  'summary',
  'weekly_review'
] as const

export type NoteType = (typeof NOTE_TYPES)[number]

export type NoteStatus = 'open' | 'resolved' | 'review' | 'mastered' | null

export interface ProjectRecord {
  id: string
  name: string
  color: string
  sortOrder: number
  createdAt: string
  archivedAt: string | null
  weeklyReviewEnabled: boolean
}

export interface TagRecord {
  id: string
  projectId: string
  name: string
  noteCount?: number
}

export interface NoteSummary {
  id: string
  projectId: string
  noteDate: string
  type: NoteType
  title: string
  excerpt: string
  status: NoteStatus
  tags: string[]
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  weekStart: string | null
}

export interface AttachmentRecord {
  id: string
  noteId: string
  projectId: string
  fileName: string
  relativePath: string
  mimeType: string
  sizeBytes: number
  url: string
  createdAt: string
}

export interface NoteRecord extends NoteSummary {
  contentJson: Record<string, unknown>
  contentHtml: string
  plainText: string
  attachments: AttachmentRecord[]
}

export interface AppSettings {
  trashRetentionDays: number
  quotaEnabled: boolean
  quotaBytes: number
  leftWidth: number
  pageMargin: number
  bodyFont: string
  bodyFontSize: number
  codeFont: string
  codeFontSize: number
  codeHighlight: boolean
  saveMode: 'auto' | 'manual'
  autoSaveSeconds: number
  currentProjectId: string | null
  lastBackupAt: string | null
}

export interface ProjectDateState {
  projectId: string
  date: string
}

export interface StorageProjectUsage {
  projectId: string
  projectName: string
  bytes: number
  attachmentBytes: number
  contentBytes: number
  noteCount: number
}

export interface StorageUsage {
  totalBytes: number
  limitBytes: number | null
  quotaEnabled: boolean
  percent: number
  warning: 'none' | 'warning' | 'critical' | 'full'
  databaseBytes: number
  attachmentBytes: number
  trashBytes: number
  remainingBytes: number | null
  projects: StorageProjectUsage[]
  calculatedAt: string
}

export interface StorageQuota {
  enabled: boolean
  bytes: number
}

export interface SaveNoteInput {
  id?: string
  projectId: string
  noteDate: string
  type: NoteType
  title: string
  contentJson: Record<string, unknown>
  contentHtml: string
  plainText: string
  status: NoteStatus
  tags: string[]
  weekStart?: string | null
}

export interface NoteListQuery {
  projectId: string
  date?: string
  deleted?: boolean
  type?: NoteType | 'all'
}

export interface SearchQuery {
  projectId: string
  query: string
  type?: NoteType | 'all'
}

export interface MoveNoteInput {
  noteId: string
  projectId: string
  noteDate: string
}

export type ExportFormat = 'md' | 'txt'
export type ExportScope = 'note' | 'day' | 'range'

export interface ExportRequest {
  projectId: string
  scope: ExportScope
  format: ExportFormat
  noteId?: string
  date?: string
  startDate?: string
  endDate?: string
}

export interface ExportResult {
  canceled: boolean
  path?: string
  fileCount?: number
}

export interface WorkbookSnapshot {
  projects: ProjectRecord[]
  activeProjects: ProjectRecord[]
  archivedProjects: ProjectRecord[]
  settings: AppSettings
  storage: StorageUsage
  currentDateByProject: Record<string, string>
  weeklyReviewEnabledByProject: Record<string, boolean>
  dataRoot: string
}

export interface CreateProjectInput {
  name: string
  color: string
}

export interface UpdateProjectInput {
  id: string
  name?: string
  color?: string
  weeklyReviewEnabled?: boolean
}

export interface SaveAttachmentInput {
  noteId: string
  projectId: string
  fileName: string
  mimeType: string
  bytes: Uint8Array
}

export interface AppApi extends MediaApi, TaskApi, NotebookApi {
  getSnapshot(): Promise<WorkbookSnapshot>
  setCurrentProject(projectId: string): Promise<void>
  setCurrentDate(projectId: string, date: string): Promise<void>
  createProject(input: CreateProjectInput): Promise<ProjectRecord>
  updateProject(input: UpdateProjectInput): Promise<ProjectRecord>
  archiveProject(projectId: string): Promise<void>
  restoreProject(projectId: string): Promise<void>
  deleteProject(projectId: string): Promise<void>
  listProjects(includeArchived?: boolean): Promise<ProjectRecord[]>
  listNotes(query: NoteListQuery): Promise<NoteSummary[]>
  getNote(noteId: string): Promise<NoteRecord | null>
  saveNote(input: SaveNoteInput): Promise<NoteRecord>
  moveNote(input: MoveNoteInput): Promise<NoteRecord>
  deleteNote(noteId: string): Promise<void>
  restoreNote(noteId: string): Promise<void>
  permanentlyDeleteNote(noteId: string): Promise<void>
  emptyTrash(projectId: string): Promise<number>
  listTags(projectId: string): Promise<TagRecord[]>
  searchNotes(query: SearchQuery): Promise<NoteSummary[]>
  getOrCreateDailyReview(projectId: string, date: string): Promise<NoteRecord>
  getOrCreateWeeklyReview(projectId: string, weekStart: string): Promise<NoteRecord>
  saveAttachment(input: SaveAttachmentInput): Promise<AttachmentRecord>
  exportNotes(request: ExportRequest): Promise<ExportResult>
  backupNow(): Promise<ExportResult>
  getStorageUsage(): Promise<StorageUsage>
  updateStorageQuota(quota: StorageQuota): Promise<StorageUsage>
  updateSettings(settings: Partial<AppSettings>): Promise<AppSettings>
  openDataFolder(): Promise<void>
  getDataRoot(): Promise<string>
  openExternal(url: string): Promise<void>
}
