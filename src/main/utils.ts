import { format, isMonday, parseISO, startOfWeek } from 'date-fns'

export function nowIso(): string {
  return new Date().toISOString()
}

export function localDateString(date = new Date()): string {
  return format(date, 'yyyy-MM-dd')
}

export function normalizeDate(input: string): string {
  const parsed = parseISO(input)
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('日期格式无效')
  }
  return format(parsed, 'yyyy-MM-dd')
}

export function weekStartForDate(input: string): string {
  const parsed = parseISO(normalizeDate(input))
  return format(startOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd')
}

export function weekEndForStart(weekStart: string): string {
  const start = parseISO(normalizeDate(weekStart))
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  return format(end, 'yyyy-MM-dd')
}

export function sanitizeFileName(value: string, fallback = '未命名'): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
  return (cleaned || fallback).slice(0, 80)
}

export function isWeekendDate(input: string): boolean {
  const day = parseISO(normalizeDate(input)).getDay()
  return day === 0 || day === 6
}

export function assertMonday(input: string): string {
  const normalized = normalizeDate(input)
  if (!isMonday(parseISO(normalized))) {
    throw new Error('周复盘必须使用周一作为周起始日期')
  }
  return normalized
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function jsonParse<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`
}

export function storageWarningForUsage(
  totalBytes: number,
  limitBytes: number | null
): 'none' | 'warning' | 'critical' | 'full' {
  if (!limitBytes || limitBytes <= 0) return 'none'
  const percent = (totalBytes / limitBytes) * 100
  if (percent >= 100) return 'full'
  if (percent >= 95) return 'critical'
  if (percent >= 80) return 'warning'
  return 'none'
}
