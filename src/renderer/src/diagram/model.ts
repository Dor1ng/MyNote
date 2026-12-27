import { z } from 'zod'

const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const id = z.string().min(1).max(100)
const coordinate = z.number().min(-100000).max(100000)
const label = z.string().max(80)
const schema = z.object({
  version: z.literal(1),
  kind: z.enum(['flow', 'mind']),
  direction: z.enum(['right', 'down']),
  nodes: z.array(z.object({
    id, x: coordinate, y: coordinate, text: label,
    shape: z.enum(['rectangle', 'diamond', 'circle', 'terminal']),
    fill: color, color, ink: color,
    fontSize: z.number().min(12).max(24),
    parent: id.optional(), folded: z.boolean().optional(), noteId: id.optional()
  })).min(1).max(500),
  edges: z.array(z.object({
    id, from: id, to: id, kind: z.enum(['arrow', 'elbow']), text: label, color
  })).max(1000)
})

export type Diagram = z.infer<typeof schema>
export type Topic = Diagram['nodes'][number]
export type Edge = Diagram['edges'][number]
export const shapes = { rectangle: '矩形', diamond: '菱形', circle: '圆形', terminal: '开始 / 结束' }

export function readModel(value: unknown): Diagram | null {
  const result = schema.safeParse(value)
  if (!result.success) return null
  const { nodes, edges, kind } = result.data
  const ids = new Set(nodes.map(n => n.id))
  if (ids.size !== nodes.length) return null
  if (kind === 'mind') {
    if (edges.length || nodes[0].parent) return null
    const parents = new Map(nodes.map(n => [n.id, n.parent]))
    for (const node of nodes) {
      let key: string | undefined = node.id
      const seen = new Set<string>()
      while (key !== nodes[0].id) {
        if (!key || seen.has(key)) return null
        seen.add(key)
        key = parents.get(key)
      }
    }
  } else {
    if (nodes.some(n => n.parent)) return null
    if (edges.some(e => !ids.has(e.from) || !ids.has(e.to) || e.from === e.to)) return null
    for (const edge of edges) {
      if (ids.has(edge.id)) return null
      ids.add(edge.id)
    }
  }
  return result.data
}

export function topic(shape: Topic['shape'], x: number, y: number): Topic {
  return {
    id: crypto.randomUUID(), x, y, shape, text: shape === 'terminal' ? '开始' : shapes[shape],
    fill: '#e2f0ff', color: '#3675af', ink: '#143b63', fontSize: 16
  }
}

export function createDiagram(kind: Diagram['kind']): Diagram {
  const root = topic(kind === 'mind' ? 'rectangle' : 'terminal', 0, 0)
  if (kind === 'mind') Object.assign(root, { text: '中心主题', fill: '#155a9c', ink: '#ffffff' })
  return { version: 1, kind, direction: 'right', nodes: [root], edges: [] }
}

export function canReparent(tree: Diagram, source: string, target: string): boolean {
  const parents = new Map(tree.nodes.map(n => [n.id, n.parent]))
  if (tree.kind !== 'mind' || !parents.get(source) || !parents.has(target)) return false
  const visited = new Set([source])
  let key: string | undefined = target
  while (key) {
    if (visited.has(key)) return false
    visited.add(key)
    key = parents.get(key)
  }
  return true
}

export function reparent(tree: Diagram, source: string, target: string): Diagram {
  if (!canReparent(tree, source, target)) return tree
  return { ...tree, nodes: tree.nodes.map(n =>
    n.id === source ? { ...n, parent: target } : n.id === target ? { ...n, folded: false } : n
  ) }
}

export function addTopic(tree: Diagram, selected: string, position: 'child' | 'peer'): Diagram {
  const base = tree.nodes.find(n => n.id === selected)
  if (!base) return tree
  const parent = position === 'peer' ? base.parent : base.id
  if (!parent) return tree
  const nodes = tree.nodes.map(n => n.id === parent ? { ...n, folded: false } : n)
  nodes.push({ ...topic('rectangle', 0, 0), parent, text: '新主题' })
  return { ...tree, nodes }
}

export function removeItem(tree: Diagram, key: string): Diagram {
  if (tree.kind === 'mind' && key === tree.nodes[0].id) return tree
  const removed = new Set([key])
  for (const id of removed) {
    for (const n of tree.nodes) if (n.parent === id) removed.add(n.id)
  }
  return {
    ...tree, nodes: tree.nodes.filter(n => !removed.has(n.id)),
    edges: tree.edges.filter(e => !removed.has(e.id) && !removed.has(e.from) && !removed.has(e.to))
  }
}

