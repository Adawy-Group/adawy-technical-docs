import data from './system-map.json'

/*
 * Types over the system map's data. The data itself is JSON so that
 * scripts/check-links.mjs can read it with fs and fail the build when a
 * repository page has no node, a node links to a missing page, or an edge
 * names a missing node.
 */

export type World = 'group' | 'client' | 'internal' | 'infra'
export type EdgeKind = 'contains' | 'uses' | 'deploys' | 'serves' | 'publishes'

export type MapLane = { id: string; label: string; hint: string }

export type MapNode = {
  id: string
  label: string
  lane: string
  world: World
  summary: string
  page?: string
  status?: 'planned'
  /** The node this one folds into while the map shows the top level. */
  parent?: string
}

export type MapEdge = { from: string; to: string; kind: EdgeKind; status?: 'planned' }

export type SystemMapData = { lanes: MapLane[]; nodes: MapNode[]; edges: MapEdge[] }

export const systemMap = data as SystemMapData
