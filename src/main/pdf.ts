import type { NotesDatabase } from './database'
import type { PdfRequest } from '../shared/media'
import type { AppSettings, NoteRecord } from '../shared/types'
import { normalizeDate } from './utils'
import { z } from 'zod'
import { readFileSync } from 'node:fs'
import { managedPath } from './media'
import { resolveExportNotes } from './export-format'

const papers = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] }

export function pdfNotes(db: NotesDatabase, request: PdfRequest): NoteRecord[] {
  z.object({ paper: z.enum(['A4', 'A5', 'Letter']), margin: z.number().min(0).max(50),
    scope: z.enum(['day', 'note', 'range']) }).parse(request)
  const { projectId, scope } = request
  if (scope === 'note') {
    const note = db.getNote(request.noteId ?? '')
    if (!note || note.deletedAt || note.projectId !== projectId) throw new Error('笔记不存在')
    return resolveExportNotes(db, [note])
  }
  const from = normalizeDate((scope === 'day' ? request.date : request.startDate) ?? '')
  const to = scope === 'day' ? from : normalizeDate(request.endDate ?? '')
  if (from > to) throw new Error('开始日期不能晚于结束日期')
  const notes = db.listNotes({ projectId })
    .filter(n => n.noteDate >= from && n.noteDate <= to)
    .sort((a, b) => a.noteDate.localeCompare(b.noteDate))
    .map(n => db.getNote(n.id)!)
  if (!notes.length) throw new Error('所选范围内没有笔记')
  return resolveExportNotes(db, notes)
}

interface PrintNote {
  date: string
  title: string
  html: string
  images: Record<string, string>
}

// Executed only inside the sandboxed, preload-free print window. Build each
// element from a whitelist in an inert template, ignoring links and handlers.
async function compose(notes: PrintNote[], settings: AppSettings, width: number, height: number) {
  const px = 96 / 25.4
  document.body.style.width = width * px + 'px'
  document.body.style.fontFamily = settings.bodyFont
  document.body.style.fontSize = settings.bodyFontSize + 'px'
  let lastDate = ''
  for (const note of notes) {
    if (lastDate !== note.date) {
      const day = document.createElement('header')
      day.textContent = note.date
      document.body.append(day)
      lastDate = note.date
    }
    const title = document.createElement('h1')
    title.textContent = note.title
    document.body.append(title)
    const template = document.createElement('template')
    template.innerHTML = note.html
    function copy(node: Node, parent: HTMLElement) {
      if (node.nodeType === Node.TEXT_NODE) {
        parent.append(node.textContent ?? '')
        return
      }
      if (!(node instanceof HTMLElement)) return
      const tag = node.localName
      if (!'p h1 h2 h3 h4 h5 h6 blockquote pre code br hr ul ol li div strong em i b u s a span table thead tbody tr th td img mark sub sup figure label input'.split(' ').includes(tag)) return
      const el = document.createElement(tag)
      if (el instanceof HTMLImageElement) {
        const src = node.getAttribute('src') ?? ''
        if (Object.hasOwn(note.images, src)) el.src = note.images[src]
        else if (src.startsWith('data:image/svg+xml;charset=utf-8,') && node.closest('figure[data-diagram]')) el.src = src
        else {
          parent.append('［图片不可用］')
          return
        }
      }
      if (el instanceof HTMLInputElement) {
        el.type = 'checkbox'
        el.checked = node.hasAttribute('checked')
      }
      if (el instanceof HTMLTableCellElement && node instanceof HTMLTableCellElement) {
        el.colSpan = node.colSpan
        el.rowSpan = node.rowSpan
      }
      if (tag === 'pre' || (tag === 'code' && parent.tagName !== 'PRE')) {
        el.style.fontFamily = settings.codeFont
        el.style.fontSize = settings.codeFontSize + 'px'
      }
      for (const prop of ['font-family','font-size','color','background-color','text-align','text-decoration','padding-left','margin-left']) {
        const value = node.style.getPropertyValue(prop)
        if (value) el.style.setProperty(prop, value)
      }
      if (tag === 'code') el.dataset.language = node.className.match(/\blanguage-([\w+-]+)/)?.[1] ?? ''
      if (tag === 'img') el.style.width = node.style.width
      parent.append(el)
      for (const child of node.childNodes) copy(child, el)
    }
    for (const child of template.content.childNodes) copy(child, document.body)
  }
  await document.fonts.ready
  for (const image of [...document.images]) {
    await image.decode()
    const { width: w, height: h } = image.getBoundingClientRect()
    const step = Math.floor((height - 2) * px)
    if (h <= step) continue
    // Crop the same decoded image into consecutive printable strips. Each
    // strip participates in normal pagination and keeps the original scale.
    for (let offset = 0; offset < h; offset += step) {
      const strip = document.createElement('div')
      strip.className = 'strip'
      strip.style.height = Math.min(step, h - offset) + 'px'
      strip.style.width = w + 'px'
      const part = image.cloneNode() as HTMLImageElement
      part.style.cssText = 'position:absolute;left:0;top:-' + offset + 'px;width:' + w + 'px;height:' + h + 'px'
      strip.append(part)
      image.before(strip)
    }
    image.remove()
  }
  return [...document.querySelectorAll<HTMLElement>('pre code')].map(code => ({
    language: code.dataset.language, source: code.textContent
  }))
}

