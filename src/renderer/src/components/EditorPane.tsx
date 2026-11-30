import { Extension } from '@tiptap/core'
import { useEditor, EditorContent, useEditorState } from '@tiptap/react'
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
  List,
  ListOrdered,
  MoreHorizontal,
  MoveRight,
  Redo2,
  Save,
  Strikethrough,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Undo2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type { NoteRecord, NoteStatus, NoteType, ProjectRecord, SaveNoteInput } from '../../../shared/types'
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

const LineHeight = Extension.create({
  name: 'lineHeight',
  addOptions() {
    return {
      types: ['paragraph', 'heading']
    }
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => element.style.lineHeight || null,
            renderHTML: (attributes) => {
              if (!attributes.lineHeight) return {}
              return { style: `line-height: ${attributes.lineHeight}` }
            }
          }
        }
      }
    ]
  }
})

const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width') || element.style.width || null,
        renderHTML: (attributes) => {
          if (!attributes.width) return {}
          return {
            width: attributes.width,
            style: `width: ${attributes.width}`
          }
        }
      },
      offsetX: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute('data-offset-x') ?? 0),
        renderHTML: (attributes) => {
          if (!attributes.offsetX) return {}
          return { 'data-offset-x': String(attributes.offsetX) }
        }
      }
    }
  },
  addNodeView() {
    return ({ node: initialNode, editor, getPos }) => {
      const dom = document.createElement('div')
      dom.className = 'resizable-image'
      dom.contentEditable = 'false'
      const image = document.createElement('img')
      const moveHandle = document.createElement('button')
      moveHandle.type = 'button'
      moveHandle.className = 'image-move-handle'
      moveHandle.textContent = '移动'
      moveHandle.setAttribute('aria-label', '拖动图片位置')
      moveHandle.title = '拖动调整图片位置'
      const handle = document.createElement('button')
      handle.type = 'button'
      handle.className = 'image-resize-handle'
      handle.setAttribute('aria-label', '调整图片大小')
      handle.title = '拖动调整图片大小'
      dom.append(image, moveHandle, handle)

      let currentNode = initialNode
      let currentWidth = 0

      const applyNode = (node: typeof initialNode) => {
        currentNode = node
        image.src = String(node.attrs.src ?? '')
        image.alt = String(node.attrs.alt ?? '')
        image.title = String(node.attrs.title ?? '')
        image.style.width = String(node.attrs.width ?? 'auto')
        dom.style.transform = `translateX(${Number(node.attrs.offsetX ?? 0)}px)`
      }
      applyNode(initialNode)

      moveHandle.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startOffset = Number(currentNode.attrs.offsetX ?? 0)
        let currentOffset = startOffset
        const onMove = (moveEvent: PointerEvent) => {
          const available = Math.max(
            0,
            (editor.view.dom.clientWidth - image.getBoundingClientRect().width) / 2 - 4
          )
          currentOffset = Math.round(
            Math.min(available, Math.max(-available, startOffset + moveEvent.clientX - startX))
          )
          dom.style.transform = `translateX(${currentOffset}px)`
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          const position = getPos()
          if (typeof position !== 'number') return
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(position, undefined, {
              ...currentNode.attrs,
              offsetX: currentOffset
            })
          )
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      })

      handle.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startWidth = image.getBoundingClientRect().width
        const maxWidth = Math.max(160, editor.view.dom.clientWidth - 8)
        const onMove = (moveEvent: PointerEvent) => {
          currentWidth = Math.round(Math.min(maxWidth, Math.max(120, startWidth + moveEvent.clientX - startX)))
          image.style.width = `${currentWidth}px`
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          const position = getPos()
          if (typeof position !== 'number' || currentWidth <= 0) return
          const available = Math.max(0, (editor.view.dom.clientWidth - currentWidth) / 2 - 4)
          const clampedOffset = Math.min(
            available,
            Math.max(-available, Number(currentNode.attrs.offsetX ?? 0))
          )
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(position, undefined, {
              ...currentNode.attrs,
              width: `${currentWidth}px`,
              offsetX: clampedOffset
            })
          )
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      })

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'image') return false
          applyNode(updatedNode)
          return true
        },
        selectNode() {
          dom.classList.add('selected')
        },
        deselectNode() {
          dom.classList.remove('selected')
        }
      }
    }
  }
})

