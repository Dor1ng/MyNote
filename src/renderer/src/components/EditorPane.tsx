import { Extension } from '@tiptap/core'
import { useEditor, EditorContent } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { TextStyle } from '@tiptap/extension-text-style'
import { TextAlign } from '@tiptap/extension-text-align'
import { Highlight } from '@tiptap/extension-highlight'
import { Color } from '@tiptap/extension-color'
import { FontFamily } from '@tiptap/extension-font-family'
import { Image } from '@tiptap/extension-image'
import { Placeholder } from '@tiptap/extension-placeholder'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import { Table, TableCell, TableHeader } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Calendar,
  CheckSquare,
  ChevronRight,
  Code2,
  Download,
  Highlighter,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  MoveRight,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Undo2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type {
  NoteRecord,
  NoteStatus,
  ProjectRecord,
  SaveNoteInput
} from '../../../shared/types'
import { extractErrorMessage, formatChineseDate } from '../utils'

const FontSize = Extension.create({
  name: 'fontSize',
  addOptions() {
    return {
      types: ['textStyle']
    }
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => element.style.fontSize || null,
            renderHTML: (attributes) => {
              if (!attributes.fontSize) return {}
              return { style: `font-size: ${attributes.fontSize}` }
            }
          }
        }
      }
    ]
  }
})

type SaveState = 'saved' | 'saving' | 'dirty' | 'error'

interface DraftData {
  title: string
  contentJson: Record<string, unknown>
  contentHtml: string
  plainText: string
  tags: string[]
  status: NoteStatus
}

interface EditorPaneProps {
  note: NoteRecord | null
  project: ProjectRecord
  activeProjects: ProjectRecord[]
  onSave: (input: SaveNoteInput) => Promise<NoteRecord>
  onSaved: (note: NoteRecord) => void
  onDelete: () => void
  onRestore: () => void
  onPermanentDelete: () => void
  onMoveRequest: () => void
  onExportRequest: () => void
  onShowToast: (message: string, tone?: 'default' | 'error') => void
}

