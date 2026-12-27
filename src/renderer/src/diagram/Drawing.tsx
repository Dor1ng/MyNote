import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { layout, type Diagram, type Edge, type Box, type Scene } from './model'

function boundary(n: Box, dx: number, dy: number) {
  const x = Math.abs(dx) * 2 / n.w, y = Math.abs(dy) * 2 / n.h
  const div = n.shape === 'diamond' ? x + y : n.shape === 'circle' ? Math.hypot(x, y) : Math.max(x, y)
  return [n.x + dx / (div || 1), n.y + dy / (div || 1)]
}

function route(a: Box, b: Box, edge: Edge, model: Diagram) {
  const dx = b.x - a.x, dy = b.y - a.y
  if (edge.kind === 'arrow') return [boundary(a, dx, dy), boundary(b, -dx, -dy)]
  const horizontal = model.kind === 'mind' ? model.direction === 'right' :
    Math.abs(dx) - (a.w + b.w)/2 > Math.abs(dy) - (a.h + b.h)/2 + 42
  const [x1, y1] = boundary(a, horizontal ? dx : 0, horizontal ? 0 : dy)
  const [x2, y2] = boundary(b, horizontal ? -dx : 0, horizontal ? 0 : -dy)
  const x = (x1 + x2) / 2, y = (y1 + y2) / 2
  return horizontal ? [[x1,y1],[x,y1],[x,y2],[x2,y2]] : [[x1,y1],[x1,y],[x2,y],[x2,y2]]
}

function Shape({ node }: { node: Box }) {
  const { shape, w, h } = node
  if (shape === 'circle') return <circle r={w / 2} />
  if (shape === 'diamond') return <polygon points={`0,${-h/2} ${w/2},0 0,${h/2} ${-w/2},0`} />
  return <rect x={-w/2} y={-h/2} width={w} height={h} rx={shape === 'terminal' ? Math.min(32, h/2) : 8} />
}

export function Drawing({ model, scene, selected, target, interactive = false }: {
  model: Diagram; scene: Scene; selected?: string; target?: string; interactive?: boolean
}) {
  const nodes = new Map(scene.nodes.map(n => [n.id, n]))
  const flow = model.kind === 'flow'
  const lines = scene.edges.map(edge => {
    const points = route(nodes.get(edge.from)!, nodes.get(edge.to)!, edge, model)
    const [x1,y1] = points[0], [x2,y2] = points.at(-1)!
    const line = points.map(p => p.join(',')).join(' ')
    return { edge, line, x: (x1+x2)/2, y: (y1+y2)/2 }
  })
  return <g fontFamily="Microsoft YaHei, sans-serif" textAnchor="middle" dominantBaseline="central">
    {lines.map(({ edge: e, line }, i) => {
      const id = 'arrow-' + i
      return <g key={e.id} data-item={interactive && flow ? e.id : undefined} stroke={e.color} fill="none">
        {flow && <defs><marker id={id} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0 0 L7 3.5 L0 7 Z" fill={e.color} stroke="none" />
        </marker></defs>}
        <polyline points={line} strokeWidth={selected === e.id ? 4 : 2} strokeLinejoin="round"
          markerEnd={flow ? 'url(#' + id + ')' : undefined} />
        {interactive && flow && <polyline points={line} stroke="transparent" strokeWidth={16} />}
      </g>
    })}
    {lines.map(({ edge: e, x, y }) => e.text && <text key={e.id} x={x} y={y} fill={e.color} fontSize="14"
      data-item={interactive ? e.id : undefined} stroke="white" strokeWidth="6" strokeLinejoin="round"
      paintOrder="stroke">{e.text}</text>)}
    {scene.nodes.map(n => <g key={n.id} transform={`translate(${n.x} ${n.y})`}
      data-item={interactive ? n.id : undefined}>
      {(selected === n.id || target === n.id) && <rect x={-n.w/2-6} y={-n.h/2-6} width={n.w+12} height={n.h+12}
        rx={11} fill="none" stroke={target === n.id ? '#008459' : '#0878dd'} strokeWidth={2} strokeDasharray="5 3" />}
      <g fill={n.fill} stroke={n.color} strokeWidth={2}><Shape node={n} /></g>
      {n.lines.map((line, i) => <text key={i} fill={n.ink} fontSize={n.fontSize}
        y={(i-(n.lines.length-1)/2)*(n.fontSize+5)}>{line}</text>)}
      {n.noteId && <text x={n.w/2-4} y={-n.h/2+2} fontSize={19} stroke="#ffffff" strokeWidth="3"
        paintOrder="stroke" fill="#1565b0">↗</text>}
      {n.folded && model.nodes.some(c => c.parent === n.id) &&
        <text x={n.w/2+10} fill="#165a95" fontSize="22">⊕</text>}
    </g>)}
  </g>
}

export function staticSvg(model: Diagram) {
  const scene = layout(model)
  const { left, top, width, height } = scene
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={width} height={height}
    viewBox={[left,top,width,height].join(' ')}>
    <rect x={left} y={top} width={width} height={height} fill="white" />
    <Drawing model={model} scene={scene} />
  </svg>).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '�')
}

export function diagramAttrs(model: Diagram) {
  return { model, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(staticSvg(model)) }
}
