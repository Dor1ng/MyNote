import { ArrowLeft, Columns2, PanelLeft, X } from 'lucide-react'
import { useEffect, useMemo, useState, type SetStateAction } from 'react'
import { indexDocument, resolveReference, type ReferenceEntry } from '../../../shared/notebook'
import type { NoteRecord, NoteSummary } from '../../../shared/types'
import { isDirty, useDrafts } from '../editing/drafts'
import { closeTab, emptyTabs, openTab, reorder, split } from './tabs'
import type { Destination } from './References'
import './notebook.css'

export function useNotebook(project: string | undefined, notes: NoteSummary[], trash: boolean, showError: (error: unknown) => void) {
  const [workspace,setWorkspace] = useState(emptyTabs)
  const [records, setRecords] = useState<Record<string,NoteRecord>>({})
  const [saved, setSaved] = useState<ReferenceEntry[]>([])
  const [trail, setTrail] = useState<Destination[]>([])
  const [destination,setDestination] = useState<Destination>()
  const [collapsed,setCollapsed] = useState(false)
  const [scope,setScope] = useState(project)
  const drafts = useDrafts()
  if (scope !== project) {
    setScope(project)
    setWorkspace(emptyTabs)
    setTrail([])
    setDestination(undefined)
    setRecords({})
    setSaved([])
    setCollapsed(false)
  }
  const { tabs, active, panes } = workspace
  const current = active ? records[active] ?? null : null

  // Changing just one note should not rescan the entire project on every save.
  const membership = useMemo(() => notes.map(n => n.id).join(','), [notes])
  useEffect(() => {
    if (!project) return
    let live = true
    window.notesApi.referenceIndex(project).then(index => {
      if (!live) return
      setSaved(index)
      if (trash) return
      const ids = new Set(index.map(n => n.id))
      setWorkspace(state => state.tabs.filter(id => !ids.has(id)).reduce(closeTab, state))
    }).catch(showError)
    return () => { live = false }
  }, [project, membership, trash])

  const index = useMemo(() => saved.map(n => {
    const draft = drafts.get(n.id)?.value
    return draft ? indexDocument(n.id, draft.title, draft.contentJson) : n
  }), [drafts, saved])

  useEffect(() => {
    let live = true
    setRecords(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => panes.includes(id))))
    for (const id of panes) {
      if (records[id]) continue
      window.notesApi.getNote(id).then(note => {
        if (!live) return
        if (note && note.projectId === project && !!note.deletedAt === trash) setRecords(prev => ({...prev,[id]:note}))
        else setWorkspace(state => closeTab(state,id))
      }).catch(showError)
    }
    return () => { live = false }
  }, [panes, project, trash])

  function setCurrent(note: NoteRecord | null) {
    if (!note) return
    setRecords(prev => ({ ...prev, [note.id]: note }))
    setSaved(prev => prev.map(n => n.id === note.id ? indexDocument(note.id,note.title,note.contentJson) : n))
  }

  function select(action: SetStateAction<string | null>) {
    setWorkspace(state => openTab(state, typeof action === 'function' ? action(state.active) : action))
  }
  function jump(target: Destination, back = false) {
    if (target.blockId && !resolveReference(index, {noteId:target.id,blockId:target.blockId})) {
      showError(new Error('引用的段落已失效'))
      return
    }
    if (!back && active) {
      const top = document.querySelector('.notebook-pane.active .editor-scroll')?.scrollTop
      setTrail(prev => [...prev.slice(-99), {id:active, top}])
    }
    setDestination(target)
    select(target.id)
  }
  function activate(id: string) {
    if (active === id) return
    setDestination(undefined)
    select(id)
  }
  function reset() {
    setWorkspace(emptyTabs)
    setRecords({})
    setTrail([])
    setDestination(undefined)
  }
  return { active, tabs, panes, current, records, index, select, setCurrent, jump, destination, reset,
    activate, trail, setTrail, setWorkspace, collapsed, setCollapsed }
}

export function TabStrip({ book, notes, navigate }: {
  book: ReturnType<typeof useNotebook>; notes: NoteSummary[]; navigate: (target:Destination, back?: boolean) => void
}) {
  const { active, tabs, panes, setWorkspace, trail, setTrail, collapsed, setCollapsed } = book
  const peer = notes.find(n => n.id !== active && tabs.includes(n.id)) ?? notes.find(n => n.id !== active)
  const isSplit = panes.length === 2
  const splitLabel = isSplit ? '合并分屏' : '左右分屏'
  let previous = trail.length - 1
  while (previous >= 0 && !notes.some(n => n.id === trail[previous].id)) previous--
  useEffect(() => {
    document.querySelector('.notebook-tabs [aria-selected=true]')?.scrollIntoView({inline:'nearest',block:'nearest'})
  }, [active])
  return <div className="notebook-strip">
    <button className="icon-button" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} title={collapsed ? '展开侧栏' : '收起侧栏'}
      onClick={() => setCollapsed(!collapsed)}><PanelLeft size={15}/></button>
    <button className="icon-button" aria-label="返回引用来源" title="返回引用来源" disabled={previous < 0} onClick={() => {
      navigate(trail[previous], true)
      setTrail(trail.slice(0,previous))
    }}><ArrowLeft size={15}/></button>
    <div className="notebook-tabs" role="tablist">
      {tabs.map(id => {
        const label = book.index.find(n => n.id === id)?.title || notes.find(n => n.id === id)?.title || '无标题'
        return <div key={id} draggable onDragStart={e => e.dataTransfer.setData('application/x-note-tab', id)}
          onDragOver={e => e.preventDefault()} onDrop={e => {
            e.preventDefault()
            const source = e.dataTransfer.getData('application/x-note-tab')
            setWorkspace(state => ({...state,tabs:reorder(state.tabs,source,id)}))
          }} className={panes.includes(id) ? 'visible' : ''}>
          <button role="tab" aria-selected={id === active} title={label} onClick={() => navigate({id})}>
            {isDirty(id) && <span title="未保存">● </span>}{label}
          </button>
          <button className="icon-button" aria-label={'关闭标签 ' + label}
            onClick={() => setWorkspace(state => closeTab(state,id))}><X size={12}/></button>
        </div>
      })}
    </div>
    <button className="icon-button" aria-label={splitLabel} title={peer ? splitLabel : '至少需要两篇笔记才能分屏'}
      disabled={!active || !peer} aria-pressed={isSplit} onClick={() => {
        if (!active || !peer) return
        if (isSplit) setWorkspace(state => ({...state, panes:[active]}))
        else {
          setWorkspace(state => split(state,peer.id))
          if (window.innerWidth < 1300) setCollapsed(true)
        }
      }}><Columns2 size={16}/></button>
  </div>
}
