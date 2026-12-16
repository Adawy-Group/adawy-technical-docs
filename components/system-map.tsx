'use client'

import Link from 'next/link'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { systemMap, type EdgeKind, type MapEdge, type MapNode, type World } from '../lib/system-map'

/*
 * The whole org on one screen: every repository, what it builds, where that
 * runs and what a visitor opens, with the lines between them.
 *
 * The boxes are HTML buttons in a grid of lanes, and the lines are an SVG
 * layer behind them drawn from the boxes' measured positions. Buttons give
 * focus, Enter and screen-reader names for free (a <button> inside an <svg>
 * renders as nothing), and measuring means the lines follow whatever layout
 * the CSS lands on instead of a second, hand-kept set of coordinates.
 *
 * Seeing a line is not the only way to learn a connection: the detail panel
 * lists every one as text, which is what a screen reader and a phone (where
 * the lanes stack and the lines are hidden) rely on.
 *
 * The data is lib/system-map.json; scripts/check-links.mjs fails the build
 * when a repository page has no node or a node or edge points at nothing.
 */

type Filter = 'all' | Exclude<World, 'infra'>

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'group', label: 'Group' },
  { id: 'client', label: 'Client' },
  { id: 'internal', label: 'Internal' }
]

const WORLD_LABEL: Record<World, string> = {
  group: 'Group',
  client: 'Client',
  internal: 'Internal',
  infra: 'Host or service'
}

// How an edge reads from each end: [from its source, from its target].
const VERB: Record<EdgeKind, [string, string]> = {
  contains: ['Contains', 'Part of'],
  uses: ['Uses', 'Used by'],
  deploys: ['Deploys to', 'Deployed from'],
  serves: ['Serves', 'Served by'],
  publishes: ['Commits to', 'Receives commits from']
}

const { lanes, nodes, edges } = systemMap
const byId = new Map(nodes.map((n) => [n.id, n]))
const laneIndex = new Map(lanes.map((l, i) => [l.id, i]))

function neighboursOf(id: string): MapNode[] {
  return edges.flatMap((e) => (e.from === id ? [byId.get(e.to)!] : e.to === id ? [byId.get(e.from)!] : []))
}

/*
 * Drill-down: the map opens at the top level, where a node with a `parent`
 * folds into it and its lines are redrawn from the parent. Showing fewer boxes
 * at once (C4's levels) is what makes the first look readable; panning a full
 * canvas would keep all of them on screen.
 */
function project(open: boolean): { rep: (id: string) => string; shown: MapEdge[] } {
  const rep = (id: string) => (open ? id : (byId.get(id)!.parent ?? id))
  const merged = new Map<string, MapEdge>()
  for (const e of edges) {
    const from = rep(e.from)
    const to = rep(e.to)
    if (from === to) continue
    const key = `${from}-${to}-${e.kind}`
    const seen = merged.get(key)
    // A folded line is planned only while every line folded into it is.
    if (!seen) merged.set(key, { ...e, from, to })
    else if (seen.status && !e.status) merged.set(key, { ...seen, status: undefined })
  }
  return { rep, shown: [...merged.values()] }
}

const hasChildren = new Set(nodes.flatMap((n) => (n.parent ? [n.parent] : [])))

function isVisible(node: MapNode, filter: Filter): boolean {
  if (filter === 'all' || node.world === filter) return true
  // A host or service stays while something of the chosen world still uses it.
  return node.world === 'infra' && neighboursOf(node.id).some((n) => n.world === filter)
}

type Box = { x: number; y: number; w: number; h: number }

function edgePath(a: Box, b: Box, from: string, to: string): string {
  const la = laneIndex.get(byId.get(from)!.lane)!
  const lb = laneIndex.get(byId.get(to)!.lane)!
  const ay = a.y + a.h / 2
  const by = b.y + b.h / 2
  if (la === lb) {
    // Same lane: bow out to the left so the line does not cross the boxes.
    const x = Math.min(a.x, b.x)
    const bow = 14 + Math.min(40, Math.abs(by - ay) * 0.12)
    return `M${x},${ay} C${x - bow},${ay} ${x - bow},${by} ${x},${by}`
  }
  const forward = la < lb
  const x1 = forward ? a.x + a.w : a.x
  const x2 = forward ? b.x : b.x + b.w
  const mid = (x1 + x2) / 2
  return `M${x1},${ay} C${mid},${ay} ${mid},${by} ${x2},${by}`
}

