import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { z } from 'zod'
import { nextOccurrence, taskBoxes, taskReminderTime, type BoxNode, type Task, type TaskInput } from '../shared/tasks'
import { jsonParse, localDateString, nowIso } from './utils'

const date = z.iso.date()
const time = z.union([z.literal(''), z.iso.time({ precision: -1 })])
const inputSchema = z.object({
  title: z.string().trim().min(1), date, start: time, endDate: z.union([date, z.literal('')]), end: time,
  priority: z.enum(['low', 'medium', 'high']), repeat: z.enum(['none','daily','weekly','monthly']),
  noteId: z.string().min(1).nullable(), remind: z.boolean()
})

const activeTasks = `SELECT t.* FROM tasks t
  JOIN projects p ON p.id=t.project_id AND p.archived_at IS NULL
  LEFT JOIN notes n ON n.id=t.note_id
  WHERE (t.note_id IS NULL OR (n.id IS NOT NULL AND n.project_id=t.project_id AND n.deleted_at IS NULL))`

function readTask(row: Record<string,unknown>): Task {
  return { ...JSON.parse(String(row.payload)), id: row.id, projectId: row.project_id,
    noteId: row.note_id, boxId: row.box_id }
}

// Legacy notes keep their exact stored JSON until the first edit. The ordinal
// becomes a real attribute on first save, so subsequent reordering is safe.
export function identifyBoxes(doc: BoxNode) {
  const boxes = taskBoxes(doc)
  const seen = new Set<string>()
  boxes.forEach((box, index) => {
    const attrs = box.attrs ??= {}
    if (typeof attrs.taskId !== 'string' || !attrs.taskId) attrs.taskId = 'legacy-' + index
    if (seen.has(attrs.taskId)) attrs.taskId = randomUUID()
    seen.add(attrs.taskId)
  })
  return boxes
}

function label(node: BoxNode): string {
  if (node.type === 'text') return node.text || ''
  if (!Array.isArray(node.content)) return ''
  return node.content.filter(child => child?.type !== 'taskList').map(label).join(node.type === 'paragraph' ? '' : ' ')
}

