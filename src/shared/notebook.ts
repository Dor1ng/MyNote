import type { JSONContent } from '@tiptap/core'
import type { NoteRecord, NoteType } from './types'

export interface Reference { noteId: string; blockId?: string | null }
export interface ReferenceEntry {
  id: string
  title: string
  blocks: { id: string; text: string; level?: number }[]
  links: Reference[]
}

export function visitContent(doc: JSONContent, visit: (node: JSONContent) => void) {
  if (!doc || typeof doc !== 'object') return
  visit(doc)
  if (Array.isArray(doc.content)) doc.content.forEach(node => visitContent(node, visit))
}

// Old notes need the same anchor on every read, even before their first save.
// The editor assigns a UUID to new blocks and keeps anchors out of pasted HTML.
export function indexDocument(id: string, title: string, doc: JSONContent): ReferenceEntry {
  const entry: ReferenceEntry = { id, title: title || '无标题', blocks: [], links: [] }
  visitContent(doc, node => {
    if (node.type === 'noteReference' && node.attrs?.noteId) {
      entry.links.push({ noteId: node.attrs.noteId, blockId: node.attrs.blockId })
    }
    if (node.type !== 'heading' && node.type !== 'paragraph') return
    const attrs = node.attrs ??= {}
    const blockId = attrs.blockId ||= 'legacy-' + entry.blocks.length
    const text = Array.isArray(node.content) ? node.content.map(n => n?.text || '').join('').trim() : ''
    entry.blocks.push({ id: blockId, text: text.slice(0, 120), level: attrs.level })
  })
  return entry
}

export function resolveReference(index: ReferenceEntry[], target: Reference) {
  const entry = index.find(n => n.id === target.noteId)
  if (!entry) return null
  if (!target.blockId) return entry.title
  const block = entry.blocks.find(b => b.id === target.blockId)
  return block ? entry.title + ' · ' + (block.text || '空段落') : null
}

export function backlinks(index: ReferenceEntry[], id: string) {
  return index.filter(n => n.links.some(link => link.noteId === id))
}

export interface TemplateInfo {
  id: string
  name: string
  global: boolean
  type: NoteType
}

export interface TemplateInput extends Pick<NoteRecord, 'contentJson' | 'contentHtml' | 'plainText' | 'tags' | 'type'> {
  id?: string
  sourceId?: string
  name: string
  global: boolean
}
export interface NotebookApi {
  referenceIndex(project: string): Promise<ReferenceEntry[]>
  listTemplates(project: string): Promise<TemplateInfo[]>
  getTemplate(project: string, id: string): Promise<TemplateInput>
  saveTemplate(project: string, input: TemplateInput): Promise<TemplateInfo>
  removeTemplate(project: string, id: string): Promise<void>
  applyTemplate(project: string, id: string, date: string): Promise<NoteRecord>
}
