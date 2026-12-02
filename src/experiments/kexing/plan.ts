import type { Bounds, Point, Position } from './data'

export type RoomType = 'corridor' | 'studio' | 'meeting' | 'lounge' | 'workshop'

export interface Space {
  id: string
  name?: string
  type?: RoomType
  boundary: readonly Point[]
  elevation?: number
  height?: number
  entry?: { position: Position; bearing: number }
}

export interface Opening {
  id: string
  type: 'door' | 'window'
  from: number
  to: number
  bottom: number
  top: number
  connects?: readonly [string, string]
}

export interface Wall {
  id: string
  axis: 'x' | 'z'
  at: number
  from: number
  to: number
  thickness: number
  exterior?: boolean
  openings?: readonly Opening[]
}

export interface FloorPlan {
  id: string
  name?: string
  elevation: number
  height?: number
  bounds: Bounds
  spaces: readonly Space[]
  walls?: readonly Wall[]
  features?: readonly {
    id: string
    type: 'wall' | 'door' | 'window' | 'stair' | 'lift'
    boundary: readonly Point[]
  }[]
}

export function wallPoint(wall: Wall, along: number): Point {
  return wall.axis === 'x' ? [along, wall.at] : [wall.at, along]
}

export function wallBounds(wall: Wall, from: number, to: number, thickness = wall.thickness): Bounds {
  const half = thickness / 2
  return wall.axis === 'x' ? [from, wall.at - half, to, wall.at + half] : [wall.at - half, from, wall.at + half, to]
}

export function solidSections(wall: Wall, height: number) {
  const parts: { bounds: Bounds; bottom: number; top: number }[] = []
  let start = wall.from
  for (const opening of wall.openings ?? []) {
    if (opening.from > start) parts.push({ bounds: wallBounds(wall, start, opening.from), bottom: 0, top: height })
    const bounds = wallBounds(wall, opening.from, opening.to)
    if (opening.bottom > 0) parts.push({ bounds, bottom: 0, top: opening.bottom })
    if (opening.top < height) parts.push({ bounds, bottom: opening.top, top: height })
    start = opening.to
  }
  if (start < wall.to) parts.push({ bounds: wallBounds(wall, start, wall.to), bottom: 0, top: height })
  return parts
}
