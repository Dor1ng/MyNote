import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { NOTE_TYPE_META } from '../shared/constants'
import type { AttachmentRecord, NoteRecord } from '../shared/types'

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
