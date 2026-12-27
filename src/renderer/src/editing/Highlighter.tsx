import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Eraser, Highlighter as Pen } from 'lucide-react'

export function Highlighter({ editor }: { editor: Editor }) {
  const [color, setColor] = useState('#ffe58f')
  const [mode, setMode] = useState<'paint' | 'erase' | null>(null)

  useEffect(() => {
    if (!mode) return
    const dom = editor.view.dom
    let dragging = false
    const start = (event: MouseEvent) => { dragging = event.button === 0 }
    const finish = () => {
      if (!dragging) return
      dragging = false
      requestAnimationFrame(() => {
        if (editor.isDestroyed || !editor.isEditable) return
        const { selection, schema, tr } = editor.state
        if (!(selection instanceof TextSelection) || selection.empty) return
        const { from, to } = selection
        if (mode === 'erase') tr.removeMark(from, to, schema.marks.highlight)
        else tr.addMark(from, to, schema.marks.highlight.create({ color }))
        tr.setSelection(TextSelection.create(tr.doc, selection.head))
        editor.view.dispatch(tr)
      })
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMode(null)
    }
    dom.classList.add('painting')
    dom.addEventListener('mousedown', start)
    window.addEventListener('mouseup', finish)
    window.addEventListener('keydown', escape)
    return () => {
      dom.classList.remove('painting')
      dom.removeEventListener('mousedown', start)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('keydown', escape)
    }
  }, [editor, mode, color])

  function toggle(next: 'paint' | 'erase') {
    setMode(mode === next ? null : next)
    if (editor.state.selection.empty || mode === next) return
    const chain = editor.chain().focus()
    if (next === 'paint') chain.setHighlight({ color }).run()
    else chain.unsetHighlight().run()
  }

  return (
    <span className="highlight-control">
      <button type="button" className={`tool-button ${mode === 'paint' ? 'active' : ''}`}
        aria-pressed={mode === 'paint'} aria-label="连续荧光笔" title="连续荧光笔 · 拖选文字，Esc 退出"
        onMouseDown={event => event.preventDefault()} onClick={() => toggle('paint')}>
        <Pen size={15}/>
      </button>
      <label className="highlight-color-input" title="选择荧光笔颜色" style={{ color }}>
        <input type="color" aria-label="荧光笔颜色" value={color} onChange={event => {
          setColor(event.target.value)
          setMode('paint')
          if (!editor.state.selection.empty) editor.chain().focus().setHighlight({ color: event.target.value }).run()
        }}/>
      </label>
      <button type="button" className={`tool-button ${mode === 'erase' ? 'active' : ''}`}
        aria-pressed={mode === 'erase'} aria-label="清除荧光笔" title="清除荧光笔 · 拖选文字，Esc 退出"
        onMouseDown={event => event.preventDefault()} onClick={() => toggle('erase')}>
        <Eraser size={14}/>
      </button>
      {mode && <small>Esc 退出</small>}
    </span>
  )
}
