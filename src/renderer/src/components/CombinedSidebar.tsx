import { useEffect, useMemo, useState } from 'react'
import {
  Archive,
  BookOpenText,
  CalendarDays,
  CheckSquare2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FolderKanban,
  Lightbulb,
  Library,
  ListChecks,
  NotebookPen,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Star,
  Trash2,
  X
} from 'lucide-react'
import { addDays, format, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type { NoteSummary, NoteType, ProjectRecord, TagRecord, WorkbookSnapshot } from '../../../shared/types'
import { formatChineseDate, formatShortDate, isDateInMonth, monthGrid, todayIso } from '../utils'

export type NavigationMode = 'day' | 'all' | 'tags' | 'trash' | 'search'

const TYPE_ICONS: Record<NoteType, typeof NotebookPen> = {
  quick: Sparkles,
  daily_review: NotebookPen,
  tip: Lightbulb,
  question: CircleHelp,
  mistake: RotateCcw,
  summary: BookOpenText,
  weekly_review: Star
}

interface CombinedSidebarProps {
  snapshot: WorkbookSnapshot
  project: ProjectRecord
  selectedDate: string
  mode: NavigationMode
  notes: NoteSummary[]
  projectNotes: NoteSummary[]
  tags: TagRecord[]
  selectedNoteId: string | null
  typeFilter: NoteType | 'all'
  selectedTagName: string | null
  searchQuery: string
  onSelectDate: (date: string) => void
  onSwitchProject: (projectId: string) => void
  onNewProject: () => void
  onManageProjects: () => void
  onOpenSettings: () => void
  onOpenWeeklyReview: () => void
  onModeChange: (mode: NavigationMode) => void
  onTypeFilter: (type: NoteType | 'all') => void
  onTagFilter: (tag: string | null) => void
  onSelectNote: (noteId: string) => void
  onNewNote: (type: NoteType) => void
  onDailyReview: () => void
  onQuickCapture: (text: string) => Promise<void>
  onDeleteNote: (note: NoteSummary, permanent: boolean) => void
  onBatchDelete: (notes: NoteSummary[], permanent: boolean) => void
  onEmptyTrash: () => void
}

export function CombinedSidebar({
  snapshot,
  project,
  selectedDate,
  mode,
  notes,
  projectNotes,
  tags,
  selectedNoteId,
  typeFilter,
  selectedTagName,
  searchQuery,
  onSelectDate,
  onSwitchProject,
  onNewProject,
  onManageProjects,
  onOpenSettings,
  onOpenWeeklyReview,
  onModeChange,
  onTypeFilter,
  onTagFilter,
  onSelectNote,
  onNewNote,
  onDailyReview,
  onQuickCapture,
  onDeleteNote,
  onBatchDelete,
  onEmptyTrash
}: CombinedSidebarProps) {
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [monthAnchor, setMonthAnchor] = useState(() => startOfDisplayMonth(selectedDate))
  const [quickText, setQuickText] = useState('')
  const [quickSaving, setQuickSaving] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const today = todayIso()

  useEffect(() => {
    setMonthAnchor(startOfDisplayMonth(selectedDate))
  }, [selectedDate])

  useEffect(() => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }, [mode, selectedDate, project.id])

  useEffect(() => {
    const visibleIds = new Set(notes.map((note) => note.id))
    setSelectedIds((previous) => new Set([...previous].filter((id) => visibleIds.has(id))))
  }, [notes])

  const noteCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const note of projectNotes) map.set(note.noteDate, (map.get(note.noteDate) ?? 0) + 1)
    return map
  }, [projectNotes])

  const calendarDays = useMemo(() => monthGrid(monthAnchor), [monthAnchor])
  const visibleTypes = useMemo(() => {
    const types: NoteType[] = ['quick', 'daily_review', 'tip', 'question', 'mistake', 'summary']
    if (project.weeklyReviewEnabled) types.push('weekly_review')
    return types
  }, [project.weeklyReviewEnabled])

  const groupedNotes = useMemo(() => {
    const groups = new Map<string, NoteSummary[]>()
    for (const note of notes) {
      const group = groups.get(note.noteDate) ?? []
      group.push(note)
      groups.set(note.noteDate, group)
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a))
  }, [notes])

  const selectedNotes = notes.filter((note) => selectedIds.has(note.id))
  const permanentDelete = mode === 'trash'
  const title =
    mode === 'trash'
      ? '回收站'
      : mode === 'all'
        ? '全部笔记'
        : mode === 'tags'
          ? selectedTagName
            ? `标签：#${selectedTagName}`
            : '标签筛选'
          : mode === 'search'
            ? searchQuery
              ? `搜索“${searchQuery}”`
              : '搜索'
            : formatChineseDate(selectedDate)

  async function submitQuickNote() {
    const value = quickText.trim()
    if (!value || quickSaving) return
    setQuickSaving(true)
    try {
      await onQuickCapture(value)
      setQuickText('')
    } finally {
      setQuickSaving(false)
    }
  }

  function toggleSelected(noteId: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(noteId)) next.delete(noteId)
      else next.add(noteId)
      return next
    })
  }

  return (
    <aside className="combined-sidebar" aria-label="项目、筛选与笔记列表">
      <div className="sidebar-controls">
        <div className="project-switcher">
          <button
            className="project-switcher-button"
            type="button"
            aria-expanded={projectMenuOpen}
            onClick={() => setProjectMenuOpen((open) => !open)}
          >
            <span className="project-mark" style={{ background: project.color }} />
            <span className="project-switcher-copy">
              <span>当前项目</span>
              <strong>{project.name}</strong>
            </span>
            <ChevronDown size={15} />
          </button>
          {projectMenuOpen && (
            <>
              <button className="menu-dismiss" type="button" aria-label="关闭项目菜单" onClick={() => setProjectMenuOpen(false)} />
              <div className="floating-menu project-menu" role="menu">
                <div className="menu-label">活动项目</div>
                {snapshot.activeProjects.map((item) => (
                  <button
                    key={item.id}
                    className={`menu-row ${item.id === project.id ? 'selected' : ''}`}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProjectMenuOpen(false)
                      onSwitchProject(item.id)
                    }}
                  >
                    <span className="project-mark small" style={{ background: item.color }} />
                    <span>{item.name}</span>
                    {item.id === project.id && <span className="menu-check">当前</span>}
                  </button>
                ))}
                <hr />
                <button className="menu-row" type="button" role="menuitem" onClick={() => { setProjectMenuOpen(false); onNewProject() }}>
                  <Plus size={14} />
                  <span>新建项目</span>
                </button>
                <button className="menu-row" type="button" role="menuitem" onClick={() => { setProjectMenuOpen(false); onManageProjects() }}>
                  <FolderKanban size={14} />
                  <span>管理项目和归档</span>
                </button>
              </div>
            </>
          )}
        </div>

        <button
          className={`today-button ${calendarOpen ? 'calendar-active' : ''}`}
          type="button"
          onClick={() => {
            onSelectDate(today)
            setCalendarOpen((open) => !open)
          }}
        >
          <CalendarDays size={16} />
          <span>
            <strong>今天</strong>
            <small>{format(parseISO(today), 'M月d日 EEEE', { locale: zhCN })}</small>
          </span>
          <ChevronDown size={14} className={calendarOpen ? 'rotated' : ''} />
        </button>

        {calendarOpen && (
          <section className="calendar-popover" aria-label="月历">
            <header className="calendar-header">
              <button className="month-control" type="button" onClick={() => setMonthAnchor((date) => shiftMonth(date, -1))}>
                <ChevronLeft size={14} />
              </button>
              <strong>{format(monthAnchor, 'yyyy年M月', { locale: zhCN })}</strong>
              <button className="month-control" type="button" onClick={() => setMonthAnchor((date) => shiftMonth(date, 1))}>
                <ChevronRight size={14} />
              </button>
            </header>
            <div className="weekday-row" aria-hidden="true">
              {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="calendar-grid">
              {calendarDays.map((date) => {
                const iso = format(date, 'yyyy-MM-dd')
                return (
                  <button
                    key={iso}
                    className={[
                      'calendar-day',
                      !isDateInMonth(date, monthAnchor) ? 'outside' : '',
                      iso === selectedDate && mode === 'day' ? 'selected' : '',
                      iso === today ? 'today' : ''
                    ].filter(Boolean).join(' ')}
                    type="button"
                    onClick={() => {
                      onSelectDate(iso)
                      setCalendarOpen(false)
                    }}
                  >
                    <span>{format(date, 'd')}</span>
                    {(noteCounts.get(iso) ?? 0) > 0 && <i className="note-dot" />}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <div className="create-actions">
          <div className="new-note-wrap">
            <button className="button primary new-note-button" type="button" aria-expanded={newMenuOpen} onClick={() => setNewMenuOpen((open) => !open)}>
              <Plus size={15} />
              新建
              <ChevronDown size={13} />
            </button>
            {newMenuOpen && (
              <>
                <button className="menu-dismiss" type="button" aria-label="关闭新建菜单" onClick={() => setNewMenuOpen(false)} />
                <div className="floating-menu new-note-menu" role="menu">
                  <button className="menu-row featured" type="button" role="menuitem" onClick={() => { setNewMenuOpen(false); onDailyReview() }}>
                    <NotebookPen size={15} />
                    <span><strong>每日复盘</strong><small>打开今天的复盘模板</small></span>
                  </button>
                  <hr />
                  {visibleTypes.filter((type) => type !== 'daily_review' && type !== 'weekly_review').map((type) => {
                    const meta = NOTE_TYPE_META[type]
                    const Icon = TYPE_ICONS[type]
                    return (
                      <button key={type} className="menu-row" type="button" role="menuitem" onClick={() => { setNewMenuOpen(false); onNewNote(type) }}>
                        <Icon size={14} style={{ color: meta.color }} />
                        <span>{meta.label}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <div className="quick-capture sidebar-quick-capture">
            <Sparkles size={15} />
            <input
              value={quickText}
              type="text"
              maxLength={50}
              placeholder="快捷小记，最多 50 字"
              aria-label="快速记录小记"
              onChange={(event) => setQuickText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submitQuickNote()
              }}
            />
            <span className="quick-count">{quickText.length}/50</span>
            <button className="quick-submit" type="button" aria-label="保存小记" disabled={!quickText.trim() || quickSaving} onClick={() => void submitQuickNote()}>
              <ListChecks size={15} />
            </button>
          </div>
        </div>

        {mode !== 'trash' && (
          <div className="sidebar-filter-block">
            <div className="filter-row">
              <button className={`filter-chip ${typeFilter === 'all' ? 'active' : ''}`} type="button" onClick={() => onTypeFilter('all')}>全部</button>
              {visibleTypes.map((type) => (
                <button
                  key={type}
                  className={`filter-chip ${typeFilter === type ? 'active' : ''}`}
                  type="button"
                  onClick={() => onTypeFilter(type)}
                >
                  {NOTE_TYPE_META[type].label}
                </button>
              ))}
            </div>
            <div className="filter-select-row">
              <label>
                <span>标签筛选</span>
                <select
                  className="filter-select"
                  value={selectedTagName ?? ''}
                  onChange={(event) => onTagFilter(event.target.value || null)}
                >
                  <option value="">全部标签</option>
                  {tags.map((tag) => <option key={tag.id} value={tag.name}>#{tag.name} ({tag.noteCount ?? 0})</option>)}
                </select>
              </label>
              {mode !== 'search' && (
                <button
                  className={`batch-toggle ${selectMode ? 'active' : ''}`}
                  type="button"
                  onClick={() => {
                    setSelectMode((value) => !value)
                    setSelectedIds(new Set())
                  }}
                >
                  <CheckSquare2 size={13} />
                  {selectMode ? '取消' : '批量'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="merged-list-heading">
        <div>
          <strong>{title}</strong>
          <span>{notes.length} 篇</span>
        </div>
        {selectMode && (
          <button
            className="button danger compact"
            type="button"
            disabled={selectedNotes.length === 0}
            onClick={() => onBatchDelete(selectedNotes, permanentDelete)}
          >
            <Trash2 size={13} />
            删除所选 {selectedNotes.length || ''}
          </button>
        )}
        {mode === 'trash' && !selectMode && (
          <button className="button secondary compact danger-text" type="button" disabled={notes.length === 0} onClick={onEmptyTrash}>
            清空
          </button>
        )}
      </div>

      <div className="merged-note-list">
        {notes.length === 0 && (
          <div className="list-empty compact-empty">
            <NotebookPen size={24} />
            <strong>{mode === 'trash' ? '回收站是空的' : mode === 'search' ? '没有匹配的笔记' : '还没有笔记'}</strong>
            <p>{mode === 'trash' ? '删除的笔记会暂存在这里。' : '使用上方的新建或快捷小记开始记录。'}</p>
          </div>
        )}
        {groupedNotes.map(([date, group]) => (
          <section key={date} className="merged-note-group">
            {mode !== 'day' && (
              <div className="note-group-heading">
                <span>{formatShortDate(date)}</span>
                <small>{group.length}</small>
              </div>
            )}
            {group.map((note) => {
              const meta = NOTE_TYPE_META[note.type]
              const Icon = TYPE_ICONS[note.type]
              const checked = selectedIds.has(note.id)
              const displayTitle = note.type === 'quick' ? note.excerpt || note.title || '空白小记' : note.title || meta.defaultTitle
              return (
                <div
                  key={note.id}
                  className={`merged-note-row ${selectedNoteId === note.id ? 'selected' : ''} ${checked ? 'checked' : ''}`}
                  style={{ '--note-color': meta.color } as React.CSSProperties}
                >
                  {selectMode && (
                    <input
                      type="checkbox"
                      className="note-select-checkbox"
                      checked={checked}
                      aria-label={`选择${displayTitle}`}
                      onChange={() => toggleSelected(note.id)}
                    />
                  )}
                  <button
                    className="merged-note-main"
                    type="button"
                    onClick={() => {
                      if (selectMode) toggleSelected(note.id)
                      else onSelectNote(note.id)
                    }}
                  >
                    <span className="compact-note-type"><Icon size={13} />{meta.label}</span>
                    <span className="compact-note-title">{displayTitle}</span>
                    <span className="compact-note-tags">
                      {note.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}
                    </span>
                  </button>
                  <button
                    className="note-row-delete"
                    type="button"
                    aria-label={`删除${displayTitle}`}
                    title={permanentDelete ? '永久删除' : '移入回收站'}
                    onClick={() => onDeleteNote(note, permanentDelete)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )
            })}
          </section>
        ))}
      </div>

      <nav className="merged-nav" aria-label="笔记导航">
        <button className={mode === 'all' ? 'active' : ''} type="button" onClick={() => onModeChange('all')}>
          <Library size={15} /><span>全部笔记</span><small>{projectNotes.length}</small>
        </button>
        {project.weeklyReviewEnabled && (
          <button type="button" onClick={onOpenWeeklyReview}><Archive size={15} /><span>本周复盘</span><small>可选</small></button>
        )}
        <button className={mode === 'trash' ? 'active' : ''} type="button" onClick={() => onModeChange('trash')}>
          <Trash2 size={15} /><span>回收站</span><small>{snapshot.settings.trashRetentionDays}天</small>
        </button>
        <button type="button" onClick={onOpenSettings}><Settings size={15} /><span>设置与存储</span></button>
      </nav>
    </aside>
  )
}

function startOfDisplayMonth(date: string): Date {
  const parsed = parseISO(date)
  return new Date(parsed.getFullYear(), parsed.getMonth(), 1, 12)
}

function shiftMonth(date: Date, amount: number): Date {
  const next = new Date(date)
  next.setMonth(next.getMonth() + amount)
  return next
}
