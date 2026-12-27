import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { NotesDatabase } from '../src/main/database'
import { createReminderPoller } from '../src/main/taskReminders'

const now = new Date(2028, 0, 31, 11)
const task = {
  title: '复习', date: '2028-01-31', start: '09:00', end: '', endDate: '',
  priority: 'medium', repeat: 'none', noteId: null, remind: true
} as const
let root: string
let db: NotesDatabase
let project: string
let poller: ReturnType<typeof createReminderPoller>
const shown: TestAlert[] = []
class TestAlert extends EventEmitter {
  show() { shown.push(this) }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'notes-reminders-'))
  db = new NotesDatabase(root)
  project = db.listProjects()[0].id
  shown.length = 0
  poller = createReminderPoller(db.tasks, () => new TestAlert())
})
afterEach(() => {
  poller.stop()
  db.close()
  rmSync(root, { recursive:true, force:true })
})

it('retries after a failed event, waits for show, then deduplicates across restarts', () => {
  db.tasks.save(project, task)
  poller.check(now)
  poller.check(now)
  expect(shown).toHaveLength(1)
  expect(db.tasks.due(now)).toHaveLength(1)
  shown[0].emit('failed')
  poller.check(now)
  expect(shown).toHaveLength(2)
  shown[0].emit('show')
  expect(db.tasks.due(now)).toHaveLength(1)
  shown[1].emit('show')
  poller.check(now)
  expect(shown).toHaveLength(2)
  poller.stop()
  db.close()
  db = new NotesDatabase(root)
  expect(db.tasks.due(now)).toHaveLength(0)
})

it('distinguishes another task at the same time and ignores confirmation for a stale schedule', () => {
  const first = db.tasks.save(project, task)
  db.tasks.save(project, {...task, title:'第二项'})
  poller.check(now)
  expect(shown).toHaveLength(2)
  db.tasks.save(project, {...task, start:'10:00'}, first.id)
  poller.check(now)
  expect(shown).toHaveLength(3)
  shown[0].emit('show')
  shown[1].emit('show')
  expect(db.tasks.due(now).map(t => t.id)).toEqual([first.id])
  shown[2].emit('show')
  expect(db.tasks.due(now)).toHaveLength(0)
})

it('does not touch the database after shutdown, allowing next launch to retry', () => {
  db.tasks.save(project, task)
  poller.check(now)
  poller.stop()
  shown[0].emit('show')
  expect(db.tasks.due(now)).toHaveLength(1)
})
