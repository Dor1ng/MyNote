import { Node, type Editor } from '@tiptap/core'
import { Network, Workflow } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { NoteSummary } from '../../../shared/types'
import { diagramAttrs } from './Drawing'
import { createDiagram, layout, readModel, type Diagram } from './model'
import { Studio } from './Studio'
import './diagram.css'

const titles = { flow: '流程图', mind: '思维导图' }
type Session = { model: Diagram; position?: number }
type Action = Session | { noteId: string }

// JSON and clipboard HTML may come from outside the app. Regenerate from the
// validated model and never use a supplied image URL or SVG markup.
const previews = new WeakMap<object, string>()
function preview(value: unknown, model: Diagram) {
  const key = value as object
  const src = previews.get(key) ?? diagramAttrs(model).src
  previews.set(key, src)
  return src
}

export const DiagramNode = Node.create({
  name: 'diagram', group: 'block', atom: true, draggable: true,
  addAttributes() {
    return { model: { default: null, rendered: false }, src: { default: null, rendered: false } }
  },
  parseHTML() {
    return [{
      tag: 'figure[data-diagram]',
      getAttrs: el => {
        try {
          const model = readModel(JSON.parse(el.getAttribute('data-diagram') || ''))
          return model ? diagramAttrs(model) : false
        } catch { return false }
      }
    }]
  },
  renderHTML({ node }) {
    const model = readModel(node.attrs.model)
    if (!model) return ['p', '绘图数据损坏']
    return ['figure', { 'data-diagram': JSON.stringify(model), style: 'margin:12px 0;text-align:center' },
      ['img', { src: preview(node.attrs.model, model), alt: titles[model.kind], style: 'max-width:100%;height:auto' }]]
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('figure')
      dom.className = 'note-diagram'
      dom.contentEditable = 'false'
      const model = readModel(node.attrs.model)
      if (!model) {
        dom.textContent = '绘图数据损坏'
        return { dom }
      }
      const send = (detail: Action) => editor.view.dom.dispatchEvent(new CustomEvent('diagram-open', { detail }))
      const edit = () => {
        const position = getPos()
        if (typeof position === 'number' && editor.isEditable) send({ model, position })
      }
      const img = document.createElement('img')
      img.src = preview(node.attrs.model, model)
      img.alt = titles[model.kind]
      img.title = '双击编辑绘图，单击带 ↗ 的节点打开笔记'
      img.draggable = false
      img.ondblclick = edit
      img.onclick = event => {
        if (!editor.isEditable) return
        const scene = layout(model)
        const rect = img.getBoundingClientRect()
        const x = (event.clientX - rect.left) * scene.width / rect.width + scene.left
        const y = (event.clientY - rect.top) * scene.height / rect.height + scene.top
        const hit = scene.nodes.reverse().find(n => Math.abs(n.x - x) <= n.w/2 && Math.abs(n.y - y) <= n.h/2)
        if (hit?.noteId) send({ noteId: hit.noteId })
      }
      dom.append(img)
      if (editor.isEditable) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = '编辑' + titles[model.kind]
        button.onclick = edit
        dom.append(button)
      }
      return { dom, stopEvent: event => event.target instanceof HTMLButtonElement }
    }
  }
})

function Dialog({ children, cancel, title }: { children: ReactNode; cancel: () => void; title: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(<dialog ref={ref} className="diagram-dialog" role="dialog" aria-label={title}
    onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); cancel() }}>{children}</dialog>, document.body)
}

export function DiagramTools({ editor, notes, onOpenNote }: {
  editor: Editor; notes: NoteSummary[]; onOpenNote: (id: string) => void
}) {
  const [session, setSession] = useState<Session | 'choose' | null>(null)
  const [dirty, setDirty] = useState(false)
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<Action>).detail
      if ('noteId' in detail) onOpenNote(detail.noteId)
      else setSession(detail)
    }
    const dom = editor.view.dom
    dom.addEventListener('diagram-open', open)
    return () => dom.removeEventListener('diagram-open', open)
  }, [editor, onOpenNote])
  useEffect(() => {
    if (!dirty) return
    const protect = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])
  function cancel() {
    if (dirty && !window.confirm('放弃本次绘图修改？')) return
    setSession(null)
    setDirty(false)
  }
  function save(model: Diagram) {
    if (!session || session === 'choose' || !editor.isEditable || !readModel(model)) return false
    const pos = session.position
    const attrs = diagramAttrs(model)
    if (pos === undefined) {
      if (!editor.chain().insertContent({ type: 'diagram', attrs }).run()) return false
    } else {
      if (editor.state.doc.nodeAt(pos)?.type.name !== 'diagram') return false
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, attrs))
    }
    setSession(null)
    setDirty(false)
    editor.commands.focus()
    return true
  }
  return <>
    <button type="button" className="tool-button" aria-label="绘图" title="绘图" onMouseDown={e => e.preventDefault()}
      onClick={() => setSession('choose')}><Workflow size={15} /></button>
    {session && <Dialog cancel={cancel} title={session === 'choose' ? '新建绘图' : titles[session.model.kind]}>
      {session === 'choose' ? <div className="diagram-chooser">
        <h2>新建绘图</h2>
        <div>
          <button aria-label="流程图" onClick={() => setSession({ model: createDiagram('flow') })}>
            <Workflow />流程图<small>用形状和箭头描述步骤与判断</small>
          </button>
          <button aria-label="思维导图" onClick={() => setSession({ model: createDiagram('mind') })}>
            <Network />思维导图<small>从中心主题展开分支，梳理层级</small>
          </button>
        </div>
        <button className="button secondary" onClick={cancel}>取消</button>
      </div> : <Studio initial={session.model} editing={session.position !== undefined}
        notes={notes} onChange={() => setDirty(true)} save={save} cancel={cancel} />}
    </Dialog>}
  </>
}
