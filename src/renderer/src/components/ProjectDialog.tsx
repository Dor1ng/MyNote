import { useMemo, useState } from 'react'
import { ArchiveRestore, Archive, Plus, Save, Trash2 } from 'lucide-react'
import { PROJECT_COLORS } from '../../../shared/constants'
import type { ProjectRecord, WorkbookSnapshot } from '../../../shared/types'
import { extractErrorMessage } from '../utils'
import { Modal } from './Modal'

interface ProjectDialogProps {
  snapshot: WorkbookSnapshot
  currentProjectId: string
  initialCreate?: boolean
  onClose: () => void
  onCreate: (name: string, color: string) => Promise<ProjectRecord>
  onUpdate: (project: ProjectRecord, patch: { name: string; color: string; weeklyReviewEnabled: boolean }) => Promise<ProjectRecord>
  onArchive: (projectId: string) => Promise<void>
  onRestore: (projectId: string) => Promise<void>
  onDelete: (projectId: string) => Promise<void>
  onShowToast: (message: string, tone?: 'default' | 'error') => void
}

export function ProjectDialog({
  snapshot,
  currentProjectId,
  initialCreate = false,
  onClose,
  onCreate,
  onUpdate,
  onArchive,
  onRestore,
  onDelete,
  onShowToast
}: ProjectDialogProps) {
  const allProjects = useMemo(
    () => [...snapshot.activeProjects, ...snapshot.archivedProjects],
    [snapshot.activeProjects, snapshot.archivedProjects]
  )
  const [selectedId, setSelectedId] = useState(currentProjectId || allProjects[0]?.id || '')
  const selected = allProjects.find((project) => project.id === selectedId) ?? null
  const [name, setName] = useState(selected?.name ?? '')
  const [color, setColor] = useState(selected?.color ?? PROJECT_COLORS[0])
  const [weekly, setWeekly] = useState(selected?.weeklyReviewEnabled ?? false)
  const [creating, setCreating] = useState(initialCreate)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(PROJECT_COLORS[1])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function chooseProject(project: ProjectRecord) {
    setSelectedId(project.id)
    setName(project.name)
    setColor(project.color)
    setWeekly(project.weeklyReviewEnabled)
    setCreating(false)
    setError('')
  }

  async function run(action: () => Promise<void>, success: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      onShowToast(success)
    } catch (reason) {
      setError(extractErrorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="项目管理"
      subtitle="项目拥有独立的日期、标签、回收站和搜索范围。"
      width={720}
      onClose={onClose}
      footer={
        <>
          <button className="button secondary" type="button" onClick={onClose}>
            关闭
          </button>
          {creating ? (
            <button
              className="button primary"
              type="button"
              disabled={busy || !newName.trim()}
              onClick={() =>
                void run(async () => {
                  const project = await onCreate(newName.trim(), newColor)
                  setNewName('')
                  chooseProject(project)
                }, '项目已创建')
              }
            >
              <Plus size={15} />
              创建项目
            </button>
          ) : (
            selected && (
              <button
                className="button primary"
                type="button"
                disabled={busy || !name.trim()}
                onClick={() =>
                  void run(async () => {
                    const updated = await onUpdate(selected, {
                      name: name.trim(),
                      color,
                      weeklyReviewEnabled: weekly
                    })
                    chooseProject(updated)
                  }, '项目设置已保存')
                }
              >
                <Save size={15} />
                保存设置
              </button>
            )
          )}
        </>
      }
    >
      <div className="project-dialog-layout">
        <aside className="project-dialog-list">
          <button
            className={`project-list-create ${creating ? 'selected' : ''}`}
            type="button"
            onClick={() => {
              setCreating(true)
              setError('')
            }}
          >
            <Plus size={14} />
            新建项目
          </button>
          <div className="menu-label">活动项目</div>
          {snapshot.activeProjects.map((project) => (
            <button
              key={project.id}
              className={`project-list-row ${selectedId === project.id && !creating ? 'selected' : ''}`}
              type="button"
              onClick={() => chooseProject(project)}
            >
              <span className="project-mark small" style={{ background: project.color }} />
              <span>{project.name}</span>
            </button>
          ))}
          {snapshot.archivedProjects.length > 0 && <div className="menu-label">已归档</div>}
          {snapshot.archivedProjects.map((project) => (
            <button
              key={project.id}
              className={`project-list-row ${selectedId === project.id && !creating ? 'selected' : ''}`}
              type="button"
              onClick={() => chooseProject(project)}
            >
              <span className="project-mark small" style={{ background: project.color }} />
              <span>{project.name}</span>
            </button>
          ))}
        </aside>

        <div className="project-dialog-detail">
          {creating ? (
            <>
              <label className="field">
                <span>项目名称</span>
                <input
                  className="text-input"
                  value={newName}
                  autoFocus
                  maxLength={60}
                  placeholder="例如：数据结构、英语、阅读"
                  onChange={(event) => setNewName(event.target.value)}
                />
              </label>
              <ColorPicker value={newColor} onChange={setNewColor} />
              <p className="field-hint">新项目会从空白开始，不会复制当前项目的笔记。</p>
            </>
          ) : selected ? (
            <>
              <label className="field">
                <span>项目名称</span>
                <input
                  className="text-input"
                  value={name}
                  maxLength={60}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <ColorPicker value={color} onChange={setColor} />
              <label className="switch-row">
                <span>
                  <strong>启用周复盘</strong>
                  <small>按周一至周日汇总统计，并生成可编辑的周复盘模板。</small>
                </span>
                <input
                  type="checkbox"
                  checked={weekly}
                  onChange={(event) => setWeekly(event.target.checked)}
                />
              </label>
              <div className="project-danger-zone">
                {selected.archivedAt ? (
                  <button
                    className="button secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => onRestore(selected.id), '项目已恢复')}
                  >
                    <ArchiveRestore size={14} />
                    恢复项目
                  </button>
                ) : (
                  <button
                    className="button secondary"
                    type="button"
                    disabled={busy || snapshot.activeProjects.length <= 1}
                    onClick={() => void run(() => onArchive(selected.id), '项目已归档')}
                  >
                    <Archive size={14} />
                    归档项目
                  </button>
                )}
                <button
                  className="button danger ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm('仅空项目可以永久删除。确定尝试删除该项目吗？')) return
                    void run(() => onDelete(selected.id), '项目已删除')
                  }}
                >
                  <Trash2 size={14} />
                  删除空项目
                </button>
              </div>
              <p className="field-hint">有内容的项目只能归档，归档不会删除任何笔记。</p>
            </>
          ) : (
            <div className="settings-empty">请选择一个项目</div>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      </div>
    </Modal>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="field">
      <span>项目颜色</span>
      <div className="color-swatches">
        {PROJECT_COLORS.map((color) => (
          <button
            key={color}
            className={`color-swatch ${value === color ? 'selected' : ''}`}
            type="button"
            aria-label={`选择颜色 ${color}`}
            style={{ background: color }}
            onClick={() => onChange(color)}
          />
        ))}
      </div>
    </div>
  )
}
