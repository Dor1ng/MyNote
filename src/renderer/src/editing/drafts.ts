import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { NoteRecord, SaveNoteInput } from '../../../shared/types'
import { extractErrorMessage } from '../utils'

type Draft = Pick<NoteRecord, 'title' | 'status' | 'tags' | 'contentJson' | 'contentHtml' | 'plainText'>
interface Entry {
  value: Draft
  status: 'dirty' | 'saving' | 'error'
}

// Only unsaved notes live here. A keyed editor can be destroyed without losing
// its manual draft, and the next note gets its own history and its own timer.
let entries = new Map<string, Entry>()
const listeners = new Set<() => void>()

export function useDrafts() {
  return useSyncExternalStore(subscribe, () => entries)
}

export function isDirty(noteId: string) {
  return entries.has(noteId)
}

export function discardDraft(noteId: string) {
  publish(noteId)
}

export function protectDrafts(event: BeforeUnloadEvent) {
  if (entries.size) {
    event.preventDefault()
    event.returnValue = false
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function publish(id: string, entry?: Entry) {
  entries = new Map(entries)
  if (entry) entries.set(id, entry)
  else entries.delete(id)
  listeners.forEach(listener => listener())
}

interface DraftProps {
  note: NoteRecord | null
  saveMode: 'auto' | 'manual'
  autoSaveSeconds: number
  onSave: (input: SaveNoteInput) => Promise<NoteRecord>
  onSaved: (note: NoteRecord) => void
  onShowToast: (message: string, tone: 'error') => void
}

export function useNoteDraft(props: DraftProps) {
  const { note, saveMode, autoSaveSeconds } = props
  const id = note && !note.deletedAt ? note.id : null
  const entry = useSyncExternalStore(subscribe, () => id ? entries.get(id) : undefined)
  const latest = useRef(props)
  latest.current = props
  const initial = useRef(entry?.value ?? note)
  const latestRef = useRef<Draft | null>(initial.current && {
    title: initial.current.title, status: initial.current.status, tags: initial.current.tags,
    contentJson: initial.current.contentJson, contentHtml: initial.current.contentHtml, plainText: initial.current.plainText
  })

  const queueSave = useCallback(() => {
    if (!id || !latestRef.current) return
    publish(id, { value: { ...latestRef.current }, status: 'dirty' })
  }, [id])

  const persistNow = useCallback(async () => {
    const { note, onSave, onSaved, onShowToast } = latest.current
    if (!id || !note || note.id !== id || note.deletedAt) return
    const pending = entries.get(id)
    if (!pending || pending.status === 'saving') return
    const saving: Entry = { ...pending, status: 'saving' }
    publish(id, saving)
    try {
      const saved = await onSave({
        id, projectId: note.projectId, noteDate: note.noteDate, weekStart: note.weekStart,
        type: note.type, ...pending.value
      })
      // A second edit may have arrived while the first IPC call was in flight.
      if (entries.get(id) === saving) publish(id)
      onSaved(saved)
    } catch (error) {
      if (entries.get(id) === saving) publish(id, { ...saving, status: 'error' })
      onShowToast(extractErrorMessage(error), 'error')
    }
  }, [id])

  useEffect(() => {
    if (saveMode !== 'auto' || entry?.status !== 'dirty') return
    const timer = window.setTimeout(() => {
      if (latest.current.saveMode === 'auto' && id && entries.get(id) === entry) void persistNow()
    }, autoSaveSeconds * 1000)
    return () => window.clearTimeout(timer)
  }, [id, entry, autoSaveSeconds, saveMode, persistNow])

  useEffect(() => () => {
    if (latest.current.saveMode === 'auto' && id && entries.get(id)?.status === 'dirty') void persistNow()
  }, [id, persistNow])

  return { latestRef, queueSave, persistNow, saveState: entry?.status ?? 'saved' }
}
