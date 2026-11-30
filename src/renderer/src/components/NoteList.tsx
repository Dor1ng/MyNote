import { useMemo, useState } from 'react'
import {
  BookOpenText,
  ChevronDown,
  CircleHelp,
  Lightbulb,
  ListPlus,
  NotebookPen,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2
} from 'lucide-react'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type { NoteSummary, NoteType, ProjectRecord, TagRecord } from '../../../shared/types'
import type { NavigationMode } from './Sidebar'
import { formatChineseDate, formatDateTime, formatShortDate } from '../utils'

const TYPE_ICONS: Record<NoteType, typeof NotebookPen> = {
  quick: Sparkles,
  daily_review: NotebookPen,
  tip: Lightbulb,
  question: CircleHelp,
  mistake: RotateCcw,
  summary: BookOpenText,
  weekly_review: Star
}

interface NoteListProps {
  mode: NavigationMode
  project: ProjectRecord
  selectedDate: string
  notes: NoteSummary[]
  allProjectNotes: NoteSummary[]
  selectedNoteId: string | null
  typeFilter: NoteType | 'all'
  searchQuery: string
  selectedTag: string | null
  tags: TagRecord[]
  onTypeFilter: (type: NoteType | 'all') => void
  onSelectedTag: (tag: string | null) => void
  onSelectNote: (noteId: string) => void
  onNewNote: (type: NoteType) => void
  onDailyReview: () => void
  onQuickCapture: (text: string) => Promise<void>
  onEmptyTrash: () => void
}

