import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { common, createLowlight } from 'lowlight'

const lowlight = createLowlight(common)
const languages: Record<string, string> = {
  plaintext: '纯文本', javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python',
  java: 'Java', cpp: 'C++', c: 'C', csharp: 'C#', sql: 'SQL', bash: 'Bash', xml: 'HTML / XML',
  css: 'CSS', go: 'Go', rust: 'Rust', json: 'JSON', markdown: 'Markdown'
}

// Widget positions follow logical lines even when one line wraps several times.
// Generated numbers stay out of copied text, search, exports and saved content.
const lineNumbers: Plugin<DecorationSet> = new Plugin<DecorationSet>({
  state: {
    init(_config, state) {
      return numberLines(state.doc)
    },
    apply(transaction, previous) {
      return transaction.docChanged ? numberLines(transaction.doc) : previous
    }
  },
  props: { decorations: state => lineNumbers.getState(state) }
})

function numberLines(doc: import('@tiptap/pm/model').Node) {
  const widgets: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock' || !node.attrs.numbers) return
    let start = pos + 1
    node.textContent.split('\n').forEach((line, index) => {
      widgets.push(Decoration.widget(start, () => {
        const number = document.createElement('span')
        number.className = 'code-line-number'
        number.setAttribute('aria-hidden', 'true')
        number.dataset.line = String(index + 1)
        return number
      }, { side: -1, key: 'line-' + index }))
      start += line.length + 1
    })
  })
  return DecorationSet.create(doc, widgets)
}

export const CodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fontSize: {
        default: null,
        renderHTML: attrs => attrs.fontSize ? { style: 'font-size: ' + attrs.fontSize } : {},
        parseHTML: element => element.style.fontSize || null
      },
      fontFamily: {
        default: null,
        renderHTML: attrs => attrs.fontFamily ? { style: 'font-family: ' + JSON.stringify(attrs.fontFamily) } : {},
        parseHTML: element => element.style.fontFamily.replace(/^["']|["']$/g, '') || null
      },
      numbers: {
        default: true,
        renderHTML: attrs => ({ 'data-numbers': String(attrs.numbers) }),
        parseHTML: element => element.dataset.numbers !== 'false'
      },
      wrap: {
        default: true,
        renderHTML: attrs => ({ 'data-wrap': String(attrs.wrap) }),
        parseHTML: element => element.dataset.wrap !== 'false'
      }
    }
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), lineNumbers]
  },
  addNodeView() {
    return ({ editor, node, getPos }) => {
      const dom = document.createElement('div')
      dom.className = 'code-block'
      const controls = document.createElement('div')
      controls.className = 'code-tools'
      controls.contentEditable = 'false'
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      pre.append(code)
      dom.append(controls, pre)

      const change = (attrs: Record<string, unknown>) => {
        const pos = getPos()
        if (!editor.isEditable || typeof pos !== 'number') return
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }))
      }
      const select = document.createElement('select')
      select.setAttribute('aria-label', '编程语言')
      select.add(new Option('自动识别', ''))
      for (const name of new Set([...Object.keys(languages), ...lowlight.listLanguages()])) {
        select.add(new Option(languages[name] ?? name, name))
      }
      select.onchange = () => change({ language: select.value || null })
      controls.append(select)
      function button(label: string, click: () => void) {
        const element = document.createElement('button')
        element.type = 'button'
        element.textContent = label
        element.onclick = click
        controls.append(element)
        return element
      }
      const numbers = button('行号', () => change({ numbers: !node.attrs.numbers }))
      const wrap = button('换行', () => change({ wrap: !node.attrs.wrap }))
      const fold = button('折叠', () => {
        pre.hidden = !pre.hidden
        fold.textContent = pre.hidden ? '展开' : '折叠'
        fold.setAttribute('aria-expanded', String(!pre.hidden))
      })
      fold.className = 'code-fold'
      fold.setAttribute('aria-expanded', 'true')
      let timer: number | undefined
      const copy = button('复制', async () => {
        try {
          await navigator.clipboard.writeText(node.textContent)
          copy.textContent = '已复制'
        } catch {
          copy.textContent = '复制失败'
        }
        window.clearTimeout(timer)
        timer = window.setTimeout(() => { copy.textContent = '复制' }, 1600)
      })
      function update(next: typeof node) {
        if (next.type !== node.type) return false
        node = next
        const language = node.attrs.language || ''
        if (language && ![...select.options].some(option => option.value === language)) {
          select.add(new Option(language, language))
        }
        select.value = language
        select.disabled = numbers.disabled = wrap.disabled = !editor.isEditable
        numbers.setAttribute('aria-pressed', String(node.attrs.numbers))
        wrap.setAttribute('aria-pressed', String(node.attrs.wrap))
        pre.style.fontSize = node.attrs.fontSize || ''
        pre.style.fontFamily = node.attrs.fontFamily ? JSON.stringify(node.attrs.fontFamily) : ''
        pre.dataset.wrap = String(node.attrs.wrap)
        pre.dataset.numbers = String(node.attrs.numbers)
        code.className = language ? 'language-' + language : ''
        return true
      }
      update(node)
      return {
        dom, contentDOM: code, update,
        stopEvent: event => controls.contains(event.target as Node),
        ignoreMutation: mutation => mutation.type !== 'selection' && !code.contains(mutation.target),
        destroy: () => window.clearTimeout(timer)
      }
    }
  }
}).configure({ lowlight, defaultLanguage: null })
