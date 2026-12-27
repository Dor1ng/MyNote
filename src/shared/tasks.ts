import { addDays, addMonths, format, getDaysInMonth, parseISO, startOfWeek } from 'date-fns'
import type { NoteRecord } from './types'

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly'
export type TaskFilter = 'today' | 'week' | 'all' | 'done' | 'overdue'
export interface TaskInput {
  title: string
  date: string
  start: string
  endDate: string
  end: string
  repeat: Repeat
  priority: 'low' | 'medium' | 'high'
  remind: boolean
  noteId: string | null
}
export interface Task extends TaskInput {
  id: string
  projectId: string
  boxId: string | null
  done: boolean
  history: boolean
  anchor: number
  version: number
}

export interface TaskApi {
  listTasks(project: string): Promise<Task[]>
  saveTask(project: string, task: TaskInput, id?: string): Promise<Task>
  toggleTask(project: string, id: string, done: boolean, date: string): Promise<NoteRecord | null>
  removeTask(project: string, id: string): Promise<void>
}

export function nextOccurrence(date: string, repeat: Exclude<Repeat, 'none'>, anchor = Number(date.slice(-2))) {
  const start = parseISO(date)
  if (repeat !== 'monthly') return format(addDays(start, repeat === 'daily' ? 1 : 7), 'yyyy-MM-dd')
  const next = addMonths(start, 1)
  next.setDate(Math.min(anchor, getDaysInMonth(next)))
  return format(next, 'yyyy-MM-dd')
}

export function taskOnDay(t: Task, date: string) {
  return t.date <= date && (t.endDate || t.date) >= date
}

export function taskReminderTime(task: TaskInput) {
  if (task.start) return task.start
  if (task.end && (!task.endDate || task.endDate === task.date)) return task.end
  return '09:00'
}

export function matchesTask(t: Task, filter: TaskFilter, now: Date) {
  switch (filter) {
    case 'all': return true
    case 'done': return t.done
    case 'today': return taskOnDay(t, format(now, 'yyyy-MM-dd'))
    case 'week': {
      const monday = startOfWeek(now, {weekStartsOn: 1})
      return t.date <= format(addDays(monday, 6), 'yyyy-MM-dd') &&
        (t.endDate || t.date) >= format(monday, 'yyyy-MM-dd')
    }
    case 'overdue':
      return !t.done && (t.endDate || t.date) + 'T' + (t.end || t.start || '23:59') < format(now, "yyyy-MM-dd'T'HH:mm")
  }
}

export interface BoxNode {
  type?: string
  text?: string
  attrs?: { taskId?: string; taskVersion?: number; checked?: boolean }
  content?: BoxNode[]
}

export function taskBoxes(doc: BoxNode): BoxNode[] {
  const items: BoxNode[] = []
  function visit(node: BoxNode) {
    if (node?.type === 'taskItem') items.push(node)
    if (Array.isArray(node?.content)) node.content.forEach(visit)
  }
  visit(doc)
  return items
}
