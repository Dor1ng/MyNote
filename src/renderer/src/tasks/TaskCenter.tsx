import { useEffect, useMemo, useState } from 'react'
import { addMonths, format, isSameMonth, parseISO } from 'date-fns'
import { Bell, ChevronLeft, ChevronRight, FileText, ListChecks, Pencil, Plus, Repeat2, Trash2 } from 'lucide-react'
import { matchesTask, taskOnDay, taskReminderTime, type Task, type TaskInput, type TaskFilter } from '../../../shared/tasks'
import type { NoteRecord, NoteSummary } from '../../../shared/types'
import { extractErrorMessage, monthGrid, todayIso } from '../utils'
import { Modal } from '../components/Modal'
import { isDirty } from '../editing/drafts'
import './tasks.css'

const api = window.notesApi
const filters = { today: '今日', week: '本周', all: '全部', done: '已完成', overdue: '逾期' } as const
const repeats = { none: '不重复', daily: '每天', weekly: '每周', monthly: '每月' }
const priorities = { high: '高', medium: '中', low: '低' }
const rank = { high: 0, medium: 1, low: 2 }

export function useProjectTasks(projectId: string | undefined, notes: NoteSummary[]) {
  const [data, setData] = useState<Task[]>([])
  const [loadError, setError] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    if (!projectId) return
    let active = true
    api.listTasks(projectId).then(result => {
      if (active) {
        setData(result)
        setError('')
      }
    }).catch(error => { if (active) setError(extractErrorMessage(error)) })
    return () => { active = false }
  }, [projectId, notes, revision])
  const tasks = useMemo(() => data.filter(t => t.projectId === projectId), [data, projectId])
  return { tasks, loadError, reload: () => refresh(n => n + 1) }
}

function blank(date: string): TaskInput {
  return { title: '', date, start: '', endDate: '', end: '', noteId: null, repeat: 'none', remind: false, priority: 'medium' }
}

interface Props extends ReturnType<typeof useProjectTasks> {
  projectId: string
  projectName: string
  notes: NoteSummary[]
  initialDate?: string
  onOpen: (note: NoteSummary) => void
  onSaved: (note: NoteRecord) => void
  onClose: () => void
}

