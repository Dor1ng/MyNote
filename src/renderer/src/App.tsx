import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookMarked,
  HardDrive,
  Search,
  Settings,
  Sparkles,
  X
} from 'lucide-react'
import { format, parseISO, startOfWeek } from 'date-fns'
import { NOTE_TYPE_META } from '../../shared/constants'
import type {
  AppSettings,
  ExportFormat,
  NoteRecord,
  NoteSummary,
  NoteType,
  ProjectRecord,
  SaveNoteInput,
  StorageUsage,
  TagRecord,
  WorkbookSnapshot
} from '../../shared/types'
import { discardDraft, protectDrafts } from './editing/drafts'
import { activeDate, openTab, type Tabs } from './notebook/tabs'
import { TabStrip, useNotebook } from './notebook/Workspace'
import { TemplateLibrary } from './notebook/TemplateLibrary'
import type { Destination } from './notebook/References'
import type { TemplateInput } from '../../shared/notebook'
import { EditorPane } from './components/EditorPane'
import { ExportDialog } from './components/ExportDialog'
import { MoveNoteDialog } from './components/MoveNoteDialog'
import { NewNoteDialog } from './components/NewNoteDialog'
import { TaskCenter, useProjectTasks } from './tasks/TaskCenter'
import { syncSavedBoxes } from './tasks/checkbox'
import { QuickCaptureDialog } from './components/QuickCaptureDialog'
import { CombinedSidebar, type NavigationMode } from './components/CombinedSidebar'
import { ProjectDialog } from './components/ProjectDialog'
import { SettingsDialog } from './components/SettingsDialog'
import { ConfirmDialog } from './components/Modal'
import {
  extractErrorMessage,
  formatBytes,
  plainTextDocument,
  todayIso
} from './utils'

const api = window.notesApi

interface ToastState {
  id: number
  message: string
  tone: 'default' | 'error'
}

type ConfirmState =
  | {
      kind: 'note' | 'trash' | 'permanent' | 'batch'
      title: string
      message: string
      confirmLabel: string
      note?: NoteSummary
      notes?: NoteSummary[]
      permanent?: boolean
    }
  | null

