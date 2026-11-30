import { useMemo, useState } from 'react'
import {
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Hash,
  Library,
  Plus,
  Settings,
  Trash2
} from 'lucide-react'
import { addDays, format, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import type {
  NoteSummary,
  ProjectRecord,
  TagRecord,
  WorkbookSnapshot
} from '../../../shared/types'
import { formatShortDate, isDateInMonth, monthGrid, todayIso } from '../utils'

export type NavigationMode = 'day' | 'all' | 'tags' | 'trash' | 'search'

interface SidebarProps {
  snapshot: WorkbookSnapshot
  project: ProjectRecord
  selectedDate: string
  navigationMode: NavigationMode
  projectNotes: NoteSummary[]
  tags: TagRecord[]
  selectedTag: string | null
  onSelectDate: (date: string) => void
  onSwitchProject: (projectId: string) => void
  onNewProject: () => void
  onManageProjects: () => void
  onOpenSettings: () => void
  onOpenWeeklyReview: () => void
  onModeChange: (mode: NavigationMode) => void
  onSelectTag: (tag: string) => void
}

export function Sidebar({
  snapshot,
  project,
  selectedDate,
  navigationMode,
  projectNotes,
  tags,
  selectedTag,
  onSelectDate,
  onSwitchProject,
  onNewProject,
  onManageProjects,
  onOpenSettings,
  onOpenWeeklyReview,
  onModeChange,
  onSelectTag
}: SidebarProps) {
  const [monthAnchor, setMonthAnchor] = useState(() => startOfDisplayMonth(selectedDate))
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)

  const noteCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const note of projectNotes) map.set(note.noteDate, (map.get(note.noteDate) ?? 0) + 1)
    return map
  }, [projectNotes])

  const recentDates = useMemo(() => {
    return [...noteCounts.keys()].sort((a, b) => b.localeCompare(a)).slice(0, 5)
  }, [noteCounts])

  const calendarDays = useMemo(() => monthGrid(monthAnchor), [monthAnchor])
  const today = todayIso()

  return (
    <aside className="sidebar" aria-label="项目与日期导航">
      <div className="project-switcher">
        <button
          className="project-switcher-button"
          type="button"
          aria-expanded={projectMenuOpen}
          onClick={() => setProjectMenuOpen((value) => !value)}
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
            <button
              className="menu-dismiss"
              type="button"
              aria-label="关闭项目菜单"
              onClick={() => setProjectMenuOpen(false)}
            />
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
              <button
                className="menu-row"
                type="button"
                role="menuitem"
                onClick={() => {
                  setProjectMenuOpen(false)
                  onNewProject()
                }}
              >
                <Plus size={14} />
                <span>新建项目</span>
              </button>
              <button
                className="menu-row"
                type="button"
                role="menuitem"
                onClick={() => {
                  setProjectMenuOpen(false)
                  onManageProjects()
                }}
              >
                <FolderKanban size={14} />
                <span>管理项目和归档</span>
              </button>
            </div>
          </>
        )}
      </div>

      <button
        className={`today-button ${navigationMode === 'day' && selectedDate === today ? 'active' : ''}`}
        type="button"
        onClick={() => {
          setMonthAnchor(startOfDisplayMonth(today))
          onSelectDate(today)
        }}
      >
        <CalendarDays size={16} />
        <span>
          <strong>今天</strong>
          <small>{format(parseISO(today), 'M月d日 EEEE', { locale: zhCN })}</small>
        </span>
      </button>

      <section className="sidebar-section calendar-section" aria-label="月历">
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
          {['一', '二', '三', '四', '五', '六', '日'].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="calendar-grid">
          {calendarDays.map((date) => {
            const iso = format(date, 'yyyy-MM-dd')
            const count = noteCounts.get(iso) ?? 0
            return (
              <button
                key={iso}
                className={[
                  'calendar-day',
                  !isDateInMonth(date, monthAnchor) ? 'outside' : '',
                  iso === selectedDate && navigationMode === 'day' ? 'selected' : '',
                  iso === today ? 'today' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                type="button"
                aria-label={`${format(date, 'M月d日', { locale: zhCN })}，${count}篇笔记`}
                onClick={() => onSelectDate(iso)}
              >
                <span>{format(date, 'd')}</span>
                {count > 0 && <i className="note-dot" />}
              </button>
            )
          })}
        </div>
      </section>

      <section className="sidebar-section recent-section" aria-label="最近日期">
        <div className="section-heading">
          <span>最近记录</span>
          <span>{recentDates.length} 天</span>
        </div>
        <div className="recent-list">
          {recentDates.length === 0 && <p className="sidebar-empty">还没有记录</p>}
          {recentDates.map((date) => (
            <button
              key={date}
              className={`recent-row ${selectedDate === date && navigationMode === 'day' ? 'selected' : ''}`}
              type="button"
              onClick={() => onSelectDate(date)}
            >
              <span>{formatShortDate(date)}</span>
              <small>{noteCounts.get(date)}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="sidebar-section tags-section" aria-label="标签">
        <div className="section-heading">
          <span>标签</span>
          <span>{tags.length}</span>
        </div>
        <div className="tag-cloud">
          {tags.slice(0, 8).map((tag) => (
            <button
              key={tag.id}
              className={`tag-mini ${selectedTag === tag.name ? 'selected' : ''}`}
              type="button"
              onClick={() => onSelectTag(tag.name)}
            >
              <Hash size={10} />
              {tag.name}
            </button>
          ))}
          {tags.length === 0 && <p className="sidebar-empty">标签会显示在这里</p>}
        </div>
      </section>

      <nav className="sidebar-nav" aria-label="笔记导航">
        <button
          className={navigationMode === 'all' ? 'active' : ''}
          type="button"
          onClick={() => onModeChange('all')}
        >
          <Library size={15} />
          <span>全部笔记</span>
          <small>{projectNotes.length}</small>
        </button>
        <button
          className={navigationMode === 'tags' ? 'active' : ''}
          type="button"
          onClick={() => onModeChange('tags')}
        >
          <Hash size={15} />
          <span>标签管理</span>
          <small>{tags.length}</small>
        </button>
        {project.weeklyReviewEnabled && (
          <button
            type="button"
            onClick={onOpenWeeklyReview}
          >
            <Archive size={15} />
            <span>本周复盘</span>
            <small>可选</small>
          </button>
        )}
        <button
          className={navigationMode === 'trash' ? 'active' : ''}
          type="button"
          onClick={() => onModeChange('trash')}
        >
          <Trash2 size={15} />
          <span>回收站</span>
          <small>30天</small>
        </button>
      </nav>

      <button className="settings-link" type="button" onClick={onOpenSettings}>
        <Settings size={15} />
        <span>设置与存储</span>
      </button>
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
