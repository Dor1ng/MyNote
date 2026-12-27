import {
  BookOpenText,
  BookCopy,
  ListChecks,
  CircleHelp,
  Lightbulb,
  NotebookPen,
  RotateCcw,
  Sparkles
} from 'lucide-react'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type { NoteType } from '../../../shared/types'
import { Modal } from './Modal'

const OPTIONS: { type: NoteType; description: string; icon: typeof NotebookPen }[] = [
  { type: 'quick', description: '零碎想法和灵感，最多 50 字', icon: Sparkles },
  { type: 'daily_review', description: '按引导模板总结今天的学习', icon: NotebookPen },
  { type: 'tip', description: '值得复用的小技巧或结论', icon: Lightbulb },
  { type: 'question', description: '记录尚未解决的问题', icon: CircleHelp },
  { type: 'mistake', description: '错误理解和正确解释', icon: RotateCcw },
  { type: 'summary', description: '课程、章节或资料的结构化总结', icon: BookOpenText }
]

export function NewNoteDialog({
  onClose,
  onTask,
  onTemplates,
  onSelect
}: {
  onClose: () => void
  onTask: () => void
  onTemplates: () => void
  onSelect: (type: NoteType) => void
}) {
  return (
    <Modal title="新建笔记" subtitle="选择要创建的笔记类型。" width={560} onClose={onClose}>
      <div className="new-note-dialog-grid">
        {OPTIONS.map(({ type, description, icon: Icon }) => (
          <button
            key={type}
            className="new-note-option"
            type="button"
            onClick={() => {
              onSelect(type)
              onClose()
            }}
          >
            <span className="new-note-option-icon" style={{ color: NOTE_TYPE_META[type].color }}>
              <Icon size={18} />
            </span>
            <span>
              <strong>{NOTE_TYPE_META[type].label}</strong>
              <small>{description}</small>
            </span>
          </button>
        ))}
        <button className="new-note-option" type="button" onClick={() => { onClose(); onTask() }}>
          <span className="new-note-option-icon" style={{ color: 'var(--success)' }}><ListChecks size={18}/></span>
          <span><strong>待办</strong><small>安排日期、重复周期和桌面提醒</small></span>
        </button>
        <button className="new-note-option" type="button" onClick={() => { onClose(); onTemplates() }}>
          <span className="new-note-option-icon" style={{ color: 'var(--accent)' }}><BookCopy size={18}/></span>
          <span><strong>我的模板</strong><small>从模板新建或管理富文本模板</small></span>
        </button>
      </div>
    </Modal>
  )
}
