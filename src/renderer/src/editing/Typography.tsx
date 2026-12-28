import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../shared/types'

export type Typography = Pick<AppSettings, 'bodyFont' | 'bodyFontSize' | 'codeFont' | 'codeFontSize' | 'codeHighlight'>

const known = new Map([
  ['DengXian', '等线'], ['Microsoft YaHei UI', '微软雅黑'], ['SimSun', '宋体'],
  ['KaiTi', '楷体'], ['SimHei', '黑体'], ['FangSong', '仿宋'],
  ['Segoe UI', 'Segoe UI'], ['Consolas', 'Consolas'], ['Cascadia Code', 'Cascadia Code']
])
let installed: Promise<string[]> | undefined
function systemFonts() {
  const local = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
  return installed ??= (async () => {
    const families = new Set(known.keys())
    try {
      const fonts = await local.queryLocalFonts?.()
      fonts?.forEach(font => families.add(font.family))
    } catch { /* Chromium can deny enumeration. The common Windows fonts remain usable. */ }
    return [...families].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  })()
}

export function FontSelect({ label, value, onChange, allowDefault }: {
  label: string; value: string; onChange: (value: string) => void; allowDefault?: boolean
}) {
  const [fonts, setFonts] = useState([...known.keys()])
  useEffect(() => { void systemFonts().then(setFonts) }, [])
  return (
    <select className="toolbar-select font-select" aria-label={label} value={value}
      onChange={event => onChange(event.target.value)}>
      {allowDefault && <option value="">跟随默认</option>}
      {value && !fonts.includes(value) && <option value={value}>{value}</option>}
      {fonts.map(font => <option key={font} value={font}>{known.get(font) ?? font}</option>)}
    </select>
  )
}

export function SizeInput({ value, apply }: { value: string; apply: (size: string | null) => void }) {
  const [size, setSize] = useState(value.replace(/px$/, ''))
  useEffect(() => setSize(value.replace(/px$/, '')), [value])
  const commit = () => {
    if (size === value.replace(/px$/, '')) return
    if (!size) apply(null)
    else if (Number(size) >= 8 && Number(size) <= 128) apply(size + 'px')
    else setSize(value.replace(/px$/, ''))
  }
  return (
    <input className="toolbar-select size-select" type="number" min={8} max={128}
      aria-label="字号" title="字号（8–128 px），清空后跟随默认" value={size}
      onChange={event => setSize(event.target.value)} onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setSize(value.replace(/px$/, ''))
      }} />
  )
}

export function FontSettings({ value, onChange }: { value: Typography; onChange: (value: Typography) => void }) {
  return (
    <div className="font-settings">
      {(['body', 'code'] as const).map(key => {
        const label = key === 'body' ? '正文' : '代码'
        const family = key === 'body' ? 'bodyFont' : 'codeFont'
        const size = key === 'body' ? 'bodyFontSize' : 'codeFontSize'
        return (
          <div key={key}>
            <span>{label}</span>
            <FontSelect label={label + '默认字体'} value={value[family]}
              onChange={font => onChange({ ...value, [family]: font })} />
            <input className="number-input" aria-label={label + '默认字号'} type="number"
              min={8} max={128} value={value[size] || ''}
              onChange={event => onChange({ ...value, [size]: Number(event.target.value) })} />
            <span>px</span>
          </div>
        )
      })}
    </div>
  )
}
