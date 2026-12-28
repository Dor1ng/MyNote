import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import type { Editor } from '@tiptap/core'
import type { Plugin } from '@tiptap/pm/state'
import { common, createLowlight } from 'lowlight'

const lowlight = createLowlight(common)
const highlighters = new WeakMap<Editor, Plugin>()

export function setCodeHighlight(editor: Editor, enabled: boolean) {
  const plugin = highlighters.get(editor)
  if (!plugin || editor.isDestroyed) return
  if (enabled && !editor.state.plugins.includes(plugin)) editor.registerPlugin(plugin)
  if (!enabled && plugin.spec.key) editor.unregisterPlugin(plugin.spec.key)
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
      }
    }
  },
  addProseMirrorPlugins() {
    // CodeBlockLowlight appends its highlighter after the base editing plugins.
    const plugins = [...(this.parent?.() ?? [])]
    const highlighter = plugins.pop()
    if (highlighter) highlighters.set(this.editor, highlighter)
    return plugins
  }
}).configure({ lowlight, defaultLanguage: null })