export function TaskCenter({projectId, projectName, tasks, notes, initialDate, loadError, reload, onOpen, onSaved, onClose}: Props) {
  const [now, setNow] = useState(() => new Date())
  const [month, setMonth] = useState(() => initialDate ? parseISO(initialDate) : now)
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [date, setDate] = useState('')
  const [editing, setEditing] = useState<Task | null>(null)
  const [form, setForm] = useState<TaskInput | null>(() => initialDate ? blank(initialDate) : null)
  const [deleting, setDeleting] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const done = tasks.filter(task => task.done).length
  const percent = tasks.length ? Math.round(done * 100 / tasks.length) : 0
  const noteMap = new Map(notes.map(note => [note.id, note]))
  const visible = tasks.filter(t => date ? taskOnDay(t,date) : matchesTask(t,filter,now))
    .sort((a,b) => Number(a.done) - Number(b.done) || a.date.localeCompare(b.date) ||
      rank[a.priority] - rank[b.priority] || a.start.localeCompare(b.start))
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000)
    const isolateShortcuts = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && ['s','n','k'].includes(event.key.toLowerCase())) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key.toLowerCase() === 's') document.querySelector<HTMLFormElement>('.task-form')?.requestSubmit()
      }
    }
    window.addEventListener('keydown', isolateShortcuts, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('keydown', isolateShortcuts, true)
    }
  }, [])

  function reset() {
    setError('')
    setDeleting('')
    setEditing(null)
    setForm(null)
  }

  async function act(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      reset()
      reload()
    } catch (e) {
      setError(extractErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function toggle(task: Task) {
    void act(async () => {
      if (task.boxId && task.noteId && isDirty(task.noteId)) throw new Error('关联笔记有未保存的修改，请先保存正文。')
      const note = await api.toggleTask(projectId, task.id, !task.done, task.date)
      if (note) onSaved(note)
    })
  }

  function submit(data: TaskInput) {
    void act(async () => {
      const saved = await api.saveTask(projectId, data, editing?.id)
      setDate('')
      setFilter('all')
      setMonth(parseISO(saved.date))
    })
  }

  return <Modal title="待办中心" subtitle={projectName} width={882} onClose={() => { if (!busy) onClose() }}>
    <div className="task-center">
      <aside>
        <div className="task-progress">
          <div><strong>{percent}%</strong><span>已完成 {done} / {tasks.length}</span></div>
          <progress max={100} value={percent} />
          <small>待完成 {tasks.length - done} 项　逾期 {tasks.filter(t => matchesTask(t,'overdue',now)).length} 项</small>
        </div>
        <header className="calendar-header">
          <button className="month-control" aria-label="上个月" onClick={() => setMonth(addMonths(month,-1))}><ChevronLeft size={15}/></button>
          <strong>{format(month,'yyyy年M月')}</strong>
          <button className="month-control" aria-label="下个月" onClick={() => setMonth(addMonths(month,1))}><ChevronRight size={15}/></button>
        </header>
        <div className="weekday-row">{[...'一二三四五六日'].map(d => <span key={d}>{d}</span>)}</div>
        <div className="calendar-grid">{monthGrid(month).map(day => {
          const iso = format(day,'yyyy-MM-dd')
          const count = tasks.filter(t => !t.done && taskOnDay(t,iso)).length
          return <button key={iso} type="button" disabled={busy} title={iso + ' · ' + count + ' 项待办'}
            className={['calendar-day', !isSameMonth(day,month) && 'outside', iso === (form?.date ?? date) && 'selected',
              iso === todayIso() && 'today'].filter(Boolean).join(' ')}
            onClick={() => { if (form) setForm({...form,date:iso}); else setDate(iso) }}>
            {day.getDate()}{count > 0 && <i className="task-dot"/>}
          </button>
        })}</div>
        <small><i className="task-dot"/> 有待办　{form ? '点击日期设为开始日' : '点击日期查看安排'}</small>
      </aside>
      <section>
        {(error || loadError) && <p className="task-error" role="alert">{error || loadError}
          {loadError && <button className="button ghost" onClick={reload}>重试</button>}</p>}
        {form ? <form className="task-form" onChange={() => setError('')} onSubmit={event => { event.preventDefault(); submit(form) }}>
          <h3>{editing ? '编辑待办' : '新建待办'}</h3>
          <label className="wide">待办名称
            <input autoFocus required readOnly={!!editing?.boxId} value={form.title} placeholder="下一步要做什么？"
              onChange={e => setForm({...form,title:e.target.value})}/>
            {editing?.boxId && <small>名称与正文同步。修改名称或删除此项，请编辑原笔记。</small>}
          </label>
          <label>开始日期<input type="date" required value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label>
          <label>开始时间（可选）<input type="time" value={form.start} onChange={e=>setForm({...form,start:e.target.value})}/></label>
          <label>结束日期（默认同日）<input type="date" min={form.date} value={form.endDate} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
          <label>结束时间（可选）<input type="time" value={form.end} onChange={e=>setForm({...form,end:e.target.value})}/></label>
          <label>重复<select value={form.repeat} onChange={e=>setForm({...form,repeat:e.target.value as Task['repeat']})}>
            {Object.entries(repeats).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select></label>
          <label>优先级<select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value as Task['priority']})}>
            {Object.entries(priorities).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select></label>
          <label className="wide">关联笔记<select disabled={!!editing?.boxId} value={form.noteId || ''} onChange={e=>setForm({...form,noteId:e.target.value || null})}>
            <option value="">不关联</option>
            {notes.map(n=><option key={n.id} value={n.id}>{n.noteDate} · {n.title}</option>)}
          </select></label>
          <label className="wide task-remind"><input type="checkbox" checked={form.remind} onChange={e=>setForm({...form,remind:e.target.checked})}/>
            桌面提醒 <small>本地时间 {taskReminderTime(form)} 提醒，离线期间的提醒在启动后补发。</small>
          </label>
          <footer className="wide">
            <button type="button" className="button secondary" disabled={busy} onClick={reset}>取消</button>
            <button className="button primary" disabled={busy}>保存待办</button>
          </footer>
        </form> : <>
          <header className="task-filter">
            {Object.entries(filters).map(([k,v])=><button key={k} className={'filter-chip ' + (!date && k === filter ? 'active' : '')}
              onClick={() => { reset(); setFilter(k as TaskFilter); setDate('') }}>{v}</button>)}
            <button className="button primary" onClick={() => { reset(); setForm(blank(date || todayIso())) }}><Plus size={14}/>新建待办</button>
          </header>
          <small>{date || filters[filter]} · {visible.length} 项</small>
          <div className="task-list">
            {!visible.length && <div className="task-empty"><ListChecks size={36}/>暂无待办<small>新建待办，或在笔记中插入待办列表并保存。</small></div>}
            {visible.map(t => {
              const note = t.noteId && noteMap.get(t.noteId)
              const late = matchesTask(t,'overdue',now)
              return <article key={t.id} className={t.done ? 'complete' : ''}>
                <input type="checkbox" checked={t.done} aria-label={t.title} disabled={busy || t.history} onChange={()=>toggle(t)}/>
                <div>
                  <strong>{t.title}</strong>
                  <div className="task-detail">
                    <b className={t.priority}>{priorities[t.priority]}优先级</b>
                    <span className={late ? 'high' : ''}>{late && '逾期 · '}{t.date} {t.start}
                      {(t.endDate || t.end) && ' – '}{t.endDate} {t.end}</span>
                    {t.repeat !== 'none' && <span><Repeat2 size={12}/>{repeats[t.repeat]}</span>}
                    {t.remind && !t.done && <Bell size={12}/>}
                  </div>
                  {note && <button className="task-link" onClick={()=>onOpen(note)}><FileText size={12}/>{note.title}</button>}
                </div>
                {deleting === t.id ? <>
                  <button className="button ghost" disabled={busy} onClick={reset}>取消</button>
                  <button className="button danger" disabled={busy} onClick={()=>void act(()=>api.removeTask(projectId,t.id))}>确认删除</button>
                </> : <>
                  {!t.history && <button className="icon-button" aria-label="编辑待办" onClick={()=>{ reset(); setEditing(t); setForm(t); setMonth(parseISO(t.date)) }}><Pencil size={14}/></button>}
                  {!t.boxId && <button className="icon-button" aria-label="删除待办" onClick={()=>setDeleting(t.id)}><Trash2 size={14}/></button>}
                </>}
              </article>
            })}
          </div>
        </>}
      </section>
    </div>
  </Modal>
}