// Tiptap's syntax decorations are not stored in the note. Recreate them for
// print as text and spans only, keeping the entire block selectable.
interface Token { value?: string; properties?: { className?: string[] }; children?: Token[] }

function colorCode(blocks: (Token[] | null)[]) {
  function append(parent: Element, tokens: Token[]) {
    for (const token of tokens) {
      if (token.value !== undefined) parent.append(token.value)
      else {
        const span = document.createElement('span')
        span.className = token.properties?.className?.join(' ') ?? ''
        append(span, token.children ?? [])
        parent.append(span)
      }
    }
  }
  document.querySelectorAll('pre code').forEach((code, i) => {
    const tokens = blocks[i]
    // Auto-detection can return no tokens for unrecognized plain text.
    if (!tokens?.length) return
    code.replaceChildren()
    append(code, tokens)
  })
}

const style = `
  body{margin:0;overflow-wrap:anywhere;line-height:1.55;color:#202733;print-color-adjust:exact}
  header{font:bold 14px sans-serif;color:#1765a2;border-bottom:1px solid #bccdda;padding-bottom:4px}
  header:not(:first-child){break-before:page}
  header,h1,h2,h3,h4,h5,h6{break-after:avoid}
  h1{font-size:1.55em}h2{font-size:1.35em}
  p{margin:.42em 0;white-space:pre-wrap;min-height:1em}
  pre,code{background:#f1f4f8;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
  pre{padding:10px;box-decoration-break:clone}pre code{font:inherit}
  .hljs-keyword,.hljs-meta,.hljs-selector-tag,.hljs-tag{color:#7f3da5}
  .hljs-string,.hljs-regexp,.hljs-attr{color:#027964}
  .hljs-title,.hljs-built_in,.hljs-type{color:#235eae}
  .hljs-literal,.hljs-number,.hljs-variable{color:#a14512}
  .hljs-comment{color:#7d8188;font-style:italic}
  table{width:100%;table-layout:fixed;border-collapse:collapse}
  th,td{border:1px solid #adb7c4;padding:5px}th{background:#eef3f7}
  tr{break-inside:avoid}figure{margin:0}img{display:block;max-width:100%;height:auto;margin:auto}
  .strip{position:relative;overflow:hidden;break-inside:avoid;margin:auto}
  blockquote{border-left:3px solid #94b7d8;padding-left:12px;margin-left:0}
  a{color:#1362a8;text-decoration:underline}
`

export async function printNotes(db: NotesDatabase, notes: NoteRecord[], request: PdfRequest) {
  const { BrowserWindow } = await import('electron')
  const pages = notes.map(note => {
    const images: Record<string, string> = {}
    for (const asset of note.attachments) {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(asset.mimeType) || !note.contentHtml.includes(asset.url)) continue
      const data = readFileSync(managedPath(db.attachmentsRoot, asset.relativePath))
      images[asset.url] = 'data:' + asset.mimeType + ';base64,' + data.toString('base64')
    }
    return { title: note.title, date: note.noteDate, html: note.contentHtml, images }
  })
  const win = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false
  } })
  try {
    const { margin, paper } = request
    const [width, height] = papers[paper]
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
      <style>@page{size:${width}mm ${height}mm;margin:${margin}mm}${style}</style><body></body>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    const args = [pages, db.getSettings(), width - margin * 2 - 0.5, height - margin * 2]
    const blocks: { source: string; language: string }[] = await win.webContents.executeJavaScript(`(${compose.toString()})(...${JSON.stringify(args)})`)
    if (blocks.length) {
      const { common, createLowlight } = await import('lowlight')
      const syntax = createLowlight(common)
      const tokens = blocks.map(({ source, language }) => {
        if (language && syntax.registered(language)) return syntax.highlight(language, source).children
        return source.length <= 30000 ? syntax.highlightAuto(source).children : null
      })
      await win.webContents.executeJavaScript('(' + colorCode.toString() + ')(' + JSON.stringify(tokens) + ')')
    }
    return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: paper })
  } finally {
    win.destroy()
  }
}
