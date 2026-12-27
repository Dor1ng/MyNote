import type { Editor } from '@tiptap/core'
import { BookOpen, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AttachmentRecord, NoteRecord } from '../../../shared/types'
import type { MarkDraft, PdfMark } from '../../../shared/media'
import { extractErrorMessage } from '../utils'
import { loadPdf, recognizeImage } from './engines'
import { PdfViewer } from './PdfViewer'

const api = window.notesApi

interface ToolProps { editor: Editor; note: NoteRecord }

export function MediaTools({ editor, note }: ToolProps) {
  const [panel, setPanel] = useState<'pdf' | 'ocr' | null>(null)
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const [files, setFiles] = useState(note.attachments.filter(a => a.mimeType === 'application/pdf'))
  const [pdf, setPdf] = useState<{ file: AttachmentRecord; bytes: Uint8Array }>()
  const [page, setPage] = useState(1)
  const [marks, setMarks] = useState<PdfMark[]>([])
  const [draft, setDraft] = useState<MarkDraft | null>(null)
  const [comment, setComment] = useState('')
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const recognition = useRef(0)

  async function run(work: () => Promise<void>) {
    setError('')
    setStatus('')
    try { await work() } catch (reason) { setError(extractErrorMessage(reason)) }
  }

  useEffect(() => {
    const dom = editor.view.dom
    setTarget(dom.closest<HTMLElement>('.editor-pane'))
    async function ocr(file: AttachmentRecord | string) {
      const job = ++recognition.current
      setPanel('ocr')
      setText('')
      setStatus('正在加载本地中英文识别引擎…')
      setError('')
      try {
        const asset = typeof file === 'string'
          ? (await api.getNote(note.id))?.attachments.find(a => a.url === file)
          : file
        if (!asset?.mimeType.startsWith('image/')) throw new Error('只能识别本笔记中受管理的图片。')
        const media = await api.readMedia(note.id, asset.id)
        if (media.ocr) {
          if (job === recognition.current) {
            setText(media.ocr)
            setStatus('已读取识别结果，可在项目内搜索。')
          }
          return
        }
        const value = await recognizeImage(media.bytes, asset.mimeType, percent => {
          if (job === recognition.current) setStatus('正在本地识别 ' + percent + '%')
        })
        if (value) await api.saveOcr(note.id, asset.id, value)
        if (job === recognition.current) {
          setText(value)
          setStatus(value ? '已离线识别，可在项目内搜索。' : '未检测到文字，请尝试更清晰的图片。')
        }
      } catch (reason) {
        if (job === recognition.current) {
          setStatus('')
          setError(extractErrorMessage(reason))
        }
      }
    }
    function context(event: MouseEvent) {
      if (!(event.target instanceof HTMLImageElement) || !event.target.closest('.resizable-image')) return
      event.preventDefault()
      void ocr(event.target.src)
    }
    const paste = (event: Event) => { void ocr((event as CustomEvent<AttachmentRecord>).detail) }
    dom.addEventListener('contextmenu', context)
    dom.addEventListener('media-paste', paste)
    return () => {
      ++recognition.current
      dom.removeEventListener('contextmenu', context)
      dom.removeEventListener('media-paste', paste)
    }
  }, [editor, note.id])

  function select(next: MarkDraft | null) {
    setDraft(next)
    setComment(next?.comment ?? '')
    setStatus('')
  }
  function jump(next: number) {
    setPage(next)
    select(null)
  }
  function openPdf(file?: AttachmentRecord, incoming?: File) {
    if (busy) return
    setBusy(true)
    void run(async () => {
      if (incoming) {
        if (incoming.size > 50 * 1024 * 1024) throw new Error('单个附件不能超过 50MB')
        const bytes = new Uint8Array(await incoming.arrayBuffer())
        try {
          const doc = await loadPdf(bytes)
          await doc.loadingTask.destroy()
        } catch {
          throw new Error('请导入完整、未加密的 PDF 文件。')
        }
        file = await api.saveAttachment({ noteId: note.id, projectId: note.projectId,
          fileName: incoming.name, mimeType: 'application/pdf', bytes })
        const imported = file
        setFiles(prev => [...prev, imported])
      }
      if (!file) return
      const [{ bytes }, items] = await Promise.all([api.readMedia(note.id, file.id), api.pdfMarks(note.id, file.id)])
      setPdf({ file, bytes })
      jump(1)
      setMarks(items)
    }).finally(() => setBusy(false))
  }

  function insert(value: string) {
    if (!value || !editor.isEditable) return
    if (note.type === 'quick' && Array.from(editor.getText() + value).length > 50) {
      setError('插入后超过小记的 50 字限制，请复制到其他笔记。')
      return
    }
    const paragraphs = value.split(/\r?\n/).map(line => ({
      type: 'paragraph', content: line ? [{ type: 'text', text: line }] : []
    }))
    // Preserve the source image if ProseMirror has selected it as a node.
    const to = editor.state.selection.to
    editor.chain().focus().insertContentAt(to, paragraphs).run()
    setStatus('已插入正文')
    setError('')
  }
  function copy(value: string) {
    void run(async () => {
      await navigator.clipboard.writeText(value)
      setStatus('已复制')
    })
  }
  function saveMark(highlight = false) {
    if (!pdf) return
    void run(async () => {
      const value = draft ?? { text: '', rects: [], page }
      const saved = await api.savePdfMark(note.id, pdf.file.id, { ...value, comment: highlight ? '' : comment.trim() })
      setMarks(prev => [...prev.filter(m => m.id !== saved.id), saved].sort((a, b) => a.page - b.page))
      select(null)
      window.getSelection()?.removeAllRanges()
      setStatus('已保存')
    })
  }
  const excerpt = (mark: MarkDraft) => mark.text + '\n——《' + pdf!.file.fileName + '》第 ' + mark.page + ' 页'
  const open = panel !== null
  return <>
    <button className="button ghost" type="button" title="导入和阅读 PDF" onClick={() => {
      ++recognition.current
      setPanel(panel === 'pdf' ? null : 'pdf')
      setStatus('')
      setError('')
      if (!pdf && files.length) openPdf(files[0])
    }}><BookOpen size={14} />PDF</button>
    {open && target && createPortal(<aside className="media-reader" aria-label="本地资料">
      <div className="media-actions">
        <strong>{panel === 'pdf' ? 'PDF 阅读' : '图片文字识别'}</strong>
        {panel === 'pdf' && <>
          {files.length > 0 && <select aria-label="已导入的 PDF" value={pdf?.file.id ?? ''} disabled={busy}
            onChange={e => openPdf(files.find(f => f.id === e.target.value))}>
            {files.map(f => <option key={f.id} value={f.id}>{f.fileName}</option>)}
          </select>}
          <button disabled={busy} onClick={() => input.current?.click()}>{busy ? '正在读取…' : '导入 PDF'}</button>
          <input ref={input} hidden type="file" accept="application/pdf,.pdf" onChange={e => {
            const file = e.target.files?.[0]
            if (file) openPdf(undefined, file)
            e.target.value = ''
          }} />
        </>}
        <button className="media-close" aria-label="关闭资料" onClick={() => setPanel(null)}><X size={15} /></button>
      </div>
      {panel === 'ocr' ? <>
        <textarea className="ocr-result" aria-label="识别结果" readOnly value={text} />
        <div className="media-actions">
          <button disabled={!text} onClick={() => copy(text)}>复制文字</button>
          <button disabled={!text} onClick={() => insert(text)}>插入正文</button>
        </div>
      </> : pdf ? <>
        <PdfViewer key={pdf.file.id} bytes={pdf.bytes} page={page} onPage={jump} marks={marks} onSelect={select} />
        <div className="media-actions">
          <button disabled={!draft?.text} onClick={() => copy(draft!.text)}>复制选区</button>
          <button disabled={!draft?.text || !!draft.id} onClick={() => saveMark(true)}>高亮</button>
          <button disabled={!draft?.text} onClick={() => insert(excerpt(draft!))}>摘录到正文</button>
        </div>
        <div className="media-actions">
          <input className="media-comment" value={comment} maxLength={10000} placeholder={'第 ' + page + ' 页批注'}
            onChange={e => setComment(e.target.value)} />
          <button disabled={!comment.trim()} onClick={() => saveMark()}>{draft?.id ? '保存修改' : '添加批注'}</button>
          {draft?.id && <button onClick={() => select(null)}>取消</button>}
        </div>
        {marks.length > 0 && <div className="pdf-marks">
          {marks.map(m => <div className="media-actions" key={m.id}>
            <button className="pdf-mark" title={m.text + '\n' + m.comment} onClick={() => { setPage(m.page); select(m) }}>
              第 {m.page} 页 · {m.comment || m.text}
            </button>
            <button onClick={() => { setPage(m.page); select(m) }}>编辑</button>
            <button onClick={() => void run(async () => {
              await api.deletePdfMark(note.id, pdf.file.id, m.id)
              setMarks(prev => prev.filter(item => item.id !== m.id))
              select(null)
            })}>删除</button>
          </div>)}
        </div>}
      </> : <p className="field-hint">导入 PDF 后可在这里并排阅读、摘录和批注。附件保存到当前笔记，原文件保持不变。</p>}
      {status && <small role="status">{status}</small>}
      {error && <small className="form-error" role="alert">{error}</small>}
    </aside>, target)}
  </>
}