const EMPTY_EDITOR_STATE = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  codeBlock: false,
  heading: 'p' as 'p' | 'h1' | 'h2' | 'h3',
  fontFamily: 'DengXian',
  fontSize: '16px',
  textColor: '#202020',
  lineHeight: '1.5',
  textAlign: 'left',
  highlight: false,
  highlightColor: '#ffe58f',
  imageSelected: false
}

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
  pageMargin: number
  onPageMarginChange: (value: number) => void
  saveMode: 'auto' | 'manual'
  autoSaveSeconds: number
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
  pageMargin,
  onPageMarginChange,
  saveMode,
  autoSaveSeconds,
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
  const [highlightColor, setHighlightColor] = useState('#ffe58f')
  const [tableMenuOpen, setTableMenuOpen] = useState(false)
  const [tableRows, setTableRows] = useState(3)
  const [tableCols, setTableCols] = useState(3)
  const latestRef = useRef<DraftData | null>(null)
  const dirtyRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const hydratingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const onSaveRef = useRef(onSave)
  const onSavedRef = useRef(onSaved)
  const onShowToastRef = useRef(onShowToast)
  const noteTypeRef = useRef<NoteType | null>(null)
  const saveModeRef = useRef(saveMode)
  const autoSaveSecondsRef = useRef(autoSaveSeconds)
  const queueSaveRef = useRef<() => void>(() => {})
  const persistNowRef = useRef<() => Promise<void>>(async () => {})

  onSaveRef.current = onSave
  onSavedRef.current = onSaved
  onShowToastRef.current = onShowToast
  noteTypeRef.current = note?.type ?? null
  saveModeRef.current = saveMode
  autoSaveSecondsRef.current = autoSaveSeconds

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false,
        underline: {}
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TextStyle,
      FontSize,
      LineHeight,
      FontFamily,
      Color,
      Highlight.configure({ multicolor: true }),
      ResizableImage.configure({ allowBase64: false, inline: false }),
      Placeholder.configure({
        placeholder: () =>
          noteTypeRef.current === 'quick'
            ? '写一条 50 字以内的小记……'
            : '开始记录今天的学习与思考……'
      }),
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
      },
      handleTextInput: (view, from, to, text) => {
        if (noteTypeRef.current !== 'quick') return false
        const current = view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n')
        const nextLength = Array.from(current).length - (to - from) + Array.from(text).length
        if (nextLength <= 50) return false
        onShowToastRef.current('小记最多只能输入 50 字', 'error')
        return true
      },
      handlePaste: (view, event) => {
        if (noteTypeRef.current !== 'quick') return false
        const pasted = event.clipboardData?.getData('text/plain') ?? ''
        const selection = view.state.selection
        const current = view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n')
        const nextLength =
          Array.from(current).length -
          (selection.to - selection.from) +
          Array.from(pasted).length
        if (nextLength <= 50) return false
        onShowToastRef.current('小记最多只能输入 50 字', 'error')
        return true
      }
    },
    onUpdate: ({ editor: current }) => {
      if (hydratingRef.current || !latestRef.current) return
      let plainText = current.getText({ blockSeparator: '\n' })
      if (noteTypeRef.current === 'quick' && Array.from(plainText).length > 50) {
        plainText = Array.from(plainText).slice(0, 50).join('')
        hydratingRef.current = true
        current.commands.setContent(
          {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: plainText ? [{ type: 'text', text: plainText }] : []
              }
            ]
          },
          { emitUpdate: false }
        )
        current.commands.focus('end')
        hydratingRef.current = false
        onShowToastRef.current('小记最多只能输入 50 字', 'error')
      }
      latestRef.current.contentJson = current.getJSON()
      latestRef.current.contentHtml = current.getHTML()
      latestRef.current.plainText = plainText
      if (noteTypeRef.current === 'quick') {
        latestRef.current.title = Array.from(plainText.trim()).slice(0, 50).join('')
      }
      queueSaveRef.current()
    }
  })

  const editorState = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) return EMPTY_EDITOR_STATE
      const textStyle = current.getAttributes('textStyle')
      const paragraph = current.getAttributes('paragraph')
      const heading = current.getAttributes('heading')
      return {
        bold: current.isActive('bold'),
        italic: current.isActive('italic'),
        underline: current.isActive('underline'),
        strike: current.isActive('strike'),
        bulletList: current.isActive('bulletList'),
        orderedList: current.isActive('orderedList'),
        taskList: current.isActive('taskList'),
        codeBlock: current.isActive('codeBlock'),
        heading: current.isActive('heading', { level: 1 })
          ? ('h1' as const)
          : current.isActive('heading', { level: 2 })
            ? ('h2' as const)
            : current.isActive('heading', { level: 3 })
              ? ('h3' as const)
              : ('p' as const),
        fontFamily: String(textStyle.fontFamily ?? 'DengXian'),
        fontSize: String(textStyle.fontSize ?? '16px'),
        textColor: String(textStyle.color ?? '#202020'),
        lineHeight: String(heading.lineHeight ?? paragraph.lineHeight ?? '1.5'),
        textAlign: current.isActive({ textAlign: 'center' })
          ? 'center'
          : current.isActive({ textAlign: 'right' })
            ? 'right'
            : 'left',
        highlight: current.isActive('highlight'),
        highlightColor: String(current.getAttributes('highlight').color ?? '#ffe58f'),
        imageSelected: current.isActive('image')
      }
    }
  })
  const active = editorState ?? EMPTY_EDITOR_STATE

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
    setTableMenuOpen(false)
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

  useEffect(() => {
    const handleSaveShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void persistNowRef.current()
      }
    }
    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [])

  const queueSave = useCallback(() => {
    if (!note || note.deletedAt || !latestRef.current) return
    dirtyRef.current = true
    setSaveState('dirty')
    if (timerRef.current) window.clearTimeout(timerRef.current)
    if (saveModeRef.current === 'manual') return
    timerRef.current = window.setTimeout(() => {
      void persistNowRef.current()
    }, autoSaveSecondsRef.current * 1000)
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

  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
    if (saveMode === 'auto' && dirtyRef.current) {
      timerRef.current = window.setTimeout(() => {
        void persistNowRef.current()
      }, autoSaveSeconds * 1000)
    }
  }, [saveMode, autoSaveSeconds])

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

  const applyLineHeight = (lineHeight: string) => {
    if (!editor) return
    const { from, to } = editor.state.selection
    if (from === to) {
      const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
      editor.chain().focus().updateAttributes(nodeType, { lineHeight }).run()
      return
    }
    const transaction = editor.state.tr
    editor.state.doc.nodesBetween(from, to, (node, position) => {
      if (node.type.name === 'paragraph' || node.type.name === 'heading') {
        transaction.setNodeMarkup(position, undefined, { ...node.attrs, lineHeight })
      }
    })
    editor.view.dispatch(transaction)
    editor.commands.focus()
  }

  const removeTag = (tag: string) => {
    const next = tags.filter((item) => item !== tag)
    setTags(next)
    if (latestRef.current) latestRef.current.tags = next
    queueSave()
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
  const saveStrategyLabel = saveMode === 'manual' ? '手动保存' : `${autoSaveSeconds} 秒自动保存`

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
              <button className="button ghost" type="button" onClick={() => void persistNow()}>
                <Save size={14} />
                {saveMode === 'manual' ? '保存' : '立即保存'}
              </button>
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
          if (dirtyRef.current && saveModeRef.current === 'auto') void persistNowRef.current()
        }}
      >
        <div
          className="editor-page"
          style={{ '--page-margin': `${pageMargin}px` } as React.CSSProperties}
        >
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
              {saveState === 'dirty' && (saveMode === 'manual' ? '未保存' : '等待自动保存')}
              {saveState === 'error' && '保存失败'}
            </span>
          </div>

          {note.type === 'quick' ? (
            <div className="quick-note-editor-label">
              <span>小记</span>
              <small>最多 50 字，无标题</small>
            </div>
          ) : (
            <input
              className="editor-title"
              value={title}
              readOnly={isDeleted}
              aria-label="笔记标题"
              placeholder={meta.defaultTitle}
              onChange={(event) => updateTitle(event.target.value)}
            />
          )}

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
                value={active.fontFamily}
                onChange={(event) => editor.chain().focus().setFontFamily(event.target.value).run()}
              >
                <option value="DengXian">等线</option>
                <option value="Microsoft YaHei UI">微软雅黑</option>
                <option value="SimSun">宋体</option>
                <option value="Segoe UI">Segoe UI</option>
              </select>
              <select
                className="toolbar-select size-select"
                aria-label="字号"
                value={active.fontSize}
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
              <label className="toolbar-labeled-control">
                <span>行距</span>
                <select
                  className="toolbar-select line-height-select"
                  aria-label="行间距"
                  value={active.lineHeight}
                  onChange={(event) => {
                    applyLineHeight(event.target.value)
                  }}
                >
                  <option value="1.0">1.0 倍</option>
                  <option value="1.25">1.25 倍</option>
                  <option value="1.5">1.5 倍</option>
                  <option value="1.75">1.75 倍</option>
                  <option value="2.0">2.0 倍</option>
                  <option value="2.4">2.4 倍</option>
                </select>
              </label>
              <span className="toolbar-divider" />
              <ToolbarButton label="粗体" active={active.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
                <Bold size={15} />
              </ToolbarButton>
              <ToolbarButton label="斜体" active={active.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
                <Italic size={15} />
              </ToolbarButton>
              <ToolbarButton
                label="下划线"
                active={active.underline}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              >
                <UnderlineIcon size={15} />
              </ToolbarButton>
              <ToolbarButton
                label="删除线"
                active={active.strike}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Strikethrough size={15} />
              </ToolbarButton>
              <label className="tool-button color-tool" title="文字颜色">
                <span className="color-letter">A</span>
                <input
                  type="color"
                  aria-label="文字颜色"
                  value={active.textColor}
                  onChange={(event) => editor.chain().focus().setColor(event.target.value).run()}
                />
              </label>
              <span className="highlight-control">
                <ToolbarButton
                  label="高亮"
                  active={active.highlight}
                  onClick={() => editor.chain().focus().toggleHighlight({ color: highlightColor }).run()}
                >
                  <Highlighter size={15} />
                </ToolbarButton>
                <label
                  className="highlight-color-input"
                  title="选择荧光笔颜色"
                  style={{ color: highlightColor }}
                >
                  <input
                    type="color"
                    aria-label="荧光笔颜色"
                    value={highlightColor}
                    onChange={(event) => {
                      setHighlightColor(event.target.value)
                      editor.chain().focus().setHighlight({ color: event.target.value }).run()
                    }}
                  />
                </label>
              </span>
              <span className="toolbar-divider" />
              <select
                className="toolbar-select heading-select"
                aria-label="段落样式"
                value={active.heading}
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
              <ToolbarButton label="项目列表" active={active.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}>
                <List size={15} />
              </ToolbarButton>
              <ToolbarButton label="编号列表" active={active.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
                <ListOrdered size={15} />
              </ToolbarButton>
              <ToolbarButton label="待办列表" active={active.taskList} onClick={() => editor.chain().focus().toggleTaskList().run()}>
                <CheckSquare size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <ToolbarButton label="左对齐" active={active.textAlign === 'left'} onClick={() => editor.chain().focus().setTextAlign('left').run()}>
                <AlignLeft size={15} />
              </ToolbarButton>
              <ToolbarButton label="居中" active={active.textAlign === 'center'} onClick={() => editor.chain().focus().setTextAlign('center').run()}>
                <AlignCenter size={15} />
              </ToolbarButton>
              <ToolbarButton label="右对齐" active={active.textAlign === 'right'} onClick={() => editor.chain().focus().setTextAlign('right').run()}>
                <AlignRight size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <div className="table-tools-wrap">
                <ToolbarButton
                  label="表格工具"
                  active={editor.isActive('table') || tableMenuOpen}
                  onClick={() => setTableMenuOpen((open) => !open)}
                >
                  <Table2 size={15} />
                </ToolbarButton>
                {tableMenuOpen && (
                  <>
                    <button
                      className="menu-dismiss"
                      type="button"
                      aria-label="关闭表格工具"
                      onClick={() => setTableMenuOpen(false)}
                    />
                    <div className="table-tools-menu">
                      <div className="menu-label">插入新表格</div>
                      <div className="table-size-fields">
                        <label>
                          <span>行</span>
                          <input
                            type="number"
                            min={1}
                            max={12}
                            value={tableRows}
                            onChange={(event) => setTableRows(Math.min(12, Math.max(1, Number(event.target.value))))}
                          />
                        </label>
                        <span>×</span>
                        <label>
                          <span>列</span>
                          <input
                            type="number"
                            min={1}
                            max={12}
                            value={tableCols}
                            onChange={(event) => setTableCols(Math.min(12, Math.max(1, Number(event.target.value))))}
                          />
                        </label>
                        <button
                          className="button primary compact"
                          type="button"
                          onClick={() => {
                            editor.chain().focus().insertTable({
                              rows: tableRows,
                              cols: tableCols,
                              withHeaderRow: true
                            }).run()
                            setTableMenuOpen(false)
                          }}
                        >
                          插入
                        </button>
                      </div>
                      {editor.isActive('table') && (
                        <>
                          <hr />
                          <div className="table-command-grid">
                            <button type="button" onClick={() => editor.chain().focus().addRowBefore().run()}>上方加行</button>
                            <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>下方加行</button>
                            <button type="button" onClick={() => editor.chain().focus().deleteRow().run()}>删除当前行</button>
                            <button type="button" onClick={() => editor.chain().focus().addColumnBefore().run()}>左侧加列</button>
                            <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>右侧加列</button>
                            <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()}>删除当前列</button>
                            <button type="button" onClick={() => editor.chain().focus().mergeCells().run()}>合并单元格</button>
                            <button type="button" onClick={() => editor.chain().focus().splitCell().run()}>拆分单元格</button>
                          </div>
                          <button
                            className="table-delete-button"
                            type="button"
                            onClick={() => {
                              editor.chain().focus().deleteTable().run()
                              setTableMenuOpen(false)
                            }}
                          >
                            <Trash2 size={13} />
                            删除整个表格
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
              <ToolbarButton label="插入图片" onClick={() => fileInputRef.current?.click()}>
                <ImageIcon size={15} />
              </ToolbarButton>
              <ToolbarButton label="代码块" active={active.codeBlock} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
                <Code2 size={15} />
              </ToolbarButton>
              <span className="toolbar-divider" />
              <label className="toolbar-page-margin" title="调整编辑页左右边距">
                <span>页边距</span>
                <input
                  type="number"
                  min={24}
                  max={160}
                  step={4}
                  value={pageMargin}
                  aria-label="编辑页左右边距"
                  onChange={(event) => {
                    const value = Number(event.target.value)
                    if (Number.isFinite(value) && value >= 24 && value <= 160) onPageMarginChange(value)
                  }}
                />
                <span>px</span>
              </label>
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
        <span>
          {isDeleted
            ? '回收站中的笔记不会被自动保留超过设置期限'
            : note.type === 'quick'
              ? `小记最多 50 字 · ${saveStrategyLabel}`
              : `仅存储在本地 · ${saveStrategyLabel}`}
        </span>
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