export function SystemMap() {
  const [filter, setFilter] = useState<Filter>('all')
  const [hover, setHover] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [boxes, setBoxes] = useState<{ size: [number, number]; at: Map<string, Box> } | null>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>())
  const panelRef = useRef<HTMLElement>(null)

  // On a phone the panel sits below every lane, out of sight of the box just
  // tapped, so bring it into view. On a wide screen it is already visible.
  const select = (id: string | null, { focus = false } = {}) => {
    setPinned(id)
    // Following a connection from the panel unmounts the link just pressed;
    // put keyboard focus on the box it led to rather than drop it to <body>.
    if (id && focus) requestAnimationFrame(() => nodeRefs.current.get(id)?.focus())
    if (!id || !matchMedia('(max-width: 639px)').matches) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }))
  }

  const projected = useMemo(() => project(open), [open])
  const visible = useMemo(
    () => new Set(nodes.filter((n) => isVisible(n, filter) && projected.rep(n.id) === n.id).map((n) => n.id)),
    [filter, projected]
  )
  const shownEdges = useMemo(
    () => projected.shown.filter((e) => visible.has(e.from) && visible.has(e.to)),
    [visible, projected]
  )
  const shownLanes = lanes.filter((l) => nodes.some((n) => n.lane === l.id && visible.has(n.id)))

  // A pinned node the filter hides would leave the panel describing nothing.
  const pin = pinned && visible.has(pinned) ? pinned : null
  const active = (hover && visible.has(hover) ? hover : null) ?? pin
  const lit = useMemo(() => {
    if (!active) return null
    return new Set([active, ...shownEdges.flatMap((e) => (e.from === active ? [e.to] : e.to === active ? [e.from] : []))])
  }, [active, shownEdges])

  useLayoutEffect(() => {
    const root = lanesRef.current
    if (!root) return
    const measure = () => {
      const origin = root.getBoundingClientRect()
      const at = new Map<string, Box>()
      for (const [id, el] of nodeRefs.current) {
        if (!el.offsetParent) continue // hidden by the filter
        const r = el.getBoundingClientRect()
        at.set(id, { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height })
      }
      setBoxes({ size: [origin.width, origin.height], at })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [visible])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setPinned(null)
      setHover(null)
    }
  }

  const shown = pin ?? (hover && visible.has(hover) ? hover : null)
  const detail = shown ? byId.get(shown) : undefined

  return (
    <figure className="adawy-map" data-active={active ? '' : undefined} onKeyDown={onKeyDown}>
      <div className="adawy-map-bar">
        <div className="adawy-map-filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="adawy-map-chip"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
          <button
            type="button"
            className="adawy-map-chip"
            aria-pressed={open}
            onClick={() => setOpen((o) => !o)}
          >
            Inside adawy-platform
          </button>
        </div>
        <ul className="adawy-map-legend" aria-label="Key">
          {(['group', 'client', 'internal', 'infra'] as const).map((w) => (
            <li key={w} data-world={w}>
              <span className="adawy-map-dot" aria-hidden="true" />
              {WORLD_LABEL[w]}
            </li>
          ))}
          <li data-planned="">
            <span className="adawy-map-dot" aria-hidden="true" />
            Planned
          </li>
        </ul>
      </div>

      <div
        className="adawy-map-lanes"
        ref={lanesRef}
        style={{ '--lanes': shownLanes.length } as CSSProperties}
      >
        {boxes && (
          <svg
            className="adawy-map-edges"
            width={boxes.size[0]}
            height={boxes.size[1]}
            viewBox={`0 0 ${boxes.size[0]} ${boxes.size[1]}`}
            aria-hidden="true"
          >
            {shownEdges.map((e: MapEdge) => {
              const a = boxes.at.get(e.from)
              const b = boxes.at.get(e.to)
              if (!a || !b) return null
              const on = active !== null && (e.from === active || e.to === active)
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={edgePath(a, b, e.from, e.to)}
                  data-on={on ? '' : undefined}
                  data-planned={e.status === 'planned' ? '' : undefined}
                />
              )
            })}
          </svg>
        )}

        {shownLanes.map((lane) => (
          <section key={lane.id} className="adawy-map-lane" aria-labelledby={`map-lane-${lane.id}`}>
            <h3 id={`map-lane-${lane.id}`} className="adawy-map-lane-title">
              {lane.label}
              <span className="adawy-map-lane-hint">{lane.hint}</span>
            </h3>
            <ul>
              {nodes
                .filter((n) => n.lane === lane.id)
                .map((n) => (
                  <li key={n.id} hidden={!visible.has(n.id)}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) nodeRefs.current.set(n.id, el)
                        else nodeRefs.current.delete(n.id)
                      }}
                      className="adawy-map-node"
                      data-world={n.world}
                      data-planned={n.status === 'planned' ? '' : undefined}
                      data-dim={lit && !lit.has(n.id) ? '' : undefined}
                      aria-pressed={pin === n.id}
                      onPointerEnter={() => setHover(n.id)}
                      onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                      onFocus={() => setHover(n.id)}
                      onBlur={() => setHover((h) => (h === n.id ? null : h))}
                      onClick={() => select(pin === n.id ? null : n.id)}
                    >
                      <span className="adawy-map-dot" aria-hidden="true" />
                      {n.label}
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Announce only a selection: the panel also follows hover and focus,
          and reading a full summary for every box tabbed past talks over the
          box names themselves. */}
      <p className="adawy-map-sr" aria-live="polite">
        {pin ? `${byId.get(pin)!.label} selected. Its details follow the map.` : ''}
      </p>
      <figcaption className="adawy-map-panel" ref={panelRef}>
        {detail ? (
          <Detail
            node={detail}
            links={shownEdges}
            onSelect={(id) => select(id, { focus: true })}
            onOpen={
              hasChildren.has(detail.id) && !open
                ? () => {
                    setOpen(true)
                    // The button unmounts once open; keep focus on the box it opened.
                    requestAnimationFrame(() => nodeRefs.current.get(detail.id)?.focus())
                  }
                : undefined
            }
          />
        ) : (
          <p className="adawy-map-empty">
            Point at a box to light up what it connects to, or select it to keep it here. Esc clears.
          </p>
        )}
      </figcaption>
    </figure>
  )
}

