import { expect, test } from 'vitest'
import {
  addTopic, canReparent, createDiagram, hitNode, layout, moveNode, readModel, removeItem, reparent,
  type Diagram
} from '../src/renderer/src/diagram/model'
import { diagramAttrs, staticSvg } from '../src/renderer/src/diagram/Drawing'

function branches() {
  const initial = createDiagram('mind')
  const root = initial.nodes[0].id
  const first = addTopic(initial, root, 'child')
  const parent = first.nodes[1].id
  const second = addTopic(first, parent, 'peer')
  const peer = second.nodes[2].id
  const tree = addTopic(second, parent, 'child')
  const child = tree.nodes[3].id
  return { tree, root, parent, peer, child }
}

test('the centre cannot gain a peer via Enter when the sibling button is disabled', () => {
  const tree = createDiagram('mind')
  expect(addTopic(tree, tree.nodes[0].id, 'peer')).toBe(tree)
})

test('rejects moves into descendants, loops, missing targets and root moves', () => {
  const { tree, root, parent, peer, child } = branches()
  expect(canReparent(tree, parent, child)).toBe(false)
  expect(reparent(tree, parent, child)).toBe(tree)
  expect(canReparent(tree, root, peer)).toBe(false)
  expect(canReparent(tree, peer, peer)).toBe(false)
  expect(canReparent(tree, peer, 'unknown')).toBe(false)
  expect(canReparent(tree, child, peer)).toBe(true)
  const moved = reparent(tree, parent, peer)
  expect(moved.nodes.map(n => n.parent)).toEqual([undefined, peer, root, parent])
  expect(tree.nodes.map(n => n.parent)).toEqual([undefined, root, root, parent])
  expect(removeItem(moved, parent).nodes.map(n => n.id)).toEqual([root, peer])
})

test('two layout directions separate subtrees and collapse hides descendants only', () => {
  const { tree, parent, child } = branches()
  const [center, left, right, leaf] = layout({ ...tree, direction: 'down' }).nodes
  expect(left.y).toBeGreaterThan(center.y)
  expect(left.x).toBeLessThan(right.x)
  expect(leaf.x).toBe(left.x)
  const [horizontal, first, second] = layout({ ...tree, direction: 'right' }).nodes
  expect(first.x).toBeGreaterThan(horizontal.x)
  expect(first.y).toBeLessThan(second.y)
  const collapsed = { ...tree, nodes: tree.nodes.map(n => n.id === parent ? { ...n, folded: true } : n) }
  expect(layout(collapsed).nodes.map(n => n.id)).not.toContain(child)
  expect(layout(collapsed).edges).toHaveLength(2)
  expect(layout(addTopic(collapsed, parent, 'child')).nodes).toHaveLength(5)
})

test('rejects cyclic or unsafe saved models instead of trusting old previews', () => {
  const { tree, parent, child } = branches()
  expect(readModel({ ...tree, nodes: tree.nodes.map(n => n.id === parent ? { ...n, parent: child } : n) })).toBeNull()
  expect(readModel({ ...tree, nodes: [...tree.nodes, tree.nodes[0]] })).toBeNull()
  expect(readModel({ ...tree, nodes: [{ ...tree.nodes[0], fill: 'url(https://example.com)' }] })).toBeNull()
})

function flow(): Diagram {
  const initial = createDiagram('flow')
  return {
    ...initial, nodes: [
      { ...initial.nodes[0], id: 'a', x: 100, y: 100, text: '<script>&', noteId: 'private-note' },
      { ...initial.nodes[0], id: 'b', x: 360, y: 250, shape: 'diamond' },
      { ...initial.nodes[0], id: 'c', x: 600, y: 120, shape: 'circle' }
    ], edges: [
      { id: 'e1', from: 'a', to: 'b', kind: 'arrow', text: '继续', color: '#223344' },
      { id: 'e2', from: 'b', to: 'c', kind: 'elbow', text: '下一步', color: '#334455' }
    ]
  }
}

test('snaps flow nodes to another center axis and drops dangling edges on deletion', () => {
  const chart = flow()
  expect(moveNode(chart, 'a', 363, 175).nodes[0]).toMatchObject({ x: 360, y: 175 })
  expect(removeItem(chart, 'b').edges).toEqual([])
  expect(removeItem(chart, 'e1').edges.map(e => e.id)).toEqual(['e2'])
})

test.each(['circle','diamond'] as const)('%s clicks include the arrow tip but exclude blank corners', shape => {
  const model = createDiagram('flow')
  Object.assign(model.nodes[0], { shape, noteId: 'target', x: 20, y: 40 })
  const [node] = layout(model).nodes
  expect(hitNode(node, 20, 40)).toBe(true)
  expect(hitNode(node, 20 + node.w/2 + 1, 40 - node.h/2 - 2)).toBe(true)
  expect(hitNode(node, 20 - node.w/2 + 1, 40 - node.h/2 + 1)).toBe(false)
  expect(hitNode({ ...node, noteId: undefined }, 20 + node.w/2 - 4, 40 - node.h/2 + 2)).toBe(false)
})

test('persists editable links and a self-contained, escaped SVG with both labelled connectors', () => {
  const chart = flow()
  const saved = JSON.parse(JSON.stringify(diagramAttrs(chart)))
  expect(readModel(saved.model)).toEqual(chart)
  const svg = staticSvg(chart)
  expect(decodeURIComponent(saved.src.split(',')[1])).toBe(svg)
  expect(svg).toContain('&lt;script&gt;&amp;')
  expect(svg).not.toContain('private-note')
  expect(svg).toContain('<circle')
  expect(svg).toContain('<polygon')
  expect(svg).toContain('继续')
  expect(svg).toContain('下一步')
  expect(svg).toContain('marker-end')
  expect(svg).toContain('<polyline')
})
test('all connector labels are painted above crossing strokes', () => {
  const svg = staticSvg(flow())
  expect(svg.indexOf('继续')).toBeGreaterThan(svg.lastIndexOf('<polyline'))
})

test('control characters and broken surrogate pairs cannot invalidate an SVG preview', () => {
  const chart = flow()
  chart.nodes[0].text = '前\u0001\ud800后'
  const { src } = diagramAttrs(chart)
  const svg = decodeURIComponent(src.split(',')[1])
  expect(svg).not.toContain('\u0001')
  expect(svg).toContain('前')
  expect(svg).toContain('后')
})
