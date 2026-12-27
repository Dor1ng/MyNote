import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { NotesDatabase } from '../src/main/database'
import { matchesTask, nextOccurrence, taskOnDay, type TaskInput } from '../src/shared/tasks'

let root: string
let db: NotesDatabase
let project: string
const day = '2028-01-31'
const plan: TaskInput = {
  title: '复习', date: day, start: '09:00', endDate: '', end: '10:00',
  priority: 'high', repeat: 'none', remind: true, noteId: null
}
const list = () => db.tasks.list(project)
const note = () => db.saveNote({
  projectId: project, noteDate: day, title: '练习', type: 'summary', tags: [], status: null, plainText: '甲\n乙',
  contentJson: { type: 'doc', content: [{ type: 'taskList', content: ['甲','乙'].map(text =>
    ({ type: 'taskItem', attrs: {checked:false}, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) }] },
  contentHtml: '<ul data-type="taskList">' + ['甲','乙'].map(text =>
    '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>'+text+'</p></div></li>').join('')+'</ul>'
})
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'notes-tasks-'))
  db = new NotesDatabase(root)
  project = db.listProjects()[0].id
})
afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
})

it('uses local calendar days and clamps month ends', () => {
  expect(nextOccurrence('2028-01-31','monthly')).toBe('2028-02-29')
  expect(nextOccurrence('2027-01-31','monthly')).toBe('2027-02-28')
  expect(nextOccurrence(day,'daily')).toBe('2028-02-01')
  expect(nextOccurrence(day,'weekly')).toBe('2028-02-07')
})
it('keeps the monthly anchor, completion history and span without creating notes', () => {
  const t = db.tasks.save(project, { ...plan, repeat: 'monthly', endDate: '2028-02-01' })
  db.tasks.toggle(project, t.id, true, day)
  expect(list().find(item => !item.done)).toMatchObject({date:'2028-02-29',endDate:'2028-03-01'})
  expect(() => db.tasks.toggle(project, t.id, true, day)).toThrow()
  db.tasks.toggle(project, t.id, true, '2028-02-29')
  expect(list().filter(item => item.done)).toHaveLength(2)
  expect(list().find(item => !item.done)?.date).toBe('2028-03-31')
  expect(db.listNotes({projectId:project})).toEqual([])
})
it('uses local end time, Monday weeks, inclusive spans and all-day deadlines', () => {
  const now = new Date(2028, 1, 1, 10, 1)
  const t = db.tasks.save(project, {...plan, endDate:'2028-02-01'})
  expect(taskOnDay(t, '2028-02-01')).toBe(true)
  expect(matchesTask(t,'today', now)).toBe(true)
  expect(matchesTask(t,'week', now)).toBe(true)
  expect(matchesTask(t,'week', new Date(2028,1,7))).toBe(false)
  expect(matchesTask(t,'overdue', now)).toBe(true)
  expect(matchesTask({...t,end:'',start:''}, 'overdue', now)).toBe(false)
  expect(matchesTask({...t,done:true},'overdue', now)).toBe(false)
  expect(matchesTask({...t,done:true},'done', now)).toBe(true)
})
it('rejects invalid times, dates and foreign projects', () => {
  const other = db.createProject({name:'乙'}).id
  for (const change of [{end:'08:59'},{date:'2028-02-30'},{start:'24:00'},{endDate:'2028-01-01'}]) {
    expect(() => db.tasks.save(project, {...plan,...change})).toThrow()
  }
  const n = note()
  expect(() => db.tasks.save(other, {...plan,noteId:n.id})).toThrow()
  expect(() => db.tasks.toggle(other,list()[0].id,true,day)).toThrow()
  expect(() => db.tasks.remove(other,list()[0].id)).toThrow()
})
it('suppresses reminders before start, while archived and after restart delivery', () => {
  db.createProject({name:'乙'})
  const task = db.tasks.save(project,plan)
  expect(db.tasks.due(new Date(2028,0,31,8,59))).toEqual([])
  const now = new Date(2028,1,1)
  db.archiveProject(project)
  expect(db.tasks.due(now)).toEqual([])
  db.restoreProject(project)
  db.close()
  db = new NotesDatabase(root)
  expect(db.tasks.due(now).map(t=>t.id)).toEqual([task.id])
  db.tasks.markNotified(task)
  db.close()
  db = new NotesDatabase(root)
  expect(db.tasks.due(now)).toEqual([])
  db.tasks.save(project,{...plan,start:'09:30'},task.id)
  expect(db.tasks.due(now)).toHaveLength(1)
  db.tasks.toggle(project,task.id,true,day)
  expect(db.tasks.due(now)).toHaveLength(0)
})
it('indexes pre-upgrade checkboxes without rewriting stored notes, then syncs only the selected box', () => {
  const n = note()
  db.close()
  const sql = new DatabaseSync(join(root,'notes.db'))
  const json = JSON.stringify(n.contentJson, (key,value)=>key==='taskId'?undefined:value)
  sql.prepare('UPDATE notes SET content_json=?').run(json)
  sql.exec('DROP TABLE tasks')
  sql.close()
  db = new NotesDatabase(root)
  const reader = new DatabaseSync(join(root,'notes.db'),{readOnly:true})
  expect(reader.prepare('SELECT content_json FROM notes').get()?.content_json).toBe(json)
  reader.close()
  const b = list().find(t=>t.title==='乙')!
  db.tasks.toggle(project,b.id,true,day)
  const saved = db.getNote(n.id)!
  expect(saved.contentHtml).toMatch(/data-checked="false".*甲.*data-checked="true".*input[^>]*checked.*乙/)
  const items = (saved.contentJson.content as any)[0].content
  expect(items.map((i:any)=>i.attrs.checked)).toEqual([false,true])
  items[1].attrs.checked = false
  items[1].content[0].content[0].text = '改名'
  items.reverse()
  db.saveNote(saved)
  expect(list().find(t=>t.id===b.id)).toMatchObject({title:'改名',done:false})
  items.shift()
  db.saveNote(saved)
  expect(list().map(t=>t.title)).toEqual(['甲'])
})
it('keeps schedules when copying or reordering boxes and guards stale saves after completion', () => {
  const n = note()
  const first = list().find(t=>t.title==='甲')!
  db.tasks.save(project,{...first,repeat:'weekly',priority:'high'},first.id)
  const items = (n.contentJson.content as any)[0].content
  items.push(structuredClone(items[0]))
  items[0].attrs.checked = true
  const saved = db.saveNote(n)
  expect(list().filter(t=>!t.done)).toHaveLength(3)
  expect(list().find(t=>t.id===first.id)).toMatchObject({priority:'high',date:'2028-02-07',done:false})
  expect((saved.contentJson.content as any)[0].content[0].attrs.checked).toBe(false)
  db.saveNote(n)
  expect(list().filter(t=>t.done)).toHaveLength(1)
})
it('follows moves and trash, retains standalone tasks on permanent delete', () => {
  const n = note()
  const other = db.createProject({name:'乙'}).id
  db.tasks.save(project,{...plan,noteId:n.id})
  db.moveNote({noteId:n.id,projectId:other,noteDate:day})
  expect(list()).toHaveLength(0)
  expect(db.tasks.list(other)).toHaveLength(3)
  db.deleteNote(n.id)
  expect(db.tasks.list(other)).toHaveLength(0)
  db.restoreNote(n.id)
  expect(db.tasks.list(other)).toHaveLength(3)
  db.deleteNote(n.id)
  db.permanentlyDeleteNote(n.id)
  expect(db.tasks.list(other)).toMatchObject([{title:'复习',noteId:null}])
  expect(() => db.deleteProject(other)).toThrow()
})

