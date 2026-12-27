import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Circle, CornerDownRight, Diamond, Minus, MoveRight, Plus, RectangleHorizontal, Redo2, Scan, Trash2, Undo2 } from 'lucide-react'
import type { NoteSummary } from '../../../shared/types'
import { Drawing, staticSvg } from './Drawing'
import { addTopic, canReparent, layout, moveNode, removeItem, reparent, shapes, topic,
  type Diagram, type Edge, type Scene, type Topic } from './model'

async function download(model: Diagram, png: boolean) {
  let image = new Blob([staticSvg(model)], { type: 'image/svg+xml' })
  if (png) {
    const img = new Image()
    img.src = URL.createObjectURL(image)
    try {
      await img.decode()
      const canvas = document.createElement('canvas')
      const scale = Math.min(2, 4096 / Math.max(img.width, img.height))
      canvas.width = Math.max(1, Math.ceil(img.width * scale))
      canvas.height = Math.max(1, Math.ceil(img.height * scale))
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      image = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject()))
    } finally { URL.revokeObjectURL(img.src) }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(image)
  a.download = (model.kind === 'flow' ? '流程图' : '思维导图') + (png ? '.png' : '.svg')
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

type View = { x: number; y: number; zoom: number }
type Drag = { x: number; y: number; node?: Topic; view: View; model: Diagram; moved: boolean }
const icons = { rectangle: RectangleHorizontal, diamond: Diamond, circle: Circle, terminal: RectangleHorizontal }
const itemAt = (element: Element | null) => element?.closest('[data-item]')?.getAttribute('data-item') || ''

