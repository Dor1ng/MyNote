import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { NOTE_TYPE_META } from '../shared/constants'
import { resolveReference, visitContent, type ReferenceEntry } from '../shared/notebook'
import type { AttachmentRecord, NoteRecord } from '../shared/types'
import type { NotesDatabase } from './database'
import { escapeHtml } from './utils'

// Resolve at export time so a rename, move or deletion never leaves a stale
// title in a note or a reusable template. Only load indexes for linked notes.
export function resolveExportNotes(db: NotesDatabase, notes: NoteRecord[]) {
  const indexes = new Map<string, ReferenceEntry[]>()
  return notes.map(note => {
    if (!note.contentHtml.includes('data-reference=')) return note
    const index = indexes.get(note.projectId) ?? db.referenceIndex(note.projectId)
    indexes.set(note.projectId, index)
    const label = (noteId: string, blockId?: string) =>
      '〔' + (resolveReference(index, { noteId, blockId }) ?? '引用已失效') + '〕'
    const contentHtml = note.contentHtml.replace(
      /<span data-reference="([^"]*)"(?: data-block="([^"]*)")?>[^<]*<\/span>/g,
      (_, id, block) => escapeHtml(label(id, block))
    )
    // Tiptap serializes each reference as ↗. Account for arrows typed as
    // ordinary text as well, leaving the original block separators intact.
    const arrows: string[] = []
    visitContent(note.contentJson, node => {
      if (node.type === 'noteReference') arrows.push(label(node.attrs?.noteId, node.attrs?.blockId))
      if (node.type === 'text') for (const arrow of node.text?.match(/↗/g) ?? []) arrows.push(arrow)
    })
    let i = 0
    const plainText = note.plainText.replace(/↗/g, () => arrows[i++] ?? '↗')
    return { ...note, contentHtml, plainText }
  })
}

export function renderExportDocument(
  notes: NoteRecord[],
  formatType: 'md' | 'txt',
  projectName: string,
  assetsDir: string,
  dataRoot: string
): string {
  const turndown = createTurndown()
  const content = notes
    .map((note) => {
      const body =
        formatType === 'md'
          ? htmlToMarkdown(note.contentHtml, note.attachments, assetsDir, dataRoot, turndown)
          : note.plainText.trim()
      const status = note.status
        ? NOTE_TYPE_META[note.type].statuses?.find((item) => item.value === note.status)?.label
        : null
      const meta = [
        `类型：${NOTE_TYPE_META[note.type].label}`,
        `日期：${note.noteDate}`,
        note.tags.length ? `标签：${note.tags.join('、')}` : null,
        status ? `状态：${status}` : null
      ]
        .filter(Boolean)
        .join(formatType === 'md' ? '  \n' : ' | ')
      return `${formatType === 'md' ? '#' : '===='} ${note.title}\n\n${meta}\n\n${body.trim()}\n`
    })
    .join('\n---\n\n')
  const title = `${projectName} · ${notes[0]?.noteDate ?? ''}`
  return formatType === 'md' ? `# ${title}\n\n${content}` : `${title}\n\n${content}`
}

function createTurndown(): TurndownService {
  const turndown = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced'
  })
  turndown.use(gfm)
  return turndown
}

function htmlToMarkdown(
  html: string,
  attachments: AttachmentRecord[],
  assetsDir: string,
  dataRoot: string,
  turndown: TurndownService
): string {
  const attachmentMap = new Map(attachments.map((attachment) => [attachment.relativePath, attachment]))
  const rewritten = html.replace(/my-notes-asset:\/\/attachments\/([^"'\s>]+)/g, (_match, encodedPath: string) => {
    const fileName = decodeURIComponent(encodedPath)
    const attachment = attachmentMap.get(`attachments/${fileName}`)
    if (!attachment) return ''
    mkdirSync(assetsDir, { recursive: true })
    const exportFileName = basename(attachment.relativePath)
    const source = join(dataRoot, attachment.relativePath)
    const destination = join(assetsDir, exportFileName)
    if (existsSync(source)) copyFileSync(source, destination)
    return relative(join(assetsDir, '..'), destination).split('\\').join('/')
  })
  return turndown.turndown(rewritten).trim()
}
