import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi } from '../shared/types'

const api: AppApi = {
  listTasks: project => ipcRenderer.invoke('tasks:list', project),
  saveTask: (project, task, id) => ipcRenderer.invoke('tasks:save', project, task, id),
  toggleTask: (project, id, done, date) => ipcRenderer.invoke('tasks:toggle', project, id, done, date),
  removeTask: (project, id) => ipcRenderer.invoke('tasks:remove', project, id),
  getSnapshot: () => ipcRenderer.invoke('app:getSnapshot'),
  setCurrentProject: (projectId) => ipcRenderer.invoke('app:setCurrentProject', projectId),
  setCurrentDate: (projectId, date) => ipcRenderer.invoke('app:setCurrentDate', projectId, date),
  createProject: (input) => ipcRenderer.invoke('project:create', input),
  updateProject: (input) => ipcRenderer.invoke('project:update', input),
  archiveProject: (projectId) => ipcRenderer.invoke('project:archive', projectId),
  restoreProject: (projectId) => ipcRenderer.invoke('project:restore', projectId),
  deleteProject: (projectId) => ipcRenderer.invoke('project:delete', projectId),
  listProjects: (includeArchived) => ipcRenderer.invoke('project:list', includeArchived),
  listNotes: (query) => ipcRenderer.invoke('notes:list', query),
  getNote: (noteId) => ipcRenderer.invoke('notes:get', noteId),
  saveNote: (input) => ipcRenderer.invoke('notes:save', input),
  moveNote: (input) => ipcRenderer.invoke('notes:move', input),
  deleteNote: (noteId) => ipcRenderer.invoke('notes:delete', noteId),
  restoreNote: (noteId) => ipcRenderer.invoke('notes:restore', noteId),
  permanentlyDeleteNote: (noteId) => ipcRenderer.invoke('notes:permanentlyDelete', noteId),
  emptyTrash: (projectId) => ipcRenderer.invoke('notes:emptyTrash', projectId),
  listTags: (projectId) => ipcRenderer.invoke('tags:list', projectId),
  searchNotes: (query) => ipcRenderer.invoke('notes:search', query),
  getOrCreateDailyReview: (projectId, date) =>
    ipcRenderer.invoke('notes:getOrCreateDailyReview', projectId, date),
  getOrCreateWeeklyReview: (projectId, weekStart) =>
    ipcRenderer.invoke('notes:getOrCreateWeeklyReview', projectId, weekStart),
  saveAttachment: (input) => ipcRenderer.invoke('attachments:save', input),
  readMedia: (note, id) => ipcRenderer.invoke('media:read', note, id),
  saveOcr: (note, id, text) => ipcRenderer.invoke('media:ocr', note, id, text),
  pdfMarks: (note, id) => ipcRenderer.invoke('media:marks', note, id),
  savePdfMark: (note, id, mark) => ipcRenderer.invoke('media:saveMark', note, id, mark),
  deletePdfMark: (note, id, markId) => ipcRenderer.invoke('media:deleteMark', note, id, markId),
  previewPdf: request => ipcRenderer.invoke('pdf:preview', request),
  savePdf: token => ipcRenderer.invoke('pdf:save', token),
  discardPdf: token => ipcRenderer.invoke('pdf:discard', token),
  exportNotes: (request) => ipcRenderer.invoke('export:notes', request),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  getStorageUsage: () => ipcRenderer.invoke('storage:getUsage'),
  updateStorageQuota: (quota) => ipcRenderer.invoke('storage:updateQuota', quota),
  updateSettings: (settings) => ipcRenderer.invoke('settings:update', settings),
  openDataFolder: () => ipcRenderer.invoke('app:openDataFolder'),
  getDataRoot: () => ipcRenderer.invoke('app:getDataRoot'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
}

contextBridge.exposeInMainWorld('notesApi', api)