export function Studio({ initial, notes, editing, onChange, save, cancel }: {
  initial: Diagram; notes: NoteSummary[]; editing: boolean; onChange: () => void
  save: (model: Diagram) => boolean; cancel: () => void
}) {
  const [model, setModel] = useState(initial)
  const [selected, select] = useState(initial.nodes[0].id)
  const [connect, setConnect] = useState<Edge['kind'] | null>(null)
  const [target, setTarget] = useState('')
  const [message, setMessage] = useState('')
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null)
  const past = useRef<Diagram[]>([])
  const future = useRef<Diagram[]>([])
  const drag = useRef<Drag | null>(null)
  const canvas = useRef<SVGSVGElement>(null)
  const text = useRef<HTMLInputElement>(null)
  const scene = layout(model)
  const mind = model.kind === 'mind'
  const node = model.nodes.find(n => n.id === selected)
  const edge = model.edges.find(e => e.id === selected)
  const hasChildren = model.nodes.some(n => n.parent === selected)
  const removable = !!edge || (!!node && model.nodes.length > 1 && (!mind || node.parent !== undefined))

  function fit(s: Scene = scene) {
    const el = canvas.current!
    const zoom = Math.min(1, (el.clientWidth-28) / s.width, (el.clientHeight-28) / s.height)
    setView({ x: -(s.left + s.width / 2)*zoom, y: -(s.top + s.height / 2)*zoom, zoom })
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => { fit(); canvas.current?.focus() })
    return () => cancelAnimationFrame(frame)
  }, [])

  function zoomBy(step: number) {
    const zoom = Math.max(.05, Math.min(3, view.zoom + step))
    setView({ zoom, x: view.x*zoom/view.zoom, y: view.y*zoom/view.zoom })
  }
  function change(next: Diagram, id = selected, auto = false, before = model) {
    if (next === before) return
    if (next.nodes.length > 500 || next.edges.length > 1000) {
      setMessage('每张图最多支持 500 个节点和 1000 条连线')
      return
    }
    past.current = [...past.current.slice(-79), before]
    future.current = []
    setModel(next)
    select(id)
    setConnect(null)
    setMessage('')
    onChange()
    if (auto) fit(layout(next))
  }
  function history(redo: boolean) {
    const next = (redo ? future : past).current.pop()
    if (!next) return
    ;(redo ? past : future).current.push(model)
    setModel(next)
    if (![...next.nodes, ...next.edges].some(n => n.id === selected)) select(next.nodes[0].id)
    setConnect(null)
    setMessage('')
    fit(layout(next))
  }
  function updateNode(patch: Partial<Topic>) {
    change({ ...model, nodes: model.nodes.map(n => n === node ? { ...n, ...patch } : n) }, selected, !!('folded' in patch))
  }
  function updateEdge(patch: Partial<Edge>) {
    change({ ...model, edges: model.edges.map(e => e === edge ? { ...e, ...patch } : e) })
  }
  function addBranch(position: 'peer' | 'child') {
    const next = addTopic(model, selected, position)
    change(next, next.nodes.at(-1)!.id, true)
    canvas.current?.focus()
  }
  function addShape(shape: Topic['shape']) {
    let i = 0
    while (model.nodes.some(n => Math.abs(n.x - i%3*232)<190 && Math.abs(n.y - Math.floor(i/3)*160)<130)) i++
    const next = topic(shape, i%3*232, Math.floor(i/3)*160)
    if (shape === 'terminal') next.text = '结束'
    change({ ...model, nodes: [...model.nodes, next] }, next.id, true)
    canvas.current?.focus()
  }
  function remove() {
    if (removable) change(removeItem(model, selected), node?.parent ?? '', mind)
  }
  function apply() {
    if (!save(model)) setMessage('暂时无法保存绘图，请先导出图片以保留内容')
  }
  function shortcut(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const ctrl = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (ctrl && key === 's') { e.preventDefault(); apply(); return }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
      if (e.key === 'Enter' && e.target === text.current) canvas.current?.focus()
      return
    }
    if (ctrl && ['z','y'].includes(key)) { e.preventDefault(); history(key === 'y' || e.shiftKey); return }
    if (e.target !== canvas.current) return
    if (key === 'escape' && connect) { e.preventDefault(); setConnect(null) }
    if (key === 'delete') remove()
    if (key === 'f2') text.current?.select()
    if (mind && node && !e.shiftKey && (key === 'tab' || key === 'enter')) {
      e.preventDefault()
      addBranch(key === 'tab' ? 'child' : 'peer')
    }
  }

  function start(e: PointerEvent<SVGSVGElement>) {
    if (e.button || drag.current) return
    e.preventDefault()
    e.currentTarget.focus()
    setMessage('')
    const id = itemAt(e.target as Element)
    const hit = model.nodes.find(n => n.id === id)
    if (connect && hit && node) {
      if (hit === node) { setMessage('请选择另一个节点作为终点'); return }
      const line = { id: crypto.randomUUID(), from: node.id, to: hit.id, kind: connect, text: '', color: '#43668a' }
      change({ ...model, edges: [...model.edges, line] }, line.id)
      return
    }
    setConnect(null)
    if (id) select(id)
    if (id && !hit) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, view, model, node: hit, moved: false }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    if (!d.node) setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy })
    else if (mind) {
      setGhost({ x: e.clientX, y: e.clientY })
      setTarget(itemAt(document.elementFromPoint(e.clientX, e.clientY)))
    } else {
      setModel(moveNode(d.model, d.node.id, d.node.x + dx/view.zoom, d.node.y + dy/view.zoom, !e.altKey))
    }
  }
  function end(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    drag.current = null
    setGhost(null)
    setTarget('')
    if (!d?.node || !d.moved) return
    if (e.type === 'pointercancel') { setModel(d.model); return }
    if (!mind) change(model, d.node.id, false, d.model)
    else {
      const id = itemAt(document.elementFromPoint(e.clientX, e.clientY))
      if (!id) return
      if (!canReparent(model, d.node.id, id)) setMessage('中心主题不能移动，分支不能移入自身或子级')
      else change(reparent(model, d.node.id, id), d.node.id, true)
    }
  }

  const hint = mind ? 'Tab 添加子级 · Enter 添加同级 · 拖到另一主题上更改层级' :
    connect ? '单击目标节点完成连线 · Esc 取消' : '拖动节点自动对齐 · 按住 Alt 自由拖动 · 拖动画布平移'
  const selectedItem = node || edge
  return <section className="diagram-studio" onKeyDown={shortcut}>
    <header>
      <strong>{mind ? '思维导图' : '流程图'}</strong>
      <button title="撤销 (Ctrl+Z)" aria-label="撤销" disabled={!past.current.length} onClick={() => history(false)}><Undo2 /></button>
      <button title="重做 (Ctrl+Y)" aria-label="重做" disabled={!future.current.length} onClick={() => history(true)}><Redo2 /></button>
      <span className="diagram-space" />
      {['PNG','SVG'].map(fmt => <button key={fmt} onClick={() => download(model, fmt === 'PNG')
        .catch(() => setMessage('导出失败，请尝试其他格式'))}>导出 {fmt}</button>)}
      <button className="button secondary" onClick={cancel}>取消</button>
      <button className="button primary" onClick={apply}>{editing ? '更新绘图' : '插入笔记'}</button>
    </header>
    <div className="diagram-actions">
      {mind ? <>
        <button onClick={() => addBranch('child')}>＋ 子级</button>
        <button disabled={!node?.parent} onClick={() => addBranch('peer')}>＋ 同级</button>
        <button disabled={!hasChildren} onClick={() => updateNode({ folded: !node?.folded })}>{node?.folded ? '展开' : '折叠'}</button>
        {(['right','down'] as const).map(direction => <button key={direction} aria-pressed={model.direction === direction}
          onClick={() => change({ ...model, direction }, selected, true)}>{direction === 'right' ? '向右布局' : '向下布局'}</button>)}
      </> : <>
        {(Object.keys(shapes) as Topic['shape'][]).map(shape => {
          const Icon = icons[shape]
          return <button key={shape} onClick={() => addShape(shape)}><Icon />{shapes[shape]}</button>
        })}
        <button disabled={!node} aria-pressed={connect === 'arrow'} title="从所选节点连接到另一节点"
          onClick={() => { setConnect(connect === 'arrow' ? null : 'arrow'); canvas.current?.focus() }}><MoveRight />箭头</button>
        <button disabled={!node} aria-pressed={connect === 'elbow'} title="从所选节点连接到另一节点"
          onClick={() => { setConnect(connect === 'elbow' ? null : 'elbow'); canvas.current?.focus() }}><CornerDownRight />折线</button>
      </>}
      <span className="diagram-space" />
      <button onClick={() => zoomBy(-.1)} title="缩小" aria-label="缩小"><Minus /></button>
      <span>{Math.round(view.zoom*100)}%</span>
      <button onClick={() => zoomBy(.1)} title="放大" aria-label="放大"><Plus /></button>
      <button onClick={() => fit()} title="适应画布" aria-label="适应画布"><Scan /></button>
    </div>
    <div className="diagram-work">
      <svg ref={canvas} tabIndex={0} aria-label="绘图画布" className="diagram-canvas"
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onWheel={e => zoomBy(e.deltaY < 0 ? .1 : -.1)}
        onDoubleClick={e => { if (itemAt(document.elementFromPoint(e.clientX, e.clientY))) text.current?.select() }}>
        <g style={{ transform: `translate(calc(50% + ${view.x}px),calc(50% + ${view.y}px)) scale(${view.zoom})` }}>
          <Drawing model={model} scene={scene} selected={selected} target={target} interactive />
        </g>
      </svg>
      {ghost && <span className="diagram-ghost" style={{ left: ghost.x, top: ghost.y }}>{node?.text}</span>}
      <aside>
        <strong>{edge ? '连线' : mind ? '主题' : '节点'}属性</strong>
        {selectedItem ? <>
          <label>{node ? '节点文字' : '连线文字'}
            <input ref={text} value={selectedItem.text} maxLength={node ? 80 : 12}
              onChange={e => node ? updateNode({ text: e.target.value }) : updateEdge({ text: e.target.value })} />
          </label>
          {node && <>
            <label>字号<select value={node.fontSize} onChange={e => updateNode({ fontSize: Number(e.target.value) })}>
              {[12,14,16,18,20,22,24].map(n => <option key={n} value={n}>{n} px</option>)}
            </select></label>
            <label>文字颜色<input type="color" value={node.ink} onChange={e => updateNode({ ink: e.target.value })} /></label>
            <label>填充颜色<input type="color" value={node.fill} onChange={e => updateNode({ fill: e.target.value })} /></label>
          </>}
          <label>{edge ? '线条颜色' : '边框颜色'}<input type="color" value={selectedItem.color}
            onChange={e => node ? updateNode({ color: e.target.value }) : updateEdge({ color: e.target.value })} /></label>
          {node && <label>链接笔记<select value={node.noteId || ''} onChange={e => updateNode({ noteId: e.target.value || undefined })}>
            <option value="">无链接</option>
            {node.noteId && !notes.some(n => n.id === node.noteId) && <option value={node.noteId}>链接已失效</option>}
            {notes.map(n => <option key={n.id} value={n.id}>{n.title || '无标题'} · {n.noteDate}</option>)}
          </select></label>}
          <button disabled={!removable} onClick={remove}><Trash2 />{edge ? '删除连线' : hasChildren ? '删除整个分支' : '删除节点'}</button>
        </> : <small>在画布中选择图形或连线，调整文字与样式。</small>}
      </aside>
    </div>
    <footer aria-live="polite">{message || hint}<span className="diagram-space" />双击修改文字 · 滚轮缩放</footer>
  </section>
}
