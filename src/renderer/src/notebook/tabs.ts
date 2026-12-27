import type { Destination } from './References'

export interface Tabs { tabs: string[]; panes: string[]; active: string | null; destination?: Destination }

export function activeDate(state: Tabs, notes: {id:string; noteDate:string}[]) {
  return notes.find(note => note.id === state.active)?.noteDate
}

export const emptyTabs: Tabs = { tabs: [], panes: [], active: null }

export function openTab(state: Tabs, id: string | null, destination?: Destination): Tabs {
  if (!id) return { tabs:state.tabs, panes: [], active: null }
  // A list refresh can select the same id while the editor is still mounting.
  // Any real change of selection drops the last anchor automatically.
  if (id === state.active) return destination ? { ...state, destination } : state
  const tabs = state.tabs.includes(id) ? state.tabs : [...state.tabs, id]
  const panes = state.panes.includes(id) ? state.panes : !state.panes.length ? [id]
    : state.panes.map(pane => pane === state.active ? id : pane)
  return { tabs, panes, active: id, destination }
}

export function split(state: Tabs, id: string): Tabs {
  if (!state.active || id === state.active) return state
  return { ...openTab(state, id), panes: [state.active, id] }
}

export function closeTab(state: Tabs, id: string): Tabs {
  const tabs = state.tabs.filter(tab => tab !== id)
  const panes = state.panes.filter(pane => pane !== id)
  if (state.active !== id) return { ...state, tabs, panes }
  const active = panes[0] ?? tabs[Math.max(0, state.tabs.indexOf(id) - 1)] ?? null
  return { tabs, active, panes: active ? [active] : [] }
}

export function reorder(tabs: string[], from: string, to: string) {
  if (!tabs.includes(from) || !tabs.includes(to)) return tabs
  const result = tabs.filter(id => id !== from)
  result.splice(tabs.indexOf(to), 0, from)
  return result
}