export function EditorPane({
  note,
  project,
  activeProjects,
  onSave,
  onSaved,
  onDelete,
  onRestore,
  onPermanentDelete,
  onMoveRequest,
  onExportRequest,
  onShowToast
}: EditorPaneProps) {
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [status, setStatus] = useState<NoteStatus>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [, setRevision] = useState(0)
  const latestRef = useRef<DraftData | null>(null)
  const dirtyRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const hydratingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const onSaveRef = useRef(onSave)
  const onSavedRef = useRef(onSaved)
  const onShowToastRef = useRef(onShowToast)
  const queueSaveRef = useRef<() => void>(() => {})
  const persistNowRef = useRef<() => Promise<void>>(async () => {})

  onSaveRef.current = onSave
  onSavedRef.current = onSaved
  onShowToastRef.current = onShowToast

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true },
        underline: {}
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TextStyle,
      FontSize,
      FontFamily,
      Color,
      Highlight.configure({ multicolor: true }),
      Image.configure({ allowBase64: false }),
      Placeholder.configure({ placeholder: '开始记录今天的学习与思考……' }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell
    ],
    []
  )

  const editor = useEditor({
    extensions,
    content: note?.contentJson ?? { type: 'doc', content: [] },
    editable: Boolean(note && !note.deletedAt),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'tiptap-document',
        spellcheck: 'true'
      }
    },
    onUpdate: ({ editor: current }) => {
      if (hydratingRef.current || !latestRef.current) return
      latestRef.current.contentJson = current.getJSON()
      latestRef.current.contentHtml = current.getHTML()
      latestRef.current.plainText = current.getText({ blockSeparator: '\n' })
      queueSaveRef.current()
    }
  })

  useEffect(() => {
    if (!editor) return
    const rerender = () => setRevision((value) => value + 1)
    editor.on('transaction', rerender)
    return () => {
      editor.off('transaction', rerender)
    }
  }, [editor])

  useEffect(() => {
    if (!note) {
      setTitle('')
      setTags([])
      setStatus(null)
      latestRef.current = null
      return
    }
    if (dirtyRef.current) void persistNowRef.current()
    hydratingRef.current = true
    setTitle(note.title)
    setTags(note.tags)
    setStatus(note.status)
    setTagInput('')
    setSaveState(note.deletedAt ? 'saved' : 'saved')
    latestRef.current = {
      title: note.title,
      contentJson: note.contentJson,
      contentHtml: note.contentHtml,
      plainText: note.plainText,
      tags: note.tags,
      status: note.status
    }
    dirtyRef.current = false
    if (timerRef.current) window.clearTimeout(timerRef.current)
    editor?.commands.setContent(note.contentJson, { emitUpdate: false })
    editor?.setEditable(!note.deletedAt)
    window.setTimeout(() => {
      hydratingRef.current = false
    }, 0)
  }, [note?.id, editor])

  useEffect(() => {
    if (!note) return
    editor?.setEditable(!note.deletedAt)
  }, [editor, note?.deletedAt])

  const queueSave = useCallback(() => {
    if (!note || note.deletedAt || !latestRef.current) return
    dirtyRef.current = true
    setSaveState('dirty')
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      void persistNowRef.current()
    }, 700)
  }, [note?.id, note?.deletedAt])

  const persistNow = useCallback(async () => {
    if (!note || note.deletedAt || !latestRef.current) return
    if (timerRef.current) window.clearTimeout(timerRef.current)
    const draft = latestRef.current
    setSaveState('saving')
    try {
      const saved = await onSaveRef.current({
        id: note.id,
        projectId: note.projectId,
        noteDate: note.noteDate,
        type: note.type,
        title: draft.title,
        contentJson: draft.contentJson,
        contentHtml: draft.contentHtml,
        plainText: draft.plainText,
        status: draft.status,
        tags: draft.tags,
        weekStart: note.weekStart
      })
      dirtyRef.current = false
      setSaveState('saved')
      onSavedRef.current(saved)
    } catch (error) {
      setSaveState('error')
      onShowToastRef.current(extractErrorMessage(error), 'error')
    }
  }, [note?.id, note?.deletedAt])

  queueSaveRef.current = queueSave
  persistNowRef.current = persistNow

  const addTag = () => {
    const value = tagInput.trim().replace(/^#/, '')
    if (!value || tags.some((tag) => tag.toLowerCase() === value.toLowerCase())) {
      setTagInput('')
      return
    }
    const next = [...tags, value].slice(0, 20)
    setTags(next)
    setTagInput('')
    if (latestRef.current) latestRef.current.tags = next
    queueSave()
  }

  const updateTitle = (value: string) => {
    setTitle(value)
    if (latestRef.current) latestRef.current.title = value
    queueSave()
  }

  const updateStatus = (value: NoteStatus) => {
    setStatus(value)
    if (latestRef.current) latestRef.current.status = value
    queueSave()
  }

  const removeTag = (tag: string) => {
    const next = tags.filter((item) => item !== tag)
    setTags(next)
    if (latestRef.current) latestRef.current.tags = next
    queueSave()
  }

  const insertLink = () => {
    if (!editor) return
    const previous = editor.getAttributes('link').href as string | undefined
    const url = window.prompt('输入链接地址', previous ?? 'https://')
    if (url === null) return
    if (!url.trim()) {
      editor.chain().focus().unsetLink().run()
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  const uploadImage = async (file: File) => {
    if (!note || !editor) return
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      onShowToast('仅支持 PNG、JPEG、WebP 和 GIF 图片', 'error')
      return
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const attachment = await window.notesApi.saveAttachment({
        noteId: note.id,
        projectId: note.projectId,
        fileName: file.name || 'image',
        mimeType: file.type,
        bytes
      })
      editor.chain().focus().setImage({ src: attachment.url, alt: attachment.fileName }).run()
      onShowToast('图片已保存到本地附件目录')
    } catch (error) {
      onShowToast(extractErrorMessage(error), 'error')
    }
  }

  const handleImageFiles = (files: FileList | File[]) => {
    const list = [...files].filter((file) => file.type.startsWith('image/'))
    for (const file of list) void uploadImage(file)
    return list.length > 0
  }

  if (!note) {
    return (
      <main className="editor-pane empty-editor">
        <div className="empty-editor-card">
          <span className="empty-editor-icon">
            <NotebookPlaceholder />
          </span>
          <h2>从一篇笔记开始</h2>
          <p>选择左侧笔记，或使用“新建”创建今天的记录。</p>
        </div>
      </main>
    )
  }

  const meta = NOTE_TYPE_META[note.type]
  const isDeleted = Boolean(note.deletedAt)
  const statusOptions = meta.statuses ?? []

  return (
    <main
      className={`editor-pane ${isDeleted ? 'has-deleted-banner' : ''}`}
      style={{ '--note-color': meta.color } as React.CSSProperties}
    >
      <header className="editor-header">
        <div className="editor-breadcrumb">
          <span>{project.name}</span>
          <ChevronRight size={12} />
          <span>{formatChineseDate(note.noteDate, true)}</span>
        </div>
        <div className="editor-header-actions">
          {isDeleted ? (
            <>
              <button className="button secondary" type="button" onClick={onRestore}>
                <Undo2 size={14} />
                恢复
              </button>
              <button className="button danger" type="button" onClick={onPermanentDelete}>
                <Trash2 size={14} />
                永久删除
              </button>
            </>
          ) : (
            <>
              <button className="button ghost" type="button" onClick={onExportRequest}>
                <Download size={14} />
                导出
              </button>
              <button className="button ghost" type="button" onClick={onMoveRequest}>
                <MoveRight size={14} />
                移动
              </button>
              <button className="icon-button" type="button" aria-label="删除笔记" title="删除笔记" onClick={onDelete}>
                <Trash2 size={15} />
              </button>
              <button className="icon-button" type="button" aria-label="更多操作" title="更多操作">
                <MoreHorizontal size={16} />
              </button>
            </>
          )}
        </div>
      </header>

      {isDeleted && (
        <div className="deleted-banner">
          <Trash2 size={14} />
          这篇笔记在回收站中，删除于 {new Date(note.deletedAt as string).toLocaleString('zh-CN')}
        </div>
      )}

      <div
        className="editor-scroll"
        onBlurCapture={() => {
          if (dirtyRef.current) void persistNowRef.current()
        }}
      >
        <div className="editor-page">
          <div className="note-meta-row">
            <span className="type-pill">{meta.label}</span>
            <span className="meta-date">
              <Calendar size={12} />
              {formatChineseDate(note.noteDate, true)}
            </span>
            {statusOptions.length > 0 && !isDeleted && (
              <select
                className={`status-select ${status ?? ''}`}
                value={status ?? ''}
                aria-label="笔记状态"
                onChange={(event) => updateStatus(event.target.value as NoteStatus)}
              >
                {statusOptions.map((option) => (
                  <option key={option.value} value={option.value ?? ''}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
            <span className={`save-indicator ${saveState}`}>
              {saveState === 'saved' && (isDeleted ? '只读' : '已保存')}
              {saveState === 'saving' && '保存中'}
              {saveState === 'dirty' && '等待保存'}
              {saveState === 'error' && '保存失败'}
            </span>
          </div>

          <input
            className="editor-title"
            value={title}
            readOnly={isDeleted}
            aria-label="笔记标题"
            placeholder={meta.defaultTitle}
            onChange={(event) => updateTitle(event.target.value)}
            onBlur={() => void persistNow()}
          />

          <div className="editor-tags">
            {tags.map((tag) => (
              <button
                key={tag}
                className="tag-chip"
                type="button"
                disabled={isDeleted}
                title={isDeleted ? tag : `移除标签 ${tag}`}
                onClick={() => removeTag(tag)}
              >
                #{tag}
                {!isDeleted && <span aria-hidden="true">×</span>}
              </button>
            ))}
            {!isDeleted && (
              <input
                className="tag-input"
                value={tagInput}
                placeholder={tags.length ? '添加标签' : '+ 添加标签'}
                aria-label="添加标签"
                onChange={(event) => setTagInput(event.target.value)}
                onBlur={addTag}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',') {
                    event.preventDefault()
                    addTag()
                  }
                }}
              />
            )}
          </div>

          {!isDeleted && editor && (
            <div className="editor-toolbar" role="toolbar" aria-label="富文本工具栏">
              <select
                className="toolbar-select font-select"
                aria-label="字体"
                value={(editor.getAttributes('textStyle').fontFamily as string | undefined) ?? 'Microsoft YaHei UI'}
                onChange={(event) => editor.chain().focus().setFontFamily(event.target.value).run()}
              >
                <option value="Microsoft YaHei UI">微软雅黑</option>
                <option value="DengXian">等线</option>
                <option value="SimSun">宋体</option>
                <option value="Segoe UI">Segoe UI</option>
              </select>
              <select
                className="toolbar-select size-select"
                aria-label="字号"
                value={(editor.getAttributes('textStyle').fontSize as string | undefined) ?? '16px'}
                onChange={(event) =>
                  editor
                    .chain()
                    .focus()
                    .setMark('textStyle', { fontSize: event.target.value })
                    .run()
                }
              >
                {['12px', '14px', '16px', '18px', '20px', '24px', '28px'].map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
              <span className="toolbar-divider" />
              <ToolbarButton label="粗体" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}>
                <Bold size={15} />
              </ToolbarButton>
              <ToolbarButton label="斜体" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}>
                <Italic size={15} />
              </ToolbarButton>
              <ToolbarButton
                label="下划线"
                active={editor.isActive('underline')}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              >
                <UnderlineIcon size={15} />
              </ToolbarButton>
              <ToolbarButton
                label="删除线"
                active={editor.isActive('strike')}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Strikethrough size={15} />
              </ToolbarButton>
              <label className="tool-button color-tool" title="文字颜色">
                <span className="color-letter">A</span>
                <input
                  type="color"
                  aria-label="文字颜色"
                  value="#116eb8"
                  onChange={(event) => editor.chain().focus().setColor(event.target.value).run()}
                />
              </label>
              <ToolbarButton
                label="高亮"
                active={editor.isActive('highlight')}
                onClick={() => editor.chain().focus().toggleHighlight({ color: '#ffe58f' }).run()}
              >
                <Highlighter size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <select
                className="toolbar-select heading-select"
                aria-label="段落样式"
                value={editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : 'p'}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === 'p') editor.chain().focus().setParagraph().run()
                  else editor.chain().focus().toggleHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run()
                }}
              >
                <option value="p">正文</option>
                <option value="h1">标题 1</option>
                <option value="h2">标题 2</option>
                <option value="h3">标题 3</option>
              </select>
              <ToolbarButton label="项目列表" active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>
                <List size={15} />
              </ToolbarButton>
              <ToolbarButton label="编号列表" active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
                <ListOrdered size={15} />
              </ToolbarButton>
              <ToolbarButton label="待办列表" active={editor.isActive('taskList')} onClick={() => editor.chain().focus().toggleTaskList().run()}>
                <CheckSquare size={15} />
              </ToolbarButton>
              <ToolbarButton label="引用" active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
                <Quote size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <ToolbarButton label="左对齐" active={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()}>
                <AlignLeft size={15} />
              </ToolbarButton>
              <ToolbarButton label="居中" active={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()}>
                <AlignCenter size={15} />
              </ToolbarButton>
              <ToolbarButton label="右对齐" active={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()}>
                <AlignRight size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <ToolbarButton
                label="插入表格"
                onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              >
                <Table2 size={15} />
              </ToolbarButton>
              <ToolbarButton label="插入图片" onClick={() => fileInputRef.current?.click()}>
                <ImageIcon size={15} />
              </ToolbarButton>
              <ToolbarButton label="插入链接" active={editor.isActive('link')} onClick={insertLink}>
                <Link2 size={15} />
              </ToolbarButton>
              <ToolbarButton label="代码块" active={editor.isActive('codeBlock')} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
                <Code2 size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <ToolbarButton label="撤销" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
                <Undo2 size={15} />
              </ToolbarButton>
              <ToolbarButton label="重做" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
                <Redo2 size={15} />
              </ToolbarButton>
              <input
                ref={fileInputRef}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={(event) => {
                  if (event.target.files) handleImageFiles(event.target.files)
                  event.target.value = ''
                }}
              />
            </div>
          )}

          <div
            className="editor-content-shell"
            onPaste={(event) => {
              if (handleImageFiles(event.clipboardData.files)) event.preventDefault()
            }}
            onDrop={(event) => {
              if (handleImageFiles(event.dataTransfer.files)) event.preventDefault()
            }}
          >
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>

      <footer className="editor-statusbar">
        <span>{isDeleted ? '回收站中的笔记不会被自动保留超过设置期限' : '仅存储在本地'}</span>
        <span>
          {editor?.getText().replace(/\s+/g, '').length ?? 0} 字
          <span className="status-separator">·</span>
          {project.name}
        </span>
      </footer>
    </main>
  )
}

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
  children
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      className={`tool-button ${active ? 'active' : ''}`}
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function NotebookPlaceholder() {
  return (
    <span className="placeholder-book">
      <span />
      <span />
      <span />
    </span>
  )
}
