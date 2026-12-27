import { Node, type Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { ChevronRight, CornerDownRight, Link2, ListTree, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { backlinks, resolveReference, type Reference, type ReferenceEntry } from '../../../shared/notebook'
import { Modal } from '../components/Modal'

export const NoteReference = Node.create({
  name: 'noteReference', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({
    noteId: { default: null, rendered: false },
    blockId: { default: null, rendered: false }
  }),
  addGlobalAttributes: () => [{
    types: ['heading','paragraph'],
    attributes: { blockId: { default: null, rendered: false, keepOnSplit: false } }
  }],
  addProseMirrorPlugins: () => [new Plugin({
    appendTransaction(transactions, _old, state) {
      if (!transactions.some(tr => tr.docChanged)) return null
      const tr = state.tr
      const ids = new Set<string>()
      state.doc.descendants((node, pos) => {
        if (!['paragraph', 'heading'].includes(node.type.name)) return
        const id = node.attrs.blockId
        if (!id || ids.has(id)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: crypto.randomUUID() })
        else ids.add(id)
      })
      return tr.docChanged ? tr : null
    }
  })],
  parseHTML() {
    return [{tag:'span[data-reference]', getAttrs: el => ({noteId: el.dataset.reference, blockId: el.dataset.block || null})}]
  },
  renderHTML: ({node}) => ['span', { 'data-reference': node.attrs.noteId, 'data-block': node.attrs.blockId }, '〔笔记引用〕'],
  renderText: () => '↗',
  addNodeView() {
    return ({node, editor}) => {
      const dom = document.createElement('button')
      dom.type = 'button'
      dom.textContent = '笔记引用'
      dom.className = 'note-reference'
      dom.dataset.reference = node.attrs.noteId
      dom.dataset.block = node.attrs.blockId || ''
      dom.onmousedown = e => e.preventDefault()
      dom.onclick = () => editor.view.dom.dispatchEvent(new CustomEvent('follow-reference', { detail: node.attrs }))
      return {dom, stopEvent: () => true, ignoreMutation: () => true}
    }
  }
})

export interface Destination { id: string; blockId?: string | null; top?: number }
export type OpenNote = (id: string, blockId?: string | null) => void

function reveal(editor: Editor, id: string) {
  let pos = -1
  editor.state.doc.descendants((node, at) => {
    if (node.isTextblock && node.attrs.blockId === id) pos = at
  })
  if (pos < 0) return
  const element = editor.view.nodeDOM(pos)
  if (!(element instanceof HTMLElement)) return
  element.scrollIntoView({ block: 'center' })
  element.animate([{background:'var(--accent-soft)'},{background:'transparent'}], 1800)
  editor.chain().setTextSelection(pos+1).focus(undefined,{scrollIntoView:false}).run()
}

export function ReferenceTools({ editor, index, noteId, open, destination }: {
  editor: Editor; index: ReferenceEntry[]; noteId: string; open: OpenNote; destination?: Destination
}) {
  const [menu, setMenu] = useState<'outline' | 'links' | null>(null)
  const [folded, setFolded] = useState<string[]>([])
  const [trigger, setTrigger] = useState<number>()
  const lastJump = useRef<Destination | undefined>(undefined)
  const entry = index.find(n => n.id === noteId)
  const headings = entry?.blocks.filter(b => b.level) ?? []
  const sources = backlinks(index, noteId)

  useEffect(() => {
    const dom = editor.view.dom
    const handle = (event: Event) => {
      const target = (event as CustomEvent<Reference>).detail
      open(target.noteId, target.blockId)
    }
    function refresh() {
      dom.querySelectorAll<HTMLButtonElement>('button[data-reference]').forEach(button => {
        const title = resolveReference(index, {noteId: button.dataset.reference!, blockId: button.dataset.block})
        button.disabled = !title
        const label = title ? '↗ ' + title : '引用已失效'
        if (button.textContent !== label) button.textContent = label
        button.title = title ?? '目标已删除或移出当前项目'
      })
    }
    refresh()
    editor.on('update', refresh)
    dom.addEventListener('follow-reference', handle)
    return () => { editor.off('update', refresh); dom.removeEventListener('follow-reference', handle) }
  }, [index, editor, open])

  useEffect(() => {
    if (!editor.isEditable) return
    const update = () => {
      const { $from, empty } = editor.state.selection
      if (!empty || editor.isActive('codeBlock') || editor.isActive('code') || $from.parentOffset < 2) return
      if (editor.state.doc.textBetween($from.pos - 2, $from.pos) === '[[') setTrigger($from.pos)
    }
    editor.on('update', update)
    return () => { editor.off('update', update) }
  }, [editor])

  useEffect(() => {
    const scroll = editor.view.dom.closest<HTMLElement>('.editor-scroll')!
    const key = 'reading.' + noteId
    scroll.scrollTop = Number(localStorage.getItem(key)) || 0
    const save = () => localStorage.setItem(key, String(scroll.scrollTop))
    scroll.addEventListener('scroll',save)
    return () => scroll.removeEventListener('scroll',save)
  }, [editor, noteId])

  useEffect(() => {
    if (destination?.id !== noteId || lastJump.current === destination) return
    lastJump.current = destination
    if (destination.blockId) reveal(editor, destination.blockId)
    else if (destination.top !== undefined) editor.view.dom.closest('.editor-scroll')!.scrollTop = destination.top
  }, [editor, destination, noteId])

  let parentLevel = Infinity
  return <>
    <button className="icon-button" title="标题大纲" aria-label="标题大纲" aria-expanded={menu === 'outline'}
      onClick={() => setMenu(menu === 'outline' ? null : 'outline')}><ListTree size={16}/></button>
    <button className="icon-button backlinks" title="反向引用" aria-label="反向引用" aria-expanded={menu === 'links'}
      onClick={() => setMenu(menu === 'links' ? null : 'links')}><Link2 size={15}/>{sources.length || ''}</button>
    {menu && <section className="notebook-menu">
      <header><strong>{menu === 'outline' ? '标题大纲' : '反向引用'}</strong>
        <button className="icon-button" aria-label="关闭面板" onClick={() => setMenu(null)}><X size={14}/></button>
      </header>
      {menu === 'outline' ? headings.length ? headings.map((h,i) => {
        if (h.level! > parentLevel) return null
        const closed = folded.includes(h.id)
        parentLevel = closed ? h.level! : Infinity
        return <div key={h.id} style={{paddingLeft: (h.level!-1)*14}}>
          {(headings[i+1]?.level ?? 0) > h.level! && <button aria-label={closed ? '展开子标题' : '折叠子标题'}
            onClick={() => setFolded(closed ? folded.filter(id => id !== h.id) : [...folded,h.id])}>
            <ChevronRight size={12} style={{transform: closed ? '' : 'rotate(90deg)'}}/></button>}
          <button onClick={() => { setMenu(null); reveal(editor,h.id) }}>{h.text || '空标题'}</button>
        </div>
      }) : <p>在正文中设置标题后，可从这里跳转。</p>
        : sources.length ? sources.map(n => <div key={n.id}><button onClick={() => {setMenu(null);open(n.id)}}>↗ {n.title}</button></div>)
          : <p>还没有其他笔记引用本篇。在正文输入 [[ 即可添加引用。</p>}
    </section>}
    {trigger !== undefined && <ReferencePicker index={index} onClose={() => {setTrigger(undefined);editor.commands.focus()}}
      onChoose={target => {
        setTrigger(undefined)
        editor.chain().focus().insertContentAt({from:trigger-2,to:trigger},{type:'noteReference',attrs:target}).run()
      }}/>}
  </>
}

function ReferencePicker({ index, onChoose, onClose }: {
  index: ReferenceEntry[]; onChoose: (target: Reference) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const needle = query.trim().toLowerCase()
  const matches = index.filter(n => n.title.toLowerCase().includes(needle) || n.blocks.some(b => b.text.toLowerCase().includes(needle)))
  return <Modal title="引用笔记或段落" subtitle="仅显示当前项目的笔记，展开可选择具体段落。" onClose={onClose}>
    <div className="reference-picker" onKeyDown={e => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && matches.length)
        onChoose({noteId:matches[0].id})
    }}>
      <input autoFocus placeholder="搜索标题或正文" value={query} onChange={e => setQuery(e.target.value)}/>
      {!matches.length && <p>未找到匹配笔记</p>}
      {matches.map(n => <section key={n.id}>
        <div>
          <button onClick={() => onChoose({noteId:n.id})}>{n.title}</button>
          <button onClick={() => setExpanded(expanded === n.id ? undefined : n.id)}>段落 {n.blocks.length} <ChevronRight size={12}/></button>
        </div>
        {(expanded === n.id || needle) && n.blocks.map((b,i) => b.text && (expanded === n.id || b.text.toLowerCase().includes(needle)) &&
          <button key={b.id} onClick={() => onChoose({noteId:n.id,blockId:b.id})}>
            <CornerDownRight size={13}/> {i+1} · {b.text}
          </button>)}
      </section>)}
    </div>
  </Modal>
}