export default function App() {
  const [snapshot, setSnapshot] = useState<WorkbookSnapshot | null>(null)
  const [selectedDate, setSelectedDate] = useState(todayIso())
  const [mode, setMode] = useState<NavigationMode>('day')
  const [typeFilter, setTypeFilter] = useState<NoteType | 'all'>('all')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [allProjectNotes, setAllProjectNotes] = useState<NoteSummary[]>([])
  const [tags, setTags] = useState<TagRecord[]>([])
  const [templates, setTemplates] = useState<TemplateInput | 'list' | null>(null)
  const collectionRequest = useRef(0)
  const [leftWidth, setLeftWidth] = useState(470)
  const [loading, setLoading] = useState(true)
  const [listLoading, setListLoading] = useState(false)
  const [settingsDialog, setSettingsDialog] = useState<'general' | 'storage' | 'changelog' | null>(null)
  const [projectDialog, setProjectDialog] = useState<'manage' | 'create' | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [newNoteDialogOpen, setNewNoteDialogOpen] = useState(false)
  const [taskDialog, setTaskDialog] = useState<'list' | 'new' | null>(null)
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false)
  const [confirmState, setConfirmState] = useState<ConfirmState>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const visibleLoadRequest = useRef(0)

  const currentProject = useMemo(() => {
    if (!snapshot) return null
    return (
      snapshot.activeProjects.find((project) => project.id === snapshot.settings.currentProjectId) ??
      snapshot.activeProjects[0] ??
      null
    )
  }, [snapshot])
  const book = useNotebook(currentProject?.id, allProjectNotes, mode === 'trash', showError)
  const { active: selectedNoteId, current: currentNote, select: setSelectedNoteId, setCurrent: setCurrentNote } = book
  const projectNotes = useMemo(() => allProjectNotes.filter(n => n.projectId === currentProject?.id && !n.deletedAt), [allProjectNotes,currentProject?.id])
  const taskState = useProjectTasks(currentProject?.id, allProjectNotes)

  useEffect(() => {
    void bootstrap()
    window.addEventListener('beforeunload', protectDrafts)
    return () => window.removeEventListener('beforeunload', protectDrafts)
  }, [])

  useEffect(() => {
    if (!snapshot || !currentProject) return
    setLeftWidth(snapshot.settings.leftWidth)
    if (mode === 'day') {
      setSelectedDate(snapshot.currentDateByProject[currentProject.id] ?? selectedDate)
    }
  }, [snapshot?.settings.currentProjectId])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchText.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [searchText])

  useEffect(() => {
    if (!currentProject) return
    void refreshProjectCollections(currentProject.id)
  }, [currentProject?.id])

  useEffect(() => {
    if (!currentProject) return
    void loadVisibleNotes()
  }, [currentProject?.id, selectedDate, mode, typeFilter, selectedTag, debouncedSearch])

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n' && currentProject) {
        event.preventDefault()
        void createNote('quick')
      }
    }
    window.addEventListener('keydown', handleKeyboard)
    return () => window.removeEventListener('keydown', handleKeyboard)
  }, [currentProject?.id, selectedDate])

  async function bootstrap() {
    try {
      const next = await api.getSnapshot()
      setSnapshot(next)
      const projectId = next.settings.currentProjectId
      if (projectId) setSelectedDate(next.currentDateByProject[projectId] ?? todayIso())
      setLeftWidth(next.settings.leftWidth)
    } catch (error) {
      showError(error)
    } finally {
      setLoading(false)
    }
  }

  async function refreshSnapshot(options: { keepDate?: boolean; projectId?: string } = {}) {
    const next = await api.getSnapshot()
    setSnapshot(next)
    setLeftWidth(next.settings.leftWidth)
    if (!options.keepDate && options.projectId) {
      setSelectedDate(next.currentDateByProject[options.projectId] ?? selectedDate)
    }
    return next
  }

  async function refreshProjectCollections(projectId: string) {
    const request = ++collectionRequest.current
    const [allNotes, nextTags] = await Promise.all([
      api.listNotes({ projectId }),
      api.listTags(projectId)
    ])
    if (request !== collectionRequest.current) return
    setAllProjectNotes(allNotes)
    setTags(nextTags)
  }

  async function loadVisibleNotes() {
    if (!currentProject) return
    const requestId = ++visibleLoadRequest.current
    setListLoading(true)
    try {
      let result: NoteSummary[] = []
      if (mode === 'trash') {
        result = await api.listNotes({ projectId: currentProject.id, deleted: true })
      } else if (mode === 'search') {
        result = debouncedSearch
          ? await api.searchNotes({ projectId: currentProject.id, query: debouncedSearch, type: typeFilter })
          : []
      } else if (mode === 'all') {
        result = await api.listNotes({ projectId: currentProject.id, type: typeFilter })
        result.sort((a, b) => b.noteDate.localeCompare(a.noteDate) || b.createdAt.localeCompare(a.createdAt))
      } else if (mode === 'tags') {
        result = await api.listNotes({ projectId: currentProject.id, type: typeFilter })
        result.sort((a, b) => b.noteDate.localeCompare(a.noteDate))
      } else {
        result = await api.listNotes({
          projectId: currentProject.id,
          date: selectedDate,
          type: typeFilter
        })
      }
      if (mode !== 'trash' && selectedTag) {
        result = result.filter((note) => note.tags.includes(selectedTag))
      }
      if (requestId !== visibleLoadRequest.current) return
      setNotes(result)
      setSelectedNoteId((previous) => {
        if (previous && result.some((note) => note.id === previous)) return previous
        return result[0]?.id ?? null
      })
    } catch (error) {
      if (requestId === visibleLoadRequest.current) showError(error)
    } finally {
      if (requestId === visibleLoadRequest.current) setListLoading(false)
    }
  }

  function switchWorkspace(next: Tabs) {
    book.setWorkspace(next)
    if (next.active === selectedNoteId) return
    const date = activeDate(next, projectNotes)
    if (date) showNoteDate(date)
  }

  function navigate(target: Destination, back = false) {
    const note = projectNotes.find(item => item.id === target.id)
    if (!note) return showToast('链接已失效，笔记已删除或移出当前项目', 'error')
    if (book.jump(target, back)) showNoteDate(note.noteDate)
  }

  function showNoteDate(date: string) {
    setTypeFilter('all')
    setSelectedTag(null)
    setSearchText('')
    setDebouncedSearch('')
    void selectDate(date).catch(showError)
  }

  async function selectDate(date: string) {
    if (!currentProject) return
    if (mode === 'trash') book.reset()
    setMode('day')
    setSelectedDate(date)
    setSnapshot((previous) =>
      previous
        ? {
            ...previous,
            currentDateByProject: {
              ...previous.currentDateByProject,
              [currentProject.id]: date
            }
          }
        : previous
    )
    await api.setCurrentDate(currentProject.id, date)
  }

  async function switchProject(projectId: string) {
    try {
      await api.setCurrentProject(projectId)
      await api.setCurrentDate(projectId, selectedDate)
      const next = await refreshSnapshot({ keepDate: true })
      setMode('day')
      setTypeFilter('all')
      setSelectedTag(null)
      setSearchText('')
      setDebouncedSearch('')
      setSelectedNoteId(null)
      setCurrentNote(null)
      setSelectedDate(next.currentDateByProject[projectId] ?? selectedDate)
    } catch (error) {
      showError(error)
    }
  }

  async function changeMode(nextMode: NavigationMode) {
    if ((nextMode === 'trash') !== (mode === 'trash')) book.reset()
    setMode(nextMode)
    if (nextMode !== 'all') setTypeFilter('all')
    if (nextMode !== 'tags') setSelectedTag(null)
    if (nextMode === 'search') {
      window.setTimeout(() => searchRef.current?.focus(), 0)
    }
  }

  async function createNote(type: NoteType) {
    if (!currentProject) return
    try {
      let note: NoteRecord
      if (type === 'daily_review') {
        note = await api.getOrCreateDailyReview(currentProject.id, selectedDate)
      } else {
        const template = plainTextDocument('')
        note = await api.saveNote({
          projectId: currentProject.id,
          noteDate: selectedDate,
          type,
          title: type === 'quick' ? '' : NOTE_TYPE_META[type].defaultTitle,
          status: type === 'question' ? 'open' : type === 'mistake' ? 'review' : null,
          tags: [],
          ...template
        })
      }
      setMode('day')
      setTypeFilter('all')
      await refreshAfterNoteChange()
      setSelectedDate(note.noteDate)
      setSelectedNoteId(note.id)
      setCurrentNote(note)
    } catch (error) {
      showError(error)
    }
  }

  async function quickCapture(text: string) {
    if (!currentProject) return
    try {
      const limitedText = Array.from(text.trim()).slice(0, 50).join('')
      const template = plainTextDocument(limitedText)
      const title = Array.from(limitedText.replace(/\s+/g, ' ')).slice(0, 50).join('')
      const note = await api.saveNote({
        projectId: currentProject.id,
        noteDate: selectedDate,
        type: 'quick',
        title,
        status: null,
        tags: [],
        ...template
      })
      setTypeFilter('all')
      await refreshAfterNoteChange()
      setSelectedNoteId(note.id)
      setCurrentNote(note)
      showToast('小记已保存')
    } catch (error) {
      showError(error)
    }
  }

  async function openWeeklyReview() {
    if (!currentProject) return
    try {
      const weekStart = format(startOfWeek(parseISO(selectedDate), { weekStartsOn: 1 }), 'yyyy-MM-dd')
      const note = await api.getOrCreateWeeklyReview(currentProject.id, weekStart)
      setMode('day')
      setTypeFilter('all')
      setSelectedDate(note.noteDate)
      await api.setCurrentDate(currentProject.id, note.noteDate)
      await refreshAfterNoteChange()
      setSelectedNoteId(note.id)
      setCurrentNote(note)
    } catch (error) {
      showError(error)
    }
  }

  async function refreshAfterNoteChange() {
    if (!currentProject) return
    await Promise.all([
      refreshProjectCollections(currentProject.id),
      api.getStorageUsage().then((storage) =>
        setSnapshot((previous) => (previous ? { ...previous, storage } : previous))
      )
    ])
    await loadVisibleNotes()
  }

  async function saveNote(input: SaveNoteInput): Promise<NoteRecord> {
    return api.saveNote(input)
  }

  function onNoteSaved(saved: NoteRecord) {
    setCurrentNote(saved)
    syncSavedBoxes(saved)
    setNotes((previous) =>
      previous.map((note) => (note.id === saved.id ? toSummary(saved) : note))
    )
    setAllProjectNotes((previous) =>
      previous.map((note) => (note.id === saved.id ? toSummary(saved) : note))
    )
    if (currentProject) {
      void api.listTags(currentProject.id).then(setTags)
      void api.getStorageUsage().then((storage) =>
        setSnapshot((previous) => (previous ? { ...previous, storage } : previous))
      )
    }
  }

  async function softDeleteNotes(items: NoteSummary[]) {
    if (items.length === 0) return
    try {
      await Promise.all(items.map((note) => api.deleteNote(note.id)))
      setConfirmState(null)
      if (currentNote && items.some((note) => note.id === currentNote.id)) {
        setSelectedNoteId(null)
        setCurrentNote(null)
      }
      await refreshAfterNoteChange()
      showToast(items.length > 1 ? `${items.length} 篇笔记已移入回收站` : '笔记已移入回收站')
    } catch (error) {
      showError(error)
    }
  }

  async function restoreCurrentNote() {
    if (!currentNote) return
    try {
      await api.restoreNote(currentNote.id)
      const restored = await api.getNote(currentNote.id)
      setCurrentNote(restored)
      setMode('day')
      setSelectedDate(restored?.noteDate ?? selectedDate)
      await refreshAfterNoteChange()
      showToast('笔记已恢复')
    } catch (error) {
      showError(error)
    }
  }

  async function permanentlyDeleteNotes(items: NoteSummary[]) {
    if (items.length === 0) return
    try {
      await Promise.all(items.map(async note => {
        await api.permanentlyDeleteNote(note.id)
        discardDraft(note.id)
      }))
      setConfirmState(null)
      if (currentNote && items.some((note) => note.id === currentNote.id)) {
        setSelectedNoteId(null)
        setCurrentNote(null)
      }
      await refreshAfterNoteChange()
      showToast(items.length > 1 ? `${items.length} 篇笔记已永久删除` : '笔记已永久删除')
    } catch (error) {
      showError(error)
    }
  }

  function requestDelete(note: NoteSummary, permanent: boolean) {
    setConfirmState({
      kind: permanent ? 'permanent' : 'note',
      title: permanent ? '永久删除笔记' : '删除笔记',
      message: permanent
        ? `“${note.title || note.excerpt || '这篇笔记'}”和其中的图片附件将被永久删除，此操作无法撤销。`
        : `“${note.title || note.excerpt || '这篇笔记'}”将移入回收站，可在保留期内恢复。`,
      confirmLabel: permanent ? '永久删除' : '移入回收站',
      note
    })
  }

  function requestBatchDelete(items: NoteSummary[], permanent: boolean) {
    if (items.length === 0) return
    setConfirmState({
      kind: 'batch',
      title: permanent ? '批量永久删除' : '批量删除',
      message: permanent
        ? `将永久删除选中的 ${items.length} 篇笔记及其图片附件，此操作无法撤销。`
        : `将选中的 ${items.length} 篇笔记移入回收站，可在保留期内恢复。`,
      confirmLabel: permanent ? `永久删除 ${items.length} 篇` : `移入回收站 ${items.length} 篇`,
      notes: items,
      permanent
    })
  }

  async function emptyCurrentTrash() {
    if (!currentProject) return
    try {
      const trash = await api.listNotes({ projectId: currentProject.id, deleted: true })
      const count = await api.emptyTrash(currentProject.id)
      trash.forEach(note => discardDraft(note.id))
      setConfirmState(null)
      setSelectedNoteId(null)
      setCurrentNote(null)
      await refreshAfterNoteChange()
      showToast(`已永久删除 ${count} 篇笔记`)
    } catch (error) {
      showError(error)
    }
  }

  async function moveNote(projectId: string, date: string) {
    if (!currentNote) return
    const moved = await api.moveNote({ noteId: currentNote.id, projectId, noteDate: date })
    await api.setCurrentProject(projectId)
    await api.setCurrentDate(projectId, date)
    const next = await refreshSnapshot({ keepDate: true })
    setSelectedDate(date)
    setMode('day')
    setSelectedTag(null)
    setTypeFilter('all')
    setSelectedNoteId(moved.id)
    setCurrentNote(moved)
    await refreshProjectCollections(projectId)
    if (!next.currentDateByProject[projectId]) {
      await api.setCurrentDate(projectId, date)
    }
    showToast('笔记已移动')
  }

  async function exportNotes(
    scope: 'note' | 'day' | 'range',
    formatType: ExportFormat,
    startDate?: string,
    endDate?: string
  ) {
    if (!currentProject || !currentNote) return
    const result = await api.exportNotes({
      projectId: currentProject.id,
      scope,
      format: formatType,
      noteId: currentNote.id,
      date: currentNote.noteDate,
      startDate,
      endDate
    })
    if (!result.canceled) showToast(`已导出到 ${result.path}`)
  }

  async function updateSettings(patch: Partial<AppSettings>) {
    const settings = await api.updateSettings(patch)
    setSnapshot((previous) => (previous ? { ...previous, settings } : previous))
    return settings
  }

  async function updateQuota(enabled: boolean, bytes: number): Promise<StorageUsage> {
    const storage = await api.updateStorageQuota({ enabled, bytes })
    setSnapshot((previous) => (previous ? { ...previous, storage } : previous))
    return storage
  }

  async function recalculateStorage(): Promise<StorageUsage> {
    const storage = await api.getStorageUsage()
    setSnapshot((previous) => (previous ? { ...previous, storage } : previous))
    return storage
  }

  async function backupNow() {
    const result = await api.backupNow()
    if (result.canceled) return
    await refreshSnapshot({ keepDate: true })
    if (result.path) showToast(`备份已保存到 ${result.path}`)
  }

  async function createProject(name: string, color: string): Promise<ProjectRecord> {
    const project = await api.createProject({ name, color })
    await api.setCurrentProject(project.id)
    await refreshSnapshot({ keepDate: true })
    setProjectDialog(null)
    setMode('day')
    showToast('项目已创建')
    return project
  }

  async function updateProject(
    project: ProjectRecord,
    patch: { name: string; color: string; weeklyReviewEnabled: boolean }
  ): Promise<ProjectRecord> {
    const updated = await api.updateProject({
      id: project.id,
      name: patch.name,
      color: patch.color,
      weeklyReviewEnabled: patch.weeklyReviewEnabled
    })
    await refreshSnapshot({ keepDate: true })
    showToast('项目设置已保存')
    return updated
  }

  async function archiveProject(projectId: string) {
    await api.archiveProject(projectId)
    await refreshSnapshot({ keepDate: true })
  }

  async function restoreProject(projectId: string) {
    await api.restoreProject(projectId)
    await refreshSnapshot({ keepDate: true })
  }

  async function deleteProject(projectId: string) {
    await api.deleteProject(projectId)
    await refreshSnapshot({ keepDate: true })
  }

  function beginResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    const startX = event.clientX
    const startValue = leftWidth
    let latestValue = startValue
    const onMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX
      latestValue = Math.min(620, Math.max(360, startValue + delta))
      setLeftWidth(latestValue)
    }
    const onUp = async () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try {
        await updateSettings({ leftWidth: latestValue })
      } catch (error) {
        showError(error)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function nudgePaneWidth(delta: number) {
    const next = Math.min(620, Math.max(360, leftWidth + delta))
    setLeftWidth(next)
    void updateSettings({ leftWidth: next })
  }

  function showToast(message: string, tone: 'default' | 'error' = 'default') {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    const next = { id: Date.now(), message, tone }
    setToast(next)
    toastTimer.current = window.setTimeout(() => {
      setToast((value) => (value?.id === next.id ? null : value))
    }, tone === 'error' ? 5200 : 3000)
  }

  function showError(error: unknown) {
    showToast(extractErrorMessage(error), 'error')
  }

  if (loading || !snapshot || !currentProject) {
    return (
      <div className="app-loading">
        <span className="app-logo large">
          <BookMarked size={24} />
        </span>
        <strong>正在打开我的笔记</strong>
        <span>准备本地数据库与项目…</span>
      </div>
    )
  }

  const storage = snapshot.storage
  const showStorageWarning = storage.warning !== 'none'

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <span className="app-logo">
            <BookMarked size={17} />
          </span>
          <div className="brand-copy">
            <strong>我的笔记</strong>
            <span>{currentProject.name}</span>
          </div>
        </div>

        <label className="global-search">
          <Search size={15} />
          <input
            ref={searchRef}
            value={searchText}
            placeholder={`在“${currentProject.name}”中搜索`}
            aria-label="搜索当前项目"
            onChange={(event) => {
              setSearchText(event.target.value)
              if (event.target.value.trim()) setMode('search')
              else if (mode === 'search') setMode('day')
            }}
          />
          {searchText ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setSearchText('')
                setMode('day')
              }}
            >
              <X size={14} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>

        <div className="topbar-actions">
          {showStorageWarning && (
            <button
              className={`storage-badge ${storage.warning}`}
              type="button"
              onClick={() => setSettingsDialog('storage')}
            >
              <HardDrive size={14} />
              <span>
                存储已用 {storage.percent}%
                <small>{formatBytes(storage.totalBytes)}</small>
              </span>
            </button>
          )}
          <button className="icon-button" type="button" aria-label="打开设置" onClick={() => setSettingsDialog('general')}>
            <Settings size={16} />
          </button>
        </div>
      </header>

      <div
        className={`workspace ${book.collapsed ? 'sidebar-hidden' : ''} ${listLoading ? 'is-loading' : ''}`}
        style={{ '--left-width': `${leftWidth}px` } as React.CSSProperties}
      >
        <CombinedSidebar
          snapshot={snapshot}
          project={currentProject}
          selectedDate={selectedDate}
          mode={mode}
          notes={notes}
          projectNotes={projectNotes}
          tags={tags}
          selectedNoteId={selectedNoteId}
          typeFilter={typeFilter}
          selectedTagName={selectedTag}
          searchQuery={debouncedSearch}
          onSelectDate={(date) => void selectDate(date)}
          onSwitchProject={(projectId) => void switchProject(projectId)}
          onNewProject={() => setProjectDialog('create')}
          onManageProjects={() => setProjectDialog('manage')}
          onOpenSettings={() => setSettingsDialog('general')}
          onModeChange={(next) => void changeMode(next)}
          onOpenWeeklyReview={() => void openWeeklyReview()}
          onTypeFilter={setTypeFilter}
          onTagFilter={setSelectedTag}
          onSelectNote={setSelectedNoteId}
          onOpenNewNoteDialog={() => setNewNoteDialogOpen(true)}
          tasks={taskState.tasks}
          onOpenTasks={() => setTaskDialog('list')}
          onOpenQuickCapture={() => setQuickCaptureOpen(true)}
          onDeleteNote={(note, permanent) => requestDelete(note, permanent)}
          onBatchDelete={(items, permanent) => requestBatchDelete(items, permanent)}
          onEmptyTrash={() =>
            setConfirmState({
              kind: 'trash',
              title: '清空回收站',
              message: '当前项目回收站中的笔记将被永久删除，此操作无法撤销。',
              confirmLabel: '清空回收站'
            })
          }
        />

        <div
          className="resize-handle"
          role="separator"
          aria-label="调整左侧栏宽度"
          aria-orientation="vertical"
          aria-valuemin={360}
          aria-valuemax={620}
          aria-valuenow={Math.round(leftWidth)}
          tabIndex={0}
          onPointerDown={beginResize}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') nudgePaneWidth(-8)
            if (event.key === 'ArrowRight') nudgePaneWidth(8)
          }}
          onDoubleClick={() => {
            setLeftWidth(470)
            void updateSettings({ leftWidth: 470 })
          }}
        />

        <section className="notebook">
          {mode !== 'trash' && <TabStrip book={book} notes={projectNotes} navigate={navigate} onSwitch={switchWorkspace}/>}
          <div className={book.panes.length === 2 ? 'notebook-pages split' : 'notebook-pages'}>
          {(book.panes.length ? book.panes : ['']).map(id => {
            const note = book.records[id]
            const focused = selectedNoteId === id
            const activate = () => { if (id && !focused) switchWorkspace(openTab(book.workspace,id)) }
            return <div key={id} className={'notebook-pane' + (focused ? ' active' : '')}
              onPointerDownCapture={activate} onFocusCapture={activate}>
              <EditorPane
                note={note?.projectId === currentProject.id ? note : null}
                focused={focused}
                projectNotes={projectNotes}
                index={book.index}
                destination={book.destination}
                onTemplate={setTemplates}
                onOpenNote={(id, blockId) => navigate({id,blockId},false)}
                project={currentProject}
                typography={snapshot.settings}
                pageMargin={snapshot.settings.pageMargin}
                onPageMarginChange={(value) => void updateSettings({ pageMargin: value })}
                saveMode={snapshot.settings.saveMode}
                autoSaveSeconds={snapshot.settings.autoSaveSeconds}
                onSave={saveNote}
                onSaved={onNoteSaved}
                onDelete={() => note && requestDelete(toSummary(note), false)}
                onRestore={() => void restoreCurrentNote()}
                onPermanentDelete={() => {
                  if (!currentNote) return
                  requestDelete(toSummary(currentNote), true)
                }}
                onMoveRequest={() => setMoveOpen(true)}
                onExportRequest={() => setExportOpen(true)}
                onShowToast={showToast}
              />
            </div>
          })}
          </div>
        </section>
      </div>

      {toast && (
        <div className={`toast ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <Sparkles size={15} />
          <span>{toast.message}</span>
          <button type="button" aria-label="关闭提示" onClick={() => setToast(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {settingsDialog && (
        <SettingsDialog
          settings={snapshot.settings}
          storage={storage}
          dataRoot={snapshot.dataRoot}
          initialTab={settingsDialog}
          onClose={() => setSettingsDialog(null)}
          onUpdateSettings={async (patch) => {
            const next = await updateSettings(patch)
            showToast('设置已保存')
            return next
          }}
          onUpdateQuota={updateQuota}
          onRecalculate={recalculateStorage}
          onOpenFolder={() => api.openDataFolder()}
          onEmptyTrash={async () => {
            await emptyCurrentTrash()
            const usage = await recalculateStorage()
            setSnapshot((previous) => (previous ? { ...previous, storage: usage } : previous))
          }}
          onBackup={backupNow}
          onShowToast={showToast}
        />
      )}

      {projectDialog && (
        <ProjectDialog
          snapshot={snapshot}
          currentProjectId={currentProject.id}
          initialCreate={projectDialog === 'create'}
          onClose={() => setProjectDialog(null)}
          onCreate={createProject}
          onUpdate={updateProject}
          onArchive={archiveProject}
          onRestore={restoreProject}
          onDelete={deleteProject}
          onShowToast={showToast}
        />
      )}

      {exportOpen && currentNote && (
        <ExportDialog
          key={currentNote.id}
          note={currentNote}
          project={currentProject}
          onClose={() => setExportOpen(false)}
          onExport={exportNotes}
        />
      )}

      {moveOpen && currentNote && (
        <MoveNoteDialog
          note={currentNote}
          projects={snapshot.activeProjects}
          currentProject={currentProject}
          onClose={() => setMoveOpen(false)}
          onMove={moveNote}
        />
      )}

      {newNoteDialogOpen && (
        <NewNoteDialog
          onTemplates={() => setTemplates('list')}
          onTask={() => setTaskDialog('new')}
          onClose={() => setNewNoteDialogOpen(false)}
          onSelect={(type) => void createNote(type)}
        />
      )}

      {templates && <TemplateLibrary project={currentProject.id} date={selectedDate} initial={templates}
        onClose={() => setTemplates(null)} onApply={async note => {
          setTemplates(null)
          setMode('day')
          setSelectedTag(null)
          setTypeFilter('all')
          await refreshAfterNoteChange()
          setSelectedDate(note.noteDate)
          setSelectedNoteId(note.id)
          setCurrentNote(note)
        }}/>}
      {taskDialog && (
        <TaskCenter
          key={currentProject.id}
          projectId={currentProject.id}
          projectName={currentProject.name}
          notes={allProjectNotes.filter(n => n.projectId === currentProject.id)}
          initialDate={taskDialog === 'new' ? selectedDate : undefined}
          {...taskState}
          onClose={() => setTaskDialog(null)}
          onSaved={saved => {
            onNoteSaved(saved)
          }}
          onOpen={target => {
            setTaskDialog(null)
            setTypeFilter('all')
            setSelectedTag(null)
            setSearchText('')
            setDebouncedSearch('')
            setSelectedNoteId(target.id)
            void selectDate(target.noteDate).catch(showError)
          }}
        />
      )}

      {quickCaptureOpen && (
        <QuickCaptureDialog
          date={selectedDate}
          onClose={() => setQuickCaptureOpen(false)}
          onSave={quickCapture}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          destructive
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            if (confirmState.kind === 'trash') {
              void emptyCurrentTrash()
            } else if (confirmState.kind === 'batch') {
              const items = confirmState.notes ?? []
              if (confirmState.permanent) void permanentlyDeleteNotes(items)
              else void softDeleteNotes(items)
            } else if (confirmState.note) {
              if (confirmState.kind === 'permanent') void permanentlyDeleteNotes([confirmState.note])
              else void softDeleteNotes([confirmState.note])
            }
          }}
        />
      )}
    </div>
  )
}

function toSummary(note: NoteRecord): NoteSummary {
  const { contentJson: _contentJson, contentHtml: _contentHtml, plainText: _plainText, attachments: _attachments, ...summary } =
    note
  return summary
}