it('accepts a normal undo from the editor, but rejects stale checkbox state after a center update', () => {
  const n = note()
  const original = structuredClone(n)
  const items = (n.contentJson.content as any)[0].content
  items[0].attrs.checked = true
  db.saveNote(n)
  const first = list().find(task => task.title === '甲')!
  expect(first.done).toBe(true)
  db.saveNote(original)
  expect(list().find(task => task.id === first.id)?.done).toBe(false)
  db.tasks.toggle(project,first.id,true,day)
  db.saveNote(original)
  expect(list().find(task => task.id === first.id)?.done).toBe(true)
})

it('keeps independently scheduled tasks when removing note checkboxes and isolates copied notes', () => {
  const n = note()
  const first = list().find(task => task.title === '甲')!
  db.tasks.save(project, {...first,priority:'high'},first.id)
  const copy = db.saveNote({...n,id:undefined})
  const copied = list().find(task => task.noteId === copy.id && task.title === '甲')!
  expect(copied.priority).toBe('medium')
  expect(copied.id).not.toBe(first.id)
  expect(() => db.tasks.remove(project,first.id)).toThrow()
  db.tasks.save(project,{...plan,noteId:n.id})
  db.saveNote({...n,contentJson:{type:'doc',content:[]},contentHtml:'',plainText:''})
  expect(list().filter(task => task.noteId === n.id)).toMatchObject([{title:'复习'}])
})

it('checks all-day reminders at 09:00 local and never after disabling', () => {
  const t = db.tasks.save(project, {...plan,start:'',end:''})
  expect(db.tasks.due(new Date(2028,0,31,8,59))).toHaveLength(0)
  expect(db.tasks.due(new Date(2028,0,31,9,0))).toHaveLength(1)
  db.tasks.save(project,{...t, remind:false},t.id)
  expect(db.tasks.due(new Date(2028,0,31,9,0))).toHaveLength(0)
})

it.each(['', day])('reminds at the same-day deadline when no start time is given (%s)', endDate => {
  const task = db.tasks.save(project, {...plan,start:'',end:'08:00',endDate})
  expect(db.tasks.due(new Date(2028,0,31,7,59))).toHaveLength(0)
  expect(db.tasks.due(new Date(2028,0,31,8,0))).toEqual([task])
  db.tasks.markNotified(task)
  expect(db.tasks.due(new Date(2028,0,31,9,0))).toHaveLength(0)
})
