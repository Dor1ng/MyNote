import type { ExportRequest, ExportResult } from './types'

export interface PdfMark {
  id: string
  page: number
  text: string
  comment: string
  rects: { x: number; y: number; w: number; h: number }[]
}
export type MarkDraft = Omit<PdfMark, 'id'> & { id?: string }
export interface PdfRequest extends Omit<ExportRequest, 'format'> {
  paper: 'A4' | 'A5' | 'Letter'
  margin: number
}
export interface PdfPreview { token: string; bytes: Uint8Array }
export interface MediaApi {
  readMedia(noteId: string, attachmentId: string): Promise<{ bytes: Uint8Array; ocr: string }>
  saveOcr(noteId: string, attachmentId: string, text: string): Promise<void>
  pdfMarks(noteId: string, attachmentId: string): Promise<PdfMark[]>
  savePdfMark(noteId: string, attachmentId: string, mark: MarkDraft): Promise<PdfMark>
  deletePdfMark(noteId: string, attachmentId: string, id: string): Promise<void>
  previewPdf(request: PdfRequest): Promise<PdfPreview>
  savePdf(token: string): Promise<ExportResult>
  discardPdf(token: string): Promise<void>
}
