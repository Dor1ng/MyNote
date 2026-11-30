export interface ChangelogEntry {
  version: string
  date: string
  commit: string
  title: string
  changes: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.0.2',
    date: '2026-11-30',
    commit: '本次更新',
    title: '编辑体验与交互修正',
    changes: [
      '行距改为带说明的明确控件，并统一手动换行与回车换行的视觉间距。',
      '表格支持自定义行列插入，选中表格后可增删行列或删除表格。',
      '图片支持拖动位置和缩放，图片作为独立块与正文自动分隔。',
      '快捷小记改为居中弹窗输入，新建笔记改为弹窗选择类型。',
      '自动保存支持延迟时间和仅手动保存两种策略。',
      '设置新增更新日志板块，并将版本重新整理为 1.0.0、1.0.1、1.0.2。'
    ]
  },
  {
    version: '1.0.1',
    date: '2026-11-30',
    commit: 'd15b752',
    title: '第一轮使用反馈修复',
    changes: [
      '修复永久删除提示 no handler registered。',
      '合并左侧两栏为统一导航与列表区域，并重做笔记筛选。',
      '增加行距、页面边距、荧光笔颜色和图片缩放。',
      '修复中文输入法括号光标跳动、标签残留和空状态位置。',
      '小记取消标题并限制为 50 字，默认字体改为等线。',
      '增加单篇删除、批量删除、紧凑列表和编辑性能优化。'
    ]
  },
  {
    version: '1.0.0',
    date: '2026-11-30',
    commit: '877b5fc',
    title: '首个公开版本',
    changes: [
      '建立项目、日期和六类笔记的数据结构。',
      '实现富文本编辑、自动保存、搜索、标签、回收站和导出。',
      '实现项目隔离、周复盘、手动备份和存储上限预警。',
      '提供 Windows NSIS 安装包和本地优先数据目录。'
    ]
  }
]

export const CURRENT_VERSION = CHANGELOG[0].version
