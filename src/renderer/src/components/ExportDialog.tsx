import { PdfViewer } from '../media/PdfViewer'
import type { PdfPreview, PdfRequest } from '../../../shared/media'
import { isDirty } from '../editing/drafts'
import { useState, useEffect } from 'react'
import { Download } from 'lucide-react'
import type { ExportFormat, NoteRecord, ProjectRecord } from '../../../shared/types'
import { extractErrorMessage } from '../utils'
import { Modal } from './Modal'

interface ExportDialogProps {
  note: NoteRecord
  project: ProjectRecord
  selectedDate: string
  onClose: () => void
  onExport: (scope: 'note' | 'day' | 'range', format: ExportFormat, startDate?: string, endDate?: string) => Promise<void>
}

export function ExportDialog({ note, project, selectedDate, onClose, onExport }: ExportDialogProps) {
  const [scope, setScope] = useState<'note' | 'day' | 'range'>('note')
  const [format, setFormat] = useState<ExportFormat | 'pdf'>('md')
  const [startDate, setStartDate] = useState(selectedDate)
  const [endDate, setEndDate] = useState(selectedDate)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [paper, setPaper] = useState<PdfRequest['paper']>('A4')
  const [margin, setMargin] = useState('15')
  const [page, setPage] = useState(1)
  const [preview, setPreview] = useState<PdfPreview>()
  const pdf = format === 'pdf'

  useEffect(() => {
    setError('')
    setPreview(undefined)
    setPage(1)
    if (!pdf) return
    if (!margin || Number(margin) < 0 || Number(margin) > 50) {
      setError('页边距应为 0 到 50 毫米')
      return
    }
    let discarded = false
    let token: string | undefined
    const timer = window.setTimeout(() => {
      window.notesApi.previewPdf({ projectId: project.id, scope, noteId: note.id, date: selectedDate,
        startDate, endDate, paper, margin: Number(margin) }).then(result => {
        if (discarded) void window.notesApi.discardPdf(result.token)
        else {
          token = result.token
          setPreview(result)
        }
      }, reason => { if (!discarded) setError(extractErrorMessage(reason)) })
    }, 350)
    return () => {
      discarded = true
      window.clearTimeout(timer)
      if (token) void window.notesApi.discardPdf(token)
    }
  }, [pdf, project.id, scope, note.id, selectedDate, startDate, endDate, paper, margin])

  return (
    <Modal
      title="导出笔记"
      subtitle={`仅导出项目“${project.name}”中的内容。`}
      width={pdf ? 950 : 520}
      onClose={onClose}
      footer={
        <>
          <button className="button secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy || (pdf && !preview)}
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                if (format === 'pdf') {
                  if (!preview || (await window.notesApi.savePdf(preview.token)).canceled) return
                } else await onExport(scope, format, startDate, endDate)
                onClose()
              } catch (reason) {
                setError(extractErrorMessage(reason))
              } finally {
                setBusy(false)
              }
            }}
          >
            <Download size={15} />
            选择位置并导出
          </button>
        </>
      }
    >
      <div className={pdf ? 'export-layout pdf-layout' : 'export-layout'}>
        <div>
          <fieldset className="choice-group">
            <legend>导出范围</legend>
            <label className="choice-card">
              <input type="radio" checked={scope === 'note'} onChange={() => setScope('note')} />
              <span>
                <strong>当前笔记</strong>
                <small>{note.title}</small>
              </span>
            </label>
            <label className="choice-card">
              <input type="radio" checked={scope === 'day'} onChange={() => setScope('day')} />
              <span>
                <strong>当前整天</strong>
                <small>{selectedDate} 的全部笔记合并到一个文件</small>
              </span>
            </label>
            <label className="choice-card">
              <input type="radio" checked={scope === 'range'} onChange={() => setScope('range')} />
              <span>
                <strong>日期范围</strong>
                <small>{pdf ? '按日期排序，合并为一个 PDF' : '每天生成一个文件'}</small>
              </span>
            </label>
          </fieldset>

          {scope === 'range' && (
            <div className="date-range-fields">
              <label className="field">
                <span>开始日期</span>
                <input className="text-input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
              </label>
              <label className="field">
                <span>结束日期</span>
                <input className="text-input" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
              </label>
            </div>
          )}

          <fieldset className="choice-group compact-choices">
            <legend>文件格式</legend>
            <label className="choice-inline">
              <input type="radio" checked={format === 'md'} onChange={() => setFormat('md')} />
              Markdown
            </label>
            <label className="choice-inline">
              <input type="radio" checked={format === 'txt'} onChange={() => setFormat('txt')} />
              纯文本
            </label>
            <label className="choice-inline">
              <input type="radio" checked={pdf} onChange={() => setFormat('pdf')} />
              PDF
            </label>
          </fieldset>

          {pdf ? <div className="media-actions pdf-options">
            <label>纸张 <select value={paper} onChange={e => setPaper(e.target.value as PdfRequest['paper'])}>
              <option>A4</option><option>A5</option><option>Letter</option>
            </select></label>
            <label>页边距（毫米） <input type="number" min="0" max="50" value={margin}
              onChange={e => setMargin(e.target.value)} /></label>
          </div> : <p className="field-hint">
            Markdown 会保留标题、列表、表格、代码与图片；字体颜色和字号等视觉样式无法写入标准 Markdown。
          </p>}
          <p className={isDirty(note.id) ? 'form-error' : 'field-hint'}>
            {isDirty(note.id) ? '当前笔记有未保存的修改。导出仅使用上次保存的版本。' : '仅导出已保存的笔记内容。'}
          </p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        {pdf && <div className="pdf-preview">
          {preview ? <PdfViewer key={preview.token} bytes={preview.bytes} page={page} onPage={setPage} />
            : !error && <p>正在生成 PDF 预览…</p>}
        </div>}
      </div>
    </Modal>
  )
}
