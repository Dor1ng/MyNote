import type { Editor } from '@tiptap/core'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { findMatches, replaceMatches, searchKey } from './search'

export function FindBar({ editor, showError, quick, active }: {
  editor: Editor; showError: (message: string, tone: 'error') => void; quick: boolean; active: boolean
}) {
  const [mode, setMode] = useState<'find' | 'replace' | null>(null)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [exact, setExact] = useState(false)
  const [index, setIndex] = useState(0)
  const [doc, setDoc] = useState(editor.state.doc)
  const input = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => mode ? findMatches(doc, query, exact) : [], [doc, query, exact, mode])
  const current = index < matches.length ? index : 0

  const close = () => {
    setMode(null)
    editor.commands.focus(undefined, { scrollIntoView: false })
  }

  useEffect(() => {
    if (!active) return
    function handleShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('[role="dialog"]')) return
      if (event.key === 'Escape' && mode) {
        event.preventDefault()
        close()
        return
      }
      if (!event.ctrlKey && !event.metaKey) return
      const key = event.key.toLowerCase()
      if (key !== 'f' && key !== 'h') return
      event.preventDefault()
      const { from, to } = editor.state.selection
      const selected = editor.state.doc.textBetween(from, to, '\n')
      if (selected && !selected.includes('\n') && selected.length <= 256) setQuery(selected)
      setMode(key === 'h' && editor.isEditable ? 'replace' : 'find')
      setDoc(editor.state.doc)
      setIndex(0)
      if (input.current) input.current.select()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [editor, mode, active])

  useEffect(() => {
    if (!mode) return
    const update = () => setDoc(editor.state.doc)
    editor.on('update', update)
    return () => { editor.off('update', update) }
  }, [editor, mode, active])

  useEffect(() => {
    if (editor.isDestroyed || editor.state.doc !== doc && mode) return
    editor.view.dispatch(editor.state.tr.setMeta(searchKey, { matches, index: current }))
    const hit = editor.view.dom.querySelector('.note-match.current')
    if (hit?.closest('pre[hidden]')) {
      hit.closest('.code-block')?.querySelector<HTMLButtonElement>('.code-fold')?.click()
    }
    hit?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [editor, matches, current, doc, mode])

  if (!mode) return null
  const step = (delta: number) => {
    if (matches.length) setIndex((current + delta + matches.length) % matches.length)
  }
  function replace(all: boolean) {
    if (!matches.length || !editor.isEditable || editor.state.doc !== doc) return
    const target = matches[current]
    const tr = replaceMatches(editor.state, all ? matches : [target], replacement)
    if (quick && Array.from(tr.doc.textBetween(0, tr.doc.content.size, '\n')).length > 50) {
      showError('替换后小记将超过 50 字', 'error')
      return
    }
    const next = findMatches(tr.doc, query, exact).findIndex(m => m.from >= target.from + replacement.length)
    setIndex(all || next < 0 ? 0 : next)
    editor.view.dispatch(tr)
  }
  return (
    <section className="note-find" aria-label="页内查找" onKeyDown={event => {
      if (event.key === 'Tab' && mode === 'replace') {
        if (!event.shiftKey && event.target === input.current) {
          event.preventDefault()
          replaceInput.current?.select()
        } else if (event.shiftKey && event.target === replaceInput.current) {
          event.preventDefault()
          input.current?.select()
        }
      }
      if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target === input.current) {
        event.preventDefault()
        step(event.shiftKey ? -1 : 1)
      }
    }}>
      <div>
        <input autoFocus ref={input} onFocus={event => event.target.select()} aria-label="查找内容" placeholder="在当前笔记中查找" value={query}
          onChange={event => { setQuery(event.target.value); setIndex(0) }} />
        <output>{matches.length ? current + 1 : 0} / {matches.length}</output>
        <button type="button" title="区分大小写" aria-label="区分大小写" aria-pressed={exact}
          onClick={() => { setExact(!exact); setIndex(0) }}>Aa</button>
        <button type="button" aria-label="上一处" disabled={!matches.length} onClick={() => step(-1)}><ChevronUp size={14}/></button>
        <button type="button" aria-label="下一处" disabled={!matches.length} onClick={() => step(1)}><ChevronDown size={14}/></button>
        {editor.isEditable && <button type="button" aria-pressed={mode === 'replace'}
          onClick={() => setMode(mode === 'find' ? 'replace' : 'find')}>替换</button>}
        <button type="button" aria-label="关闭查找" onClick={close}><X size={14}/></button>
      </div>
      {mode === 'replace' && (
        <div>
          <input ref={replaceInput} aria-label="替换内容" placeholder="替换为" value={replacement}
            onChange={event => setReplacement(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) replace(false) }} />
          <button type="button" disabled={!matches.length} onClick={() => replace(false)}>替换当前</button>
          <button type="button" disabled={!matches.length} onClick={() => replace(true)}>全部替换</button>
        </div>
      )}
    </section>
  )
}