export function moveNode(tree: Diagram, key: string, x: number, y: number, snap = true): Diagram {
  function align(value: number, axis: 'x' | 'y') {
    const nearest = snap && tree.nodes.find(n => n.id !== key && Math.abs(n[axis] - value) < 7)
    return nearest ? nearest[axis] : Math.round(Math.max(-100000, Math.min(value, 100000)))
  }
  return { ...tree, nodes: tree.nodes.map(n => n.id === key ? { ...n, x: align(x, 'x'), y: align(y, 'y') } : n) }
}

// All geometry uses node centres in document units, independent of pan and zoom.
function measure(node: Topic) {
  const { shape, text, fontSize } = node
  const lines = text.split('\n').flatMap(line => {
    const chars = Array.from(line)
    const parts: string[] = []
    do { parts.push(chars.splice(0, 10).join('')) } while (chars.length)
    return parts
  })
  const width = Math.max(...lines.map(s => Array.from(s).length)) * fontSize
  const height = lines.length * (fontSize + 5)
  let w = Math.max(156, width + 38), h = Math.max(64, height + 24)
  if (shape === 'diamond') {
    w = Math.max(176, width * 2 + 26)
    h = Math.max(108, height * 2 + 20)
  }
  if (shape === 'circle') w = h = Math.max(108, Math.ceil(Math.hypot(width, height)) + 28)
  return { ...node, lines, w, h }
}

export type Box = ReturnType<typeof measure>

export function linkMarker(n: Box) {
  return { x: n.w/2 - 4, y: -n.h/2 + 2 }
}

export function shapeDistance(n: Box, dx: number, dy: number) {
  const x = Math.abs(dx) * 2 / n.w, y = Math.abs(dy) * 2 / n.h
  return n.shape === 'diamond' ? x + y : n.shape === 'circle' ? Math.hypot(x, y) : Math.max(x, y)
}

export function hitNode(n: Box, x: number, y: number) {
  const dx = x - n.x, dy = y - n.y
  if (n.noteId) {
    const marker = linkMarker(n)
    if (Math.abs(dx - marker.x) <= 12 && Math.abs(dy - marker.y) <= 12) return true
  }
  return shapeDistance(n, dx, dy) <= 1
}

export function layout(model: Diagram) {
  let nodes = model.nodes.map(measure)
  let edges = model.edges
  if (model.kind === 'mind') {
    const vertical = model.direction === 'down'
    const levels: number[] = []
    const spans = new Map<string, number>()
    const children = (n: Box) => n.folded ? [] : nodes.filter(c => c.parent === n.id)
    function span(n: Box, depth: number): number {
      levels[depth] = Math.max(levels[depth] || 0, vertical ? n.h : n.w)
      const size = Math.max((vertical ? n.w : n.h) + 32,
        children(n).reduce((s, c) => s + span(c, depth + 1), 0))
      spans.set(n.id, size)
      return size
    }
    function place(n: Box, depth: number, across: number, along: number) {
      n.x = vertical ? across : along
      n.y = vertical ? along : across
      const list = children(n)
      let start = across - list.reduce((s, c) => s + spans.get(c.id)!, 0) / 2
      for (const c of list) {
        const size = spans.get(c.id)!
        place(c, depth + 1, start + size / 2, along + (levels[depth] + levels[depth + 1]) / 2 + 74)
        start += size
      }
    }
    span(nodes[0], 0)
    place(nodes[0], 0, 0, 0)
    nodes = nodes.filter(n => spans.has(n.id))
    edges = nodes.slice(1).map(n => ({
      id: 'link-' + n.id, from: n.parent!, to: n.id, kind: 'elbow', color: n.color, text: ''
    }))
  }
  const left = Math.min(...nodes.map(n => n.x - n.w / 2)) - 28
  const top = Math.min(...nodes.map(n => n.y - n.h / 2)) - 28
  const width = Math.max(...nodes.map(n => n.x + n.w / 2)) + 28 - left
  const height = Math.max(...nodes.map(n => n.y + n.h / 2)) + 28 - top
  return { nodes, edges, left, top, width, height }
}

export type Scene = ReturnType<typeof layout>
