import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist'
import type { MarkDraft, PdfMark } from '../../../shared/media'
import { loadPdf } from './engines'
import './media.css'

interface ViewerProps {
  bytes: Uint8Array
  page: number
  onPage: (page: number) => void
  marks?: PdfMark[]
  onSelect?: (value: MarkDraft | null) => void
}

function selected(layer: HTMLElement, page: number): MarkDraft | null {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!layer.contains(range.commonAncestorContainer)) return null
  const text = selection.toString().trim()
  const box = layer.getBoundingClientRect()
  const clamp = (n: number) => Math.max(0, Math.min(n, 1))
  const rects = [...range.getClientRects()].filter(r => r.width && r.height).map(r => ({
    x: clamp((r.left - box.left) / box.width), y: clamp((r.top - box.top) / box.height),
    w: clamp(r.width / box.width), h: clamp(r.height / box.height)
  }))
  return text && rects.length ? { page, text, rects, comment: '' } : null
}

export function PdfViewer({ bytes, page, onPage, marks, onSelect }: ViewerProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(100)
  const [width, setWidth] = useState(0)
  const area = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let dead = false
    let loaded: PDFDocumentProxy | undefined
    setError('')
    loadPdf(bytes).then(pdf => {
      loaded = pdf
      if (dead) void pdf.loadingTask.destroy()
      else setDoc(pdf)
    }, () => { if (!dead) setError('无法打开 PDF，请确认文件完整且未加密。') })
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(area.current!)
    return () => {
      dead = true
      observer.disconnect()
      void loaded?.loadingTask.destroy()
    }
  }, [bytes])

  useEffect(() => {
    if (!width || !doc) return
    let dead = false
    let render: RenderTask | undefined
    let textLayer: TextLayer | undefined
    const target = layer.current!
    const sheet = canvas.current!
    async function draw() {
      const [pdfPage, { TextLayer }] = await Promise.all([doc!.getPage(page), import('pdfjs-dist')])
      if (dead) return
      const scale = (width - 16) / pdfPage.getViewport({ scale: 1 }).width * zoom / 100
      const viewport = pdfPage.getViewport({ scale })
      const dpi = Math.min(window.devicePixelRatio * 1.5, 6000 / Math.max(viewport.width, viewport.height))
      sheet.width = Math.ceil(viewport.width * dpi)
      sheet.height = Math.ceil(viewport.height * dpi)
      sheet.style.width = viewport.width + 'px'
      sheet.style.height = viewport.height + 'px'
      target.style.setProperty('--total-scale-factor', String(scale * pdfPage.userUnit))
      render = pdfPage.render({ canvas: sheet, viewport, transform: [dpi, 0, 0, dpi, 0, 0] })
      textLayer = new TextLayer({ container: target, viewport, textContentSource: pdfPage.streamTextContent() })
      await Promise.all([render.promise, textLayer.render()])
    }
    setError('')
    area.current!.scrollTo(0, 0)
    draw().catch(() => { if (!dead) setError('此页无法显示，请尝试切换页面或重新打开。') })
    return () => {
      dead = true
      render?.cancel()
      textLayer?.cancel()
      target.replaceChildren()
    }
  }, [doc, page, zoom, width])

  const count = doc?.numPages ?? 1
  return <>
    <div className="media-actions pdf-navigation">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>上一页</button>
      <input aria-label="跳转页码" key={page} type="number" min={1} max={count} defaultValue={page}
        onBlur={e => {
          const next = Math.max(1, Math.min(count, Math.trunc(Number(e.target.value))))
          e.target.value = String(next)
          onPage(next)
        }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <span>/ {count}</span>
      <button disabled={page >= count} onClick={() => onPage(page + 1)}>下一页</button>
      <button aria-label="缩小" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>−</button>
      <button title="适合宽度" onClick={() => setZoom(100)}>{zoom}%</button>
      <button aria-label="放大" disabled={zoom >= 400} onClick={() => setZoom(zoom + 25)}>＋</button>
    </div>
    <div className="pdf-area" ref={area}>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="pdf-sheet">
        <canvas ref={canvas} />
        {marks?.filter(m => m.page === page).flatMap(m => m.rects.map((r, index) =>
          <i key={m.id + index} style={{ left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }} />))}
        <div className="pdf-text" ref={layer} onMouseUp={e => onSelect?.(selected(e.currentTarget, page))}
          onKeyUp={e => onSelect?.(selected(e.currentTarget, page))} />
      </div>
    </div>
  </>
}
