import { useState } from 'react'
import { MoveRight } from 'lucide-react'
import type { NoteRecord, ProjectRecord } from '../../../shared/types'
import { extractErrorMessage } from '../utils'
import { Modal } from './Modal'

interface MoveNoteDialogProps {
  note: NoteRecord
  projects: ProjectRecord[]
  currentProject: ProjectRecord
  onClose: () => void
  onMove: (projectId: string, date: string) => Promise<void>
}

export function MoveNoteDialog({ note, projects, currentProject, onClose, onMove }: MoveNoteDialogProps) {
  const [projectId, setProjectId] = useState(note.projectId)
  const [date, setDate] = useState(note.noteDate)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return (
    <Modal
      title="移动笔记"
      subtitle={`当前位于“${currentProject.name}”。`}
      width={500}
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
                await onMove(projectId, date)
                onClose()
              } catch (reason) {
                setError(extractErrorMessage(reason))
              } finally {
                setBusy(false)
              }
            }}
          >
            <MoveRight size={15} />
            确认移动
          </button>
        </>
      }
    >
      <div className="two-field-grid">
        <label className="field">
          <span>目标项目</span>
          <select className="text-input" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>目标日期</span>
          <input className="text-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
      </div>
      <p className="field-hint">
        标签会按名称映射到目标项目。每日复盘和周复盘在目标日期若已存在，移动会失败。
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  )
}
