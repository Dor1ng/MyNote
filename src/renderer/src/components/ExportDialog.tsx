import { useState } from 'react'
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
  const [format, setFormat] = useState<ExportFormat>('md')
  const [startDate, setStartDate] = useState(selectedDate)
  const [endDate, setEndDate] = useState(selectedDate)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return (
    <Modal
      title="导出笔记"
      subtitle={`仅导出项目“${project.name}”中的内容。`}
      width={520}
      onClose={onClose}
      footer={
        <>
          <button className="button secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                await onExport(scope, format, startDate, endDate)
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
            <small>每天生成一个文件</small>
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
      </fieldset>

      <p className="field-hint">
        Markdown 会保留标题、列表、表格、代码与图片；字体颜色和字号等视觉样式无法写入标准 Markdown。
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  )
}
