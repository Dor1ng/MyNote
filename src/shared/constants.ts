import type { NoteType, NoteStatus } from './types'

export const NOTE_TYPE_META: Record<
  NoteType,
  { label: string; color: string; defaultTitle: string; statuses?: { value: NoteStatus; label: string }[] }
> = {
  quick: {
    label: '小记',
    color: '#b06a13',
    defaultTitle: '一条新小记'
  },
  daily_review: {
    label: '每日复盘',
    color: '#116eb8',
    defaultTitle: '今天的学习复盘'
  },
  tip: {
    label: '学习 Tip',
    color: '#0d7b6d',
    defaultTitle: '新的学习 Tip'
  },
  question: {
    label: '疑问',
    color: '#b65e16',
    defaultTitle: '新的疑问',
    statuses: [
      { value: 'open', label: '待解决' },
      { value: 'resolved', label: '已解决' }
    ]
  },
  mistake: {
    label: '易错点',
    color: '#b73a32',
    defaultTitle: '新的易错点',
    statuses: [
      { value: 'review', label: '待复习' },
      { value: 'mastered', label: '已掌握' }
    ]
  },
  summary: {
    label: '学习摘要',
    color: '#5a5fb3',
    defaultTitle: '新的学习摘要'
  },
  weekly_review: {
    label: '周复盘',
    color: '#2f6f8f',
    defaultTitle: '本周学习复盘'
  }
}

export const PROJECT_COLORS = ['#116eb8', '#0d7b6d', '#b06a13', '#b73a32', '#5a5fb3', '#64748b']

export const DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024
export const MIN_QUOTA_BYTES = 500 * 1024 * 1024
export const MAX_QUOTA_BYTES = 100 * 1024 * 1024 * 1024
