import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { formatChineseDate } from '../utils'
import { Modal } from './Modal'

interface QuickCaptureDialogProps {
  date: string
  onClose: () => void
  onSave: (text: string) => Promise<void>
}

export function QuickCaptureDialog({ date, onClose, onSave }: QuickCaptureDialogProps) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const length = Array.from(text).length

  return (
    <Modal
      title="快捷小记"
      subtitle={`记录到 ${formatChineseDate(date, true)}，最多 50 字。`}
      width={500}
      onClose={onClose}
      footer={
        <>
          <button className="button secondary" type="button" onClick={onClose}>取消</button>
          <button
            className="button primary"
            type="button"
            disabled={busy || !text.trim()}
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                await onSave(text.trim())
                onClose()
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : String(reason))
              } finally {
                setBusy(false)
              }
            }}
          >
            <Sparkles size={15} />
            保存小记
          </button>
        </>
      }
    >
      <label className="field quick-dialog-field">
        <span>小记内容</span>
        <textarea
          className="quick-dialog-textarea"
          autoFocus
          maxLength={50}
          rows={6}
          value={text}
          placeholder="写下此刻的想法、灵感或提醒……"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && text.trim()) {
              event.preventDefault()
              void onSave(text.trim()).then(onClose)
            }
          }}
        />
      </label>
      <div className="quick-dialog-counter">
        <span>{length}/50</span>
        <span>Ctrl+Enter 保存</span>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  )
}