export function NoteList({
  mode,
  project,
  selectedDate,
  notes,
  allProjectNotes,
  selectedNoteId,
  typeFilter,
  searchQuery,
  selectedTag,
  tags,
  onTypeFilter,
  onSelectedTag,
  onSelectNote,
  onNewNote,
  onDailyReview,
  onQuickCapture,
  onEmptyTrash
}: NoteListProps) {
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const [quickText, setQuickText] = useState('')
  const [quickSaving, setQuickSaving] = useState(false)

  const grouped = useMemo(() => {
    const map = new Map<string, NoteSummary[]>()
    for (const note of notes) {
      const list = map.get(note.noteDate) ?? []
      list.push(note)
      map.set(note.noteDate, list)
    }
    return [...map.entries()].sort(([a], [b]) => b.localeCompare(a))
  }, [notes])

  const title = (() => {
    if (mode === 'trash') return '回收站'
    if (mode === 'all') return '全部笔记'
    if (mode === 'tags') return selectedTag ? `标签：#${selectedTag}` : '标签管理'
    if (mode === 'search') return searchQuery ? `搜索“${searchQuery}”` : '搜索'
    return formatChineseDate(selectedDate)
  })()

  const subtitle = (() => {
    if (mode === 'day') return selectedDate === todayIsoSafe() ? '今天' : project.name
    if (mode === 'trash') return '恢复或永久删除'
    if (mode === 'all') return `${project.name} · 全部日期`
    if (mode === 'tags') return selectedTag ? '当前项目中的标签笔记' : '按标签筛选笔记'
    return `仅在项目“${project.name}”中搜索`
  })()

  const visibleTypes = useMemo(() => {
    const types: NoteType[] = ['quick', 'daily_review', 'tip', 'question', 'mistake', 'summary']
    if (project.weeklyReviewEnabled) types.push('weekly_review')
    return types
  }, [project.weeklyReviewEnabled])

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

  return (
    <section className="note-list-pane" aria-label="笔记列表">
      <header className="list-header">
        <div className="list-heading-copy">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="list-header-actions">
          {mode === 'trash' ? (
            <button
              className="button secondary compact danger-text"
              type="button"
              disabled={notes.length === 0}
              onClick={onEmptyTrash}
            >
              <Trash2 size={14} />
              清空
            </button>
          ) : (
            <div className="new-note-wrap">
              <button
                className="button primary"
                type="button"
                aria-expanded={newMenuOpen}
                onClick={() => setNewMenuOpen((open) => !open)}
              >
                <Plus size={15} />
                新建
                <ChevronDown size={13} />
              </button>
              {newMenuOpen && (
                <>
                  <button
                    className="menu-dismiss"
                    type="button"
                    aria-label="关闭新建菜单"
                    onClick={() => setNewMenuOpen(false)}
                  />
                  <div className="floating-menu new-note-menu" role="menu">
                    <button
                      className="menu-row featured"
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false)
                        onDailyReview()
                      }}
                    >
                      <NotebookPen size={15} />
                      <span>
                        <strong>每日复盘</strong>
                        <small>打开今天的复盘模板</small>
                      </span>
                    </button>
                    <hr />
                    {visibleTypes
                      .filter((type) => type !== 'daily_review' && type !== 'weekly_review')
                      .map((type) => {
                        const meta = NOTE_TYPE_META[type]
                        const Icon = TYPE_ICONS[type]
                        return (
                          <button
                            key={type}
                            className="menu-row"
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setNewMenuOpen(false)
                              onNewNote(type)
                            }}
                          >
                            <Icon size={14} style={{ color: meta.color }} />
                            <span>{meta.label}</span>
                          </button>
                        )
                      })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {mode === 'day' && (
        <div className="quick-capture">
          <Sparkles size={15} />
          <input
            value={quickText}
            type="text"
            placeholder="记下一条小记，按回车保存"
            aria-label="快速记录小记"
            onChange={(event) => setQuickText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submitQuickNote()
            }}
          />
          <button
            className="quick-submit"
            type="button"
            aria-label="保存小记"
            disabled={!quickText.trim() || quickSaving}
            onClick={() => void submitQuickNote()}
          >
            <ListPlus size={15} />
          </button>
        </div>
      )}

      {mode !== 'trash' && mode !== 'search' && (
        <div className="filter-row" role="group" aria-label="按类型筛选">
          <button
            className={`filter-chip ${typeFilter === 'all' ? 'active' : ''}`}
            type="button"
            onClick={() => onTypeFilter('all')}
          >
            全部
          </button>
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
      )}

      {mode === 'tags' && (
        <div className="list-tags">
          <button
            className={`tag-filter ${selectedTag === null ? 'active' : ''}`}
            type="button"
            onClick={() => onSelectedTag(null)}
          >
            <Tag size={11} />
            全部标签
          </button>
          {tags.map((tag) => (
            <button
              key={tag.id}
              className={`tag-filter ${selectedTag === tag.name ? 'active' : ''}`}
              type="button"
              onClick={() => onSelectedTag(tag.name)}
            >
              #{tag.name}
              <small>{tag.noteCount ?? 0}</small>
            </button>
          ))}
          {tags.length === 0 && <p className="sidebar-empty">还没有标签</p>}
        </div>
      )}

      <div className="note-list-scroll">
        {notes.length === 0 && (
          <div className="list-empty">
            {mode === 'search' ? <Search size={28} /> : <NotebookPen size={28} />}
            <strong>{mode === 'trash' ? '回收站是空的' : mode === 'search' ? '没有匹配的笔记' : '这一天还没有笔记'}</strong>
            <p>{mode === 'trash' ? '删除的笔记会在这里保留一段时间。' : '从右上角新建，或在上面快速记一条小记。'}</p>
          </div>
        )}

        {grouped.map(([date, dateNotes]) => (
          <section className="note-group" key={date}>
            {(mode !== 'day' || dateNotes.length > 1) && (
              <div className="note-group-heading">
                <span>{formatShortDate(date)}</span>
                <small>{dateNotes.length} 篇</small>
              </div>
            )}
            {dateNotes.map((note) => {
              const meta = NOTE_TYPE_META[note.type]
              const Icon = TYPE_ICONS[note.type]
              const deleted = Boolean(note.deletedAt)
              return (
                <button
                  key={note.id}
                  className={`compact-note ${selectedNoteId === note.id ? 'selected' : ''}`}
                  type="button"
                  style={{ '--note-color': meta.color } as React.CSSProperties}
                  onClick={() => onSelectNote(note.id)}
                >
                  <span className="compact-note-type">
                    <Icon size={13} />
                    {meta.label}
                  </span>
                  <span className="compact-note-title">{note.title || meta.defaultTitle}</span>
                  <span className="compact-note-tags">
                    {note.tags.slice(0, 3).map((tag) => (
                      <span key={tag}>#{tag}</span>
                    ))}
                  </span>
                  {deleted && <Trash2 className="deleted-mark" size={11} />}
                </button>
              )
            })}
          </section>
        ))}
      </div>

      <footer className="list-footer">
        <span>
          {mode === 'trash'
            ? `${notes.length} 篇待处理`
            : `${notes.length} 篇笔记 · 当前项目`}
        </span>
        <span>自动保存</span>
      </footer>
    </section>
  )
}

function todayIsoSafe(): string {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
