import {
  addDays,
  endOfMonth,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek
} from 'date-fns'
import { zhCN } from 'date-fns/locale'

export function todayIso(): string {
  return format(new Date(), 'yyyy-MM-dd')
}

export function formatChineseDate(date: string, includeYear = false): string {
  return format(new Date(`${date}T12:00:00`), includeYear ? 'yyyy年M月d日 EEEE' : 'M月d日 EEEE', {
    locale: zhCN
  })
}

export function formatShortDate(date: string): string {
  return format(new Date(`${date}T12:00:00`), 'M月d日 EEEE', { locale: zhCN })
}

export function formatDateTime(value: string): string {
  return format(new Date(value), 'M月d日 HH:mm', { locale: zhCN })
}

export function monthGrid(anchor: Date): Date[] {
  const first = startOfMonth(anchor)
  const start = startOfWeek(first, { weekStartsOn: 1 })
  const last = endOfMonth(anchor)
  const cells: Date[] = []
  let cursor = start
  while (cursor <= last || cells.length % 7 !== 0 || cells.length < 42) {
    cells.push(cursor)
    cursor = addDays(cursor, 1)
    if (cells.length >= 42) break
  }
  return cells
}

export function isDateInMonth(date: Date, anchor: Date): boolean {
  return isSameMonth(date, anchor)
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`
}

export function extractErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+': Error: /, '')
}

export function plainTextDocument(text: string): {
  contentJson: Record<string, unknown>
  contentHtml: string
  plainText: string
} {
  const normalized = text.trim()
  const escaped = normalized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
    .replace(/\n/g, '<br>')
  return {
    contentJson: {
      type: 'doc',
      content: normalized
        ? [{ type: 'paragraph', content: [{ type: 'text', text: normalized }] }]
        : [{ type: 'paragraph' }]
    },
    contentHtml: `<p>${escaped}</p>`,
    plainText: normalized
  }
}
