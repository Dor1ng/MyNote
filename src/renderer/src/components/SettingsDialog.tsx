import { useEffect, useState } from 'react'
import {
  Archive,
  BookOpenText,
  Database,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Save,
  Trash2
} from 'lucide-react'
import { CHANGELOG, CURRENT_VERSION } from '../../../shared/changelog'
import type { AppSettings, StorageUsage } from '../../../shared/types'
import { extractErrorMessage, formatBytes, formatDateTime } from '../utils'
import { FontSettings, type Typography } from '../editing/Typography'
import { Modal } from './Modal'

interface SettingsDialogProps {
  settings: AppSettings
  storage: StorageUsage
  dataRoot: string
  initialTab?: 'general' | 'storage' | 'changelog'
  onClose: () => void
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  onUpdateQuota: (enabled: boolean, bytes: number) => Promise<StorageUsage>
  onRecalculate: () => Promise<StorageUsage>
  onOpenFolder: () => Promise<void>
  onEmptyTrash: () => Promise<void>
  onBackup: () => Promise<void>
  onShowToast: (message: string, tone?: 'default' | 'error') => void
}

export function SettingsDialog({
  settings,
  storage,
  dataRoot,
  initialTab = 'general',
  onClose,
  onUpdateSettings,
  onUpdateQuota,
  onRecalculate,
  onOpenFolder,
  onEmptyTrash,
  onBackup,
  onShowToast
}: SettingsDialogProps) {
  const [tab, setTab] = useState(initialTab)
  const [retentionDays, setRetentionDays] = useState(String(settings.trashRetentionDays))
  const [typography, setTypography] = useState<Typography>(() => ({
    bodyFont: settings.bodyFont,
    bodyFontSize: settings.bodyFontSize,
    codeFont: settings.codeFont,
    codeHighlight: settings.codeHighlight,
    codeFontSize: settings.codeFontSize
  }))
  const [pageMargin, setPageMargin] = useState(String(settings.pageMargin))
  const [saveMode, setSaveMode] = useState<'auto' | 'manual'>(settings.saveMode)
  const [autoSaveSeconds, setAutoSaveSeconds] = useState(String(settings.autoSaveSeconds))
  const [quotaEnabled, setQuotaEnabled] = useState(settings.quotaEnabled)
  const [quotaGb, setQuotaGb] = useState(String(Math.round((settings.quotaBytes / 1024 ** 3) * 10) / 10))
  const [localStorage, setLocalStorage] = useState(storage)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setLocalStorage(storage)
  }, [storage])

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
      title="设置"
      subtitle="所有笔记、图片和数据库文件都保存在本机。"
      width={780}
      onClose={onClose}
      footer={
        <>
          <button className="button secondary" type="button" onClick={onClose}>
            关闭
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await onUpdateSettings({
                  trashRetentionDays: Number(retentionDays),
                  ...typography,
                  pageMargin: Number(pageMargin),
                  saveMode,
                  autoSaveSeconds: Number(autoSaveSeconds)
                })
                const updated = await onUpdateQuota(quotaEnabled, Math.round(Number(quotaGb) * 1024 ** 3))
                setLocalStorage(updated)
              }, '设置已保存')
            }
          >
            保存设置
          </button>
        </>
      }
    >
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label="设置分类">
          <button className={tab === 'general' ? 'active' : ''} type="button" onClick={() => setTab('general')}>
            <ShieldAlert size={15} />
            通用
          </button>
          <button className={tab === 'storage' ? 'active' : ''} type="button" onClick={() => setTab('storage')}>
            <HardDrive size={15} />
            存储管理
          </button>
          <button className={tab === 'changelog' ? 'active' : ''} type="button" onClick={() => setTab('changelog')}>
            <BookOpenText size={15} />
            更新日志
          </button>
        </nav>
        <div className="settings-content">
          {tab === 'general' && (
            <>
              <section className="settings-section">
                <div className="settings-section-heading">
                  <Trash2 size={16} />
                  <div>
                    <h3>回收站</h3>
                    <p>删除的笔记会保留指定天数，之后自动永久删除。</p>
                  </div>
                </div>
                <label className="field horizontal-field">
                  <span>保留天数</span>
                  <input
                    className="number-input"
                    type="number"
                    min={1}
                    max={3650}
                    value={retentionDays}
                    onChange={(event) => setRetentionDays(event.target.value)}
                  />
                </label>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <Archive size={16} />
                  <div>
                    <h3>编辑器页面</h3>
                    <p>默认字体和字号仅应用于未单独设置格式的文字。</p>
                  </div>
                </div>
                <FontSettings value={typography} onChange={setTypography} />
                <label className="field horizontal-field">
                  <span>自动识别代码语言并高亮语法</span>
                  <input type="checkbox" checked={typography.codeHighlight}
                    onChange={event => setTypography({ ...typography, codeHighlight: event.target.checked })} />
                </label>
                <label className="field horizontal-field">
                  <span>左右页边距</span>
                  <span className="input-suffix">
                    <input
                      className="number-input"
                      type="number"
                      min={24}
                      max={160}
                      value={pageMargin}
                      onChange={(event) => setPageMargin(event.target.value)}
                    />
                    px
                  </span>
                </label>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <Save size={16} />
                  <div>
                    <h3>保存方式</h3>
                    <p>可以延迟自动保存，也可以完全手动保存；随时可按 Ctrl+S 立即保存。</p>
                  </div>
                </div>
                <div className="two-field-grid">
                  <label className="field">
                    <span>保存策略</span>
                    <select
                      className="text-input"
                      value={saveMode}
                      onChange={(event) => setSaveMode(event.target.value as 'auto' | 'manual')}
                    >
                      <option value="auto">延迟自动保存</option>
                      <option value="manual">仅手动保存</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>自动保存间隔</span>
                    <span className="input-suffix">
                      <input
                        className="number-input"
                        type="number"
                        min={1}
                        max={60}
                        disabled={saveMode === 'manual'}
                        value={autoSaveSeconds}
                        onChange={(event) => setAutoSaveSeconds(event.target.value)}
                      />
                      秒
                    </span>
                  </label>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <FolderOpen size={16} />
                  <div>
                    <h3>数据位置</h3>
                    <p>数据库和图片附件保存在下面这个文件夹中。</p>
                  </div>
                </div>
                <div className="path-box">
                  <code>{dataRoot}</code>
                  <button
                    className="button secondary compact"
                    type="button"
                    onClick={() => void run(onOpenFolder, '已打开数据文件夹')}
                  >
                    <FolderOpen size={14} />
                    打开
                  </button>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <Archive size={16} />
                  <div>
                    <h3>手动备份</h3>
                    <p>将数据库与全部项目附件打包为 ZIP。不会自动执行。</p>
                  </div>
                </div>
                <div className="inline-actions">
                  <button className="button secondary" type="button" onClick={() => void run(onBackup, '备份已创建')}>
                    立即备份
                  </button>
                  <span className="field-hint">
                    {settings.lastBackupAt ? `最近备份：${formatDateTime(settings.lastBackupAt)}` : '尚未备份'}
                  </span>
                </div>
              </section>
            </>
          )}
          {tab === 'storage' && (
            <>
              <section className="storage-overview">
                <div className="storage-ring" style={{ '--percent': Math.min(100, localStorage.percent) } as React.CSSProperties}>
                  <span>{localStorage.quotaEnabled ? `${localStorage.percent}%` : '已用'}</span>
                  <small>{formatBytes(localStorage.totalBytes)}</small>
                </div>
                <div className="storage-summary">
                  <h3>本地笔记存储</h3>
                  <p>
                    {localStorage.quotaEnabled
                      ? `上限 ${formatBytes(localStorage.limitBytes ?? 0)}，剩余 ${formatBytes(localStorage.remainingBytes ?? 0)}`
                      : '当前未设置存储上限'}
                  </p>
                  <div className="storage-warning-line">
                    {localStorage.warning === 'none' && '空间充足'}
                    {localStorage.warning === 'warning' && '已达到 80% 预警线'}
                    {localStorage.warning === 'critical' && '空间即将耗尽，请及时清理'}
                    {localStorage.warning === 'full' && '已达到上限，文字仍可保存，图片附件暂停添加'}
                  </div>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <Database size={16} />
                  <div>
                    <h3>容量上限</h3>
                    <p>统计数据库、附件和回收站内容，不包含导出文件与手动备份。</p>
                  </div>
                </div>
                <label className="switch-row">
                  <span>
                    <strong>启用容量上限</strong>
                    <small>达到上限时仍可保存文字，但会暂停图片附件。</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={quotaEnabled}
                    onChange={(event) => setQuotaEnabled(event.target.checked)}
                  />
                </label>
                {quotaEnabled && (
                  <label className="field horizontal-field">
                    <span>上限大小</span>
                    <span className="input-suffix">
                      <input
                        className="number-input"
                        type="number"
                        min={0.5}
                        max={100}
                        step={0.5}
                        value={quotaGb}
                        onChange={(event) => setQuotaGb(event.target.value)}
                      />
                      GB
                    </span>
                  </label>
                )}
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <HardDrive size={16} />
                  <div>
                    <h3>空间构成</h3>
                    <p>数据库包含全部文字笔记、标签和设置。</p>
                  </div>
                </div>
                <div className="usage-breakdown">
                  <UsageLine label="数据库" bytes={localStorage.databaseBytes} total={localStorage.totalBytes} />
                  <UsageLine label="图片附件" bytes={localStorage.attachmentBytes} total={localStorage.totalBytes} />
                  <UsageLine label="其中回收站" bytes={localStorage.trashBytes} total={localStorage.totalBytes} />
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <Database size={16} />
                  <div>
                    <h3>各项目占用</h3>
                    <p>按文字内容与图片附件估算，总数以上方为准。</p>
                  </div>
                </div>
                <div className="project-usage-list">
                  {localStorage.projects.map((project) => (
                    <div className="project-usage-row" key={project.projectId}>
                      <span>{project.projectName}</span>
                      <div className="mini-progress">
                        <i
                          style={{
                            width: `${localStorage.totalBytes ? Math.max(2, (project.bytes / localStorage.totalBytes) * 100) : 0}%`
                          }}
                        />
                      </div>
                      <small>{formatBytes(project.bytes)}</small>
                    </div>
                  ))}
                </div>
                <div className="inline-actions">
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        setLocalStorage(await onRecalculate())
                      }, '容量已重新计算')
                    }
                  >
                    <RefreshCw size={14} />
                    重新计算
                  </button>
                  <button
                    className="button secondary danger-text"
                    type="button"
                    onClick={() => {
                      if (!window.confirm('清空当前项目回收站会永久删除其中的笔记，确定继续吗？')) return
                      void run(onEmptyTrash, '当前项目回收站已清空')
                    }}
                  >
                    <Trash2 size={14} />
                    清空当前项目回收站
                  </button>
                </div>
              </section>
            </>
          )}
          {tab === 'changelog' && (
            <div className="changelog-view">
              <div className="changelog-current">
                <BookOpenText size={18} />
                <div>
                  <strong>我的笔记 {CURRENT_VERSION}</strong>
                  <span>每次推送都会在这里记录与上一版本的变化。</span>
                </div>
              </div>
              {CHANGELOG.map((entry) => (
                <section className="changelog-entry" key={entry.version}>
                  <header>
                    <div>
                      <strong>v{entry.version}</strong>
                      <span>{entry.title}</span>
                    </div>
                    <small>{entry.date} · {entry.commit}</small>
                  </header>
                  <ul>
                    {entry.changes.map((change) => <li key={change}>{change}</li>)}
                  </ul>
                </section>
              ))}
            </div>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      </div>
    </Modal>
  )
}

function UsageLine({ label, bytes, total }: { label: string; bytes: number; total: number }) {
  return (
    <div className="usage-line">
      <span>{label}</span>
      <div className="mini-progress">
        <i style={{ width: `${total ? Math.max(1, (bytes / total) * 100) : 0}%` }} />
      </div>
      <small>{formatBytes(bytes)}</small>
    </div>
  )
}
