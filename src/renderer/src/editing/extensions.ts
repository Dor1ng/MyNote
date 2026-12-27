import { Extension } from '@tiptap/core'
import { Indent } from './indent'
import { SearchHighlights } from './search'

export const editorExtensions: Extension[] = [Indent, SearchHighlights]