// Edit only Tiptap's task list tags. Re-serializing the entire page could drop
// unknown attributes, diagrams, or formatting from older editor versions.
function checkedHtml(html: string, boxes: BoxNode[]) {
  let i = 0
  return html.replace(/<li\b(?=[^>]*\bdata-type=["']taskItem["'])[^>]*>(?:\s*<label[^>]*>\s*<input\b[^>]*>)?/gi,
    chunk => {
      const box = boxes[i++]
      if (!box) return chunk
      const checked = Boolean(box.attrs?.checked)
      return chunk.replace(/data-checked=["'][^"']*["']/i, 'data-checked="' + checked + '"')
        .replace(/<input\b[^>]*>/i, input => input.replace(/\schecked(?:=["'][^"']*["'])?/i, '')
          .replace(/^<input/i, checked ? '<input checked="checked"' : '<input'))
    })
}

export class TaskStore {
  constructor(private db: DatabaseSync, private transaction: <T>(work: () => T) => T) {}

  migrate() {
    const exists = this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='tasks'").get()
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
        note_id TEXT REFERENCES notes(id) ON DELETE SET NULL, box_id TEXT,
        payload TEXT NOT NULL, reminder TEXT, notified TEXT,
        UNIQUE(note_id, box_id)
      );
      CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project_id);
      CREATE INDEX IF NOT EXISTS tasks_reminder ON tasks(reminder);
      CREATE TRIGGER IF NOT EXISTS move_tasks AFTER UPDATE OF project_id ON notes
        WHEN new.project_id <> old.project_id BEGIN
          UPDATE tasks SET project_id=new.project_id WHERE note_id=new.id;
        END;
      CREATE TRIGGER IF NOT EXISTS delete_boxes BEFORE DELETE ON notes BEGIN
        DELETE FROM tasks WHERE note_id=old.id AND box_id IS NOT NULL;
      END;
    `)
    if (exists) return
    for (const row of this.db.prepare("SELECT id,project_id,note_date,content_json FROM notes WHERE instr(content_json,'taskItem')").iterate()) {
      this.sync(String(row.id), String(row.project_id), String(row.note_date), jsonParse(String(row.content_json), {}), '', true)
    }
  }

  list(project: string): Task[] {
    return this.db.prepare(activeTasks + ' AND t.project_id=?').all(project).map(readTask)
  }

  private current(project: string, id: string) {
    const row = this.db.prepare(activeTasks + ' AND t.project_id=? AND t.id=?').get(project,id)
    if (!row) throw new Error('待办不存在或已移出当前项目')
    return readTask(row)
  }

  private write(task: Task) {
    const { id, projectId, noteId, boxId, ...payload } = task
    const reminder = task.remind && !task.done ? task.date + 'T' + taskReminderTime(task) : null
    this.db.prepare(`INSERT INTO tasks(id,project_id,note_id,box_id,payload,reminder)
      VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET note_id=excluded.note_id,
      payload=excluded.payload,reminder=excluded.reminder`)
      .run(id,projectId,noteId,boxId,JSON.stringify(payload),reminder)
    return task
  }

  save(project: string, input: TaskInput, id?: string) {
    const old = id ? this.current(project,id) : null
    if (old?.history) throw new Error('已完成的重复记录无法修改')
    if (!this.db.prepare('SELECT 1 FROM projects WHERE id=? AND archived_at IS NULL').get(project)) {
      throw new Error('当前项目不可用')
    }
    const result = inputSchema.safeParse(input)
    if (!result.success) throw new Error('请填写待办名称、有效日期和时间')
    const data = result.data
    if ((data.endDate && data.endDate < data.date) ||
      ((!data.endDate || data.endDate === data.date) && data.start && data.end && data.end <= data.start)) {
      throw new Error('结束时间应晚于开始时间')
    }
    if (old?.boxId && (data.noteId !== old.noteId || data.title !== old.title)) throw new Error('请在正文中修改复选框')
    if (data.noteId && !this.db.prepare('SELECT 1 FROM notes WHERE id=? AND project_id=? AND deleted_at IS NULL')
      .get(data.noteId,project)) throw new Error('关联笔记已失效')
    return this.write({ ...data, id: old?.id ?? randomUUID(), projectId: project, boxId: old?.boxId ?? null,
      done: old?.done ?? false, history: false, version: old?.version ?? 0,
      anchor: old?.date === data.date ? old.anchor : Number(data.date.slice(-2)) })
  }

  remove(project: string, id: string) {
    if (this.current(project,id).boxId) throw new Error('请在正文中删除复选框')
    this.db.prepare('DELETE FROM tasks WHERE project_id=? AND id=?').run(project,id)
  }

  private complete(task: Task, done: boolean, fromCenter = false) {
    if (done === task.done) return task
    // Regular editor check/uncheck belongs to its local undo history. Only
    // external writes and recurrence boundaries invalidate older snapshots.
    if (fromCenter || (done && task.repeat !== 'none')) task.version++
    if (!done || task.repeat === 'none') return { ...task, done }
    this.write({ ...task, id: randomUUID(), boxId: null, history: true, done: true })
    const date = nextOccurrence(task.date, task.repeat, task.anchor)
    const days = differenceInCalendarDays(parseISO(date),parseISO(task.date))
    return { ...task, date, endDate: task.endDate ? localDateString(addDays(parseISO(task.endDate),days)) : '' }
  }

  toggle(project: string, id: string, done: boolean, date: string) {
    return this.transaction(() => {
      const old = this.current(project,id)
      if (typeof done !== 'boolean' || old.history || old.date !== date) throw new Error('待办已变更，请刷新后重试')
      const task = this.write(this.complete(old,done,true))
      if (!task.boxId || !task.noteId) return null
      const row = this.db.prepare('SELECT content_json,content_html FROM notes WHERE id=?').get(task.noteId)!
      const doc = JSON.parse(String(row.content_json))
      const boxes = identifyBoxes(doc)
      const box = boxes.find(item => item.attrs?.taskId === task.boxId)
      if (!box?.attrs) throw new Error('正文复选框已失效')
      box.attrs.checked = task.done
      box.attrs.taskVersion = task.version
      this.db.prepare('UPDATE notes SET content_json=?,content_html=?,updated_at=? WHERE id=?')
        .run(JSON.stringify(doc), checkedHtml(String(row.content_html), boxes), nowIso(), task.noteId)
      return task.noteId
    })
  }

  // Called within the note transaction, including on insert and on removal of
  // the last checkbox. Never infer identity from a mutable title.
  sync(noteId: string, projectId: string, date: string, doc: BoxNode, html: string, indexing = false) {
    const existing = new Map(this.db.prepare('SELECT * FROM tasks WHERE note_id=? AND box_id IS NOT NULL')
      .all(noteId).map(row => [String(row.box_id), readTask(row)]))
    const boxes = identifyBoxes(doc)
    for (const box of boxes) {
      const attrs = box.attrs!
      const key = attrs.taskId!
      const old = existing.get(key)
      const checked = attrs.checked === true
      const task: Task = old ?? {
        projectId, noteId, boxId: key, id: randomUUID(), title: '', date, start: '', end: '', endDate: '',
        priority: 'medium', repeat: 'none', remind: false, done: checked,
        version: 0, anchor: Number(date.slice(-2)), history: false
      }
      task.title = label(box).trim() || '未命名待办'
      // An older editor snapshot may carry the previous occurrence's check.
      const next = this.write(task.version === (attrs.taskVersion ?? 0) ? this.complete(task,checked) : task)
      attrs.checked = next.done
      attrs.taskVersion = next.version
      existing.delete(key)
    }
    for (const stale of existing.values()) this.db.prepare('DELETE FROM tasks WHERE id=?').run(stale.id)
    if (boxes.length && !indexing) {
      this.db.prepare('UPDATE notes SET content_json=?,content_html=? WHERE id=?')
        .run(JSON.stringify(doc),checkedHtml(html,boxes),noteId)
    }
  }

  due(now: Date) {
    return this.db.prepare(activeTasks + ' AND t.reminder <= ? AND t.reminder IS NOT t.notified ORDER BY t.reminder')
      .all(format(now,"yyyy-MM-dd'T'HH:mm")).map(readTask)
  }

  markNotified(task: Task) {
    this.db.prepare('UPDATE tasks SET notified=reminder WHERE id=? AND reminder=?')
      .run(task.id,task.date + 'T' + taskReminderTime(task))
  }
}