function Detail({
  node,
  links: shown,
  onSelect,
  onOpen
}: {
  node: MapNode
  links: MapEdge[]
  onSelect: (id: string) => void
  onOpen?: () => void
}) {
  const links = shown.flatMap((e) => {
    const other = e.from === node.id ? e.to : e.to === node.id ? e.from : null
    if (!other) return []
    return [{ verb: VERB[e.kind][e.from === node.id ? 0 : 1], other: byId.get(other)!, planned: e.status === 'planned' }]
  })

  return (
    <>
      <p className="adawy-map-detail-head">
        <strong>{node.label}</strong>
        <span className="adawy-map-tag" data-world={node.world}>
          {WORLD_LABEL[node.world]}
          {node.status === 'planned' ? ' · planned' : ''}
        </span>
      </p>
      <p className="adawy-map-summary">{node.summary}</p>
      {links.length > 0 && (
        <ul className="adawy-map-links" aria-label={`${node.label} connects to`}>
          {links.map((l) => (
            <li key={`${l.verb}-${l.other.id}`}>
              {l.verb}{' '}
              <button type="button" className="adawy-map-jump" onClick={() => onSelect(l.other.id)}>
                {l.other.label}
              </button>
              {l.planned ? <span className="adawy-map-muted"> (planned)</span> : null}
            </li>
          ))}
        </ul>
      )}
      <div className="adawy-map-actions">
        {onOpen && (
          <button type="button" className="adawy-map-more" onClick={onOpen}>
            Show what is inside {node.label}
          </button>
        )}
        {node.page && (
          <Link className="adawy-map-more" href={node.page}>
            Read about {node.label}
          </Link>
        )}
      </div>
    </>
  )
}
