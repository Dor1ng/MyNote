import { useEditor, EditorContent } from '@tiptap/react'
import { useEffect, useState } from 'react'
import { BookCopy, Plus } from 'lucide-react'
import { NOTE_TYPE_META } from '../../../shared/constants'
import type { NoteRecord, NoteType } from '../../../shared/types'
import type { TemplateInfo, TemplateInput } from '../../../shared/notebook'
import { Modal, ConfirmDialog } from '../components/Modal'
import { richExtensions } from '../components/EditorPane'
import { extractErrorMessage, plainTextDocument } from '../utils'

const api = window.notesApi
const blank: TemplateInput = { ...plainTextDocument(''), name: '', tags: [], type:'summary', global:false }

export function TemplateLibrary({project, date, initial, onClose, onApply}: {
  project: string; date: string; initial: 'list' | TemplateInput; onClose: () => void; onApply: (note: NoteRecord) => Promise<void>
}) {
  const [items,setItems] = useState<TemplateInfo[]>([])
  const [edit,setEdit] = useState<TemplateInput | null>(initial === 'list' ? null : initial)
  const [remove,setRemove] = useState<TemplateInfo>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await action() }
    catch (e) { setError(extractErrorMessage(e)) }
    finally { setBusy(false) }
  }
  async function reload() {
    setItems(await api.listTemplates(project))
  }
  useEffect(() => { void run(reload) }, [project])
  if (edit) return <TemplateEditor value={edit} error={error} busy={busy}
    onCancel={() => {setError(''); if (initial !== 'list') onClose(); else setEdit(null)}}
    onSave={value => void run(async () => {
      await api.saveTemplate(project, value)
      setEdit(null)
      await reload()
    })}/>
  return <>
    <Modal title="我的模板" subtitle={'选择模板，在 ' + date + ' 创建一篇独立笔记。'} width={640} onClose={onClose}
      footer={<button className="button primary" disabled={busy} onClick={() => setEdit(blank)}><Plus size={14}/>新建模板</button>}>
      {error && <p className="form-error">{error}</p>}
      {!items.length && !busy && <div className="template-empty">
        <BookCopy size={24}/><p>还没有模板</p><small>新建一个模板，或在笔记右上角选择“另存为模板”。</small>
      </div>}
      {items.map(item => <div className="template-row" key={item.id}>
        <div><strong>{item.name}</strong><small>{item.global ? '全局' : '当前项目'} · {NOTE_TYPE_META[item.type].label}</small></div>
        <button className="button ghost" disabled={busy} onClick={() => setRemove(item)}>删除</button>
        <button className="button ghost" disabled={busy} onClick={() => void run(async () => setEdit(await api.getTemplate(project,item.id)))}>编辑</button>
        <button className="button secondary" disabled={busy}
          onClick={() => void run(async () => onApply(await api.applyTemplate(project,item.id,date)))}>使用模板</button>
      </div>)}
    </Modal>
    {remove && <ConfirmDialog title="删除模板" message={'删除“' + remove.name + '”及其附件副本？已创建的笔记会保留。'}
      confirmLabel="删除模板" destructive onCancel={() => setRemove(undefined)}
      onConfirm={() => void run(async () => {
        setRemove(undefined)
        await api.removeTemplate(project,remove.id)
        await reload()
      })}/>}
  </>
}

function TemplateEditor({value, error, busy, onCancel, onSave}: {
  value: TemplateInput; error: string; busy: boolean; onCancel: () => void; onSave: (input: TemplateInput) => void
}) {
  const [name,setName] = useState(value.name)
  const [global,setGlobal] = useState(value.global)
  const [type,setType] = useState<NoteType>(value.type)
  const editor = useEditor({
    extensions: richExtensions(null), content: value.contentJson, immediatelyRender:false,
    editorProps: {attributes:{class:'tiptap-document', 'aria-label':'模板正文'}}
  })
  return <Modal title={value.sourceId ? '另存为模板' : value.id ? '编辑模板' : '新建模板'}
    subtitle="复用正文格式、标签及附件。全局模板可在所有项目中使用。" width={720} onClose={onCancel}
    footer={<>
      <button className="button secondary" onClick={onCancel}>取消</button>
      <button className="button primary" disabled={!editor || !name.trim() || busy} onClick={() => {
        if (!editor) return
        onSave({...value, name, type, global, contentJson: editor.getJSON(), contentHtml: editor.getHTML(),
          plainText: editor.getText({blockSeparator:'\n'})})
      }}>保存模板</button>
    </>}>
    <div className="template-fields">
      <input autoFocus aria-label="模板名称" maxLength={100} placeholder="模板名称" value={name} onChange={e => setName(e.target.value)}/>
      <select aria-label="笔记类型" value={type} onChange={e => setType(e.target.value as NoteType)}>
        {Object.entries(NOTE_TYPE_META).map(([key,meta]) => <option key={key} value={key}>{meta.label}</option>)}
      </select>
      <select aria-label="模板范围" value={String(global)} onChange={e => setGlobal(e.target.value === 'true')}>
        <option value="false">当前项目</option><option value="true">全局</option>
      </select>
    </div>
    {editor && <div className="template-edit">
      <div className="editor-toolbar" onMouseDown={e => e.preventDefault()}>
        <button onClick={() => editor.chain().focus().setParagraph().run()}>正文</button>
        <button onClick={() => editor.chain().focus().toggleHeading({level:2}).run()}>标题</button>
        <button onClick={() => editor.chain().focus().toggleBold().run()}><b>粗体</b></button>
        <button onClick={() => editor.chain().focus().toggleItalic().run()}><i>斜体</i></button>
        <button onClick={() => editor.chain().focus().toggleHighlight().run()}>高亮</button>
        <button onClick={() => editor.chain().focus().toggleBulletList().run()}>列表</button>
        <button onClick={() => editor.chain().focus().toggleTaskList().run()}>待办</button>
        <button onClick={() => editor.chain().focus().insertTable({rows:3,cols:3}).run()}>表格</button>
        <button onClick={() => editor.chain().focus().toggleCodeBlock().run()}>代码块</button>
        <label>图片<input hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
          const file = e.target.files?.[0]
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => {if (!editor.isDestroyed) editor.chain().focus().setImage({src:String(reader.result)}).run()}
          reader.readAsDataURL(file)
          e.target.value = ''
        }}/></label>
      </div>
      <EditorContent editor={editor}/>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </Modal>
}
