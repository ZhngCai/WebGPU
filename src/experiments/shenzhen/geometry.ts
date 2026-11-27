import earcut from 'earcut'
import type { Terrain } from './data'
import { decodeRings } from './data'
import { CITY_BBOX, project } from './projection'

export interface MeshData {
  vertices: Float32Array
  indices?: Uint32Array
  count: number
}

export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'pedestrian', 'footway', 'path', 'other']
const roadIndex = new Map(ROAD_CLASSES.map((name, index) => [name, index]))
const WATER_KINDS = ['ocean', 'river', 'lake', 'pond', 'dock', 'water']
const GREEN_KINDS = ['park', 'landuse', 'landcover']

export function roadClass(value: string) {
  return roadIndex.get(value) ?? roadIndex.get('other')!
}

function addTriangle(out: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], normal: [number, number, number], height: number, flags = 0) {
  for (const point of [a, b, c]) out.push(point[0], point[1], point[2], normal[0], normal[1], normal[2], height, flags)
}

const MATERIALS: [number, [number, number, number]][] = [
  [0, [.42, .66, .82]],
  [1, [.16, .27, .38]],
  [2, [.54, .59, .65]],
  [3, [.56, .55, .52]],
  [4, [.52, .29, .23]],
  [5, [.64, .60, .53]],
  [6, [.72, .71, .68]],
  [7, [.34, .38, .42]],
]

function materialFor(height: number, x: number, z: number) {
  const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1
  let material = 6
  if (height > 120) material = hash < .72 ? 0 : 1
  else if (height > 70) material = hash < .55 ? 2 : 0
  else if (height > 30) material = hash < .62 ? 3 : 6
  else if (height > 12) material = hash < .48 ? 4 : 3
  else material = hash < .40 ? 5 : 6
  return MATERIALS[material]
}

function addBuildingTriangle(out: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], normal: [number, number, number], height: number, flags: number, material: number, tint: [number, number, number]) {
  for (const point of [a, b, c]) {
    out.push(point[0], point[1], point[2], normal[0], normal[1], normal[2], height, flags, material, tint[0], tint[1], tint[2])
  }
}

function triangulate(rings: [number, number][][]) {
  const flat: number[] = []
  const holes: number[] = []
  for (const [index, ring] of rings.entries()) {
    if (index > 0) holes.push(flat.length / 2)
    for (const [x, z] of ring) flat.push(x, z)
  }
  if (flat.length < 6) return []
  return earcut(flat, holes, 2)
}

function addPolygon(out: number[], rings: [number, number][][], y: number | ((x: number, z: number) => number), normal: [number, number, number], kind: number) {
  const indices = triangulate(rings)
  if (!indices.length) return
  const points: [number, number, number][] = []
  for (const ring of rings) for (const [x, z] of ring) points.push([x, typeof y === 'number' ? y : y(x, z), z])
  for (let i = 0; i < indices.length; i += 3) {
    for (const vertex of [points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]]) {
      if (vertex) out.push(vertex[0], vertex[1], vertex[2], normal[0], normal[1], normal[2], kind, 0)
    }
  }
}

export function buildBuildings(
  list: [number, number, number, number[]][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  for (const [rawHeight, rawMin, flags, encoded] of list) {
    const rings = decodeRings(encoded, scale)
    if (!rings.length || rings[0].length < 3) continue
    const outer = rings[0]
    const height = rawHeight / 10
    const minHeight = rawMin / 10
    const [material, tint] = materialFor(height, origin[0] + outer[0][0], origin[1] + outer[0][1])
    let base = Infinity
    for (const [x, z] of outer) base = Math.min(base, terrain.heightAt(origin[0] + x, origin[1] + z))
    if (!Number.isFinite(base)) base = 0
    const bottom = base + minHeight
    const top = bottom + height
    for (let i = 0; i < outer.length; i++) {
      const [x1, z1] = outer[i]
      const [x2, z2] = outer[(i + 1) % outer.length]
      if (x1 === x2 && z1 === z2) continue
      const dx = x2 - x1
      const dz = z2 - z1
      const length = Math.hypot(dx, dz)
      if (length < .05) continue
      const nx = dz / length
      const nz = -dx / length
      const ax = origin[0] + x1
      const az = origin[1] + z1
      const bx = origin[0] + x2
      const bz = origin[1] + z2
      addBuildingTriangle(out, [ax, bottom, az], [ax, top, az], [bx, top, bz], [nx, 0, nz], height, flags, material, tint)
      addBuildingTriangle(out, [ax, bottom, az], [bx, top, bz], [bx, bottom, bz], [nx, 0, nz], height, flags, material, tint)
    }
    const roof = rings.map(ring => ring.map(([x, z]) => [origin[0] + x, origin[1] + z] as [number, number]))
    const indices = triangulate(roof)
    if (indices.length) {
      const points: [number, number, number][] = []
      for (const ring of roof) for (const [x, z] of ring) points.push([x, top, z])
      for (let i = 0; i < indices.length; i += 3) {
        addBuildingTriangle(out, points[indices[i]], points[indices[i + 1]], points[indices[i + 2]], [0, 1, 0], height, flags, material, tint)
      }
    }
  }
  return { vertices: Float32Array.from(out), count: out.length / 12 }
}

export function buildRoads(
  list: [string, number, number, number, ...number[]][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  for (const [klass, rawWidth, , count, ...coords] of list) {
    if (count < 2) continue
    const width = Math.max(.8, rawWidth / 10)
    const klassIndex = roadClass(klass)
    for (let i = 0; i < count - 1; i++) {
      const x1 = origin[0] + coords[i * 2] * scale
      const z1 = origin[1] + coords[i * 2 + 1] * scale
      const x2 = origin[0] + coords[i * 2 + 2] * scale
      const z2 = origin[1] + coords[i * 2 + 3] * scale
      const dx = x2 - x1
      const dz = z2 - z1
      const length = Math.hypot(dx, dz)
      if (length < .1) continue
      const nx = -dz / length * width * .5
      const nz = dx / length * width * .5
      const y1 = terrain.heightAt(x1, z1) + .35
      const y2 = terrain.heightAt(x2, z2) + .35
      const nx2 = -dz / length
      const nz2 = dx / length
      const a = [x1, y1, z1] as [number, number, number]
      const b = [x2, y2, z2] as [number, number, number]
      for (const [point, side] of [[a, 1], [a, -1], [b, 1], [b, 1], [a, -1], [b, -1]] as const) {
        out.push(point[0], point[1], point[2], nx2, nz2, side, width, klassIndex)
      }
    }
  }
  return { vertices: Float32Array.from(out), count: out.length / 8 }
}

export function buildFlatPolygons(
  list: [string, number[]][],
  origin: [number, number],
  terrain: Terrain,
  kindOf: (value: string) => number,
  yOf: (terrain: Terrain, x: number, z: number) => number,
  scale = .1,
) {
  const out: number[] = []
  for (const [kind, encoded] of list) {
    const rings = decodeRings(encoded, scale).map(ring => ring.map(([x, z]) => [origin[0] + x, origin[1] + z] as [number, number]))
    if (!rings.length) continue
    addPolygon(out, rings, (x, z) => yOf(terrain, x, z), [0, 1, 0], kindOf(kind))
  }
  return { vertices: Float32Array.from(out), count: out.length / 8 }
}

export function buildGreen(
  list: [string, string, number, number[]][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  for (const [layer, klass, , encoded] of list) {
    const rings = decodeRings(encoded, scale).map(ring => ring.map(([x, z]) => [origin[0] + x, origin[1] + z] as [number, number]))
    if (!rings.length) continue
    const kind = layer === 'park' ? 0 : layer === 'landuse' ? 1 : 2
    addPolygon(out, rings, (x, z) => terrain.heightAt(x, z) + .12, [0, 1, 0], kind)
  }
  return { vertices: Float32Array.from(out), count: out.length / 8 }
}

export function buildWater(
  list: [string, number[]][],
  origin: [number, number],
  scale = .1,
) {
  const out: number[] = []
  for (const [klass, encoded] of list) {
    const rings = decodeRings(encoded, scale).map(ring => ring.map(([x, z]) => [origin[0] + x, origin[1] + z] as [number, number]))
    if (!rings.length) continue
    const kind = WATER_KINDS.includes(klass) ? WATER_KINDS.indexOf(klass) : WATER_KINDS.length - 1
    addPolygon(out, rings, .22, [0, 1, 0], kind)
  }
  return { vertices: Float32Array.from(out), count: out.length / 8 }
}

export function buildTrees(
  list: [string, string, number, number[]][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  let total = 0
  for (const [, , , encoded] of list) {
    if (total >= 90) break
    const rings = decodeRings(encoded, scale).map(ring => ring.map(([x, z]) => [origin[0] + x, origin[1] + z] as [number, number]))
    if (!rings.length) continue
    const outer = rings[0]
    const xs = outer.map(point => point[0])
    const zs = outer.map(point => point[1])
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs)
    const step = Math.max(22, Math.sqrt((maxX - minX) * (maxZ - minZ) / 45))
    for (let x = minX + step * .5; x < maxX && total < 90; x += step) {
      for (let z = minZ + step * .5; z < maxZ && total < 90; z += step) {
        if (!pointInPolygon(x, z, rings)) continue
        const hash = Math.abs(Math.sin(x * .37 + z * .61) * 43758.5453) % 1
        out.push(x, terrain.heightAt(x, z) + 1, z, 5 + hash * 5, Math.floor(hash * 3))
        total++
      }
    }
  }
  return { vertices: Float32Array.from(out), count: total }
}

function pointInPolygon(x: number, z: number, rings: [number, number][][]) {
  let inside = false
  const ring = rings[0]
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]
    const [xj, zj] = ring[j]
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside
  }
  if (!inside) return false
  for (const hole of rings.slice(1)) {
    let inHole = false
    for (let i = 0, j = hole.length - 1; i < hole.length; j = i++) {
      const [xi, zi] = hole[i]
      const [xj, zj] = hole[j]
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inHole = !inHole
    }
    if (inHole) return false
  }
  return true
}

export function buildLines(
  list: [number, number, ...number[]][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  for (const [level, count, ...coords] of list) {
    for (let i = 0; i < count - 1; i++) {
      const x1 = origin[0] + coords[i * 2] * scale
      const z1 = origin[1] + coords[i * 2 + 1] * scale
      const x2 = origin[0] + coords[i * 2 + 2] * scale
      const z2 = origin[1] + coords[i * 2 + 3] * scale
      out.push(x1, terrain.heightAt(x1, z1) + .65, z1, level, x2, terrain.heightAt(x2, z2) + .65, z2, level)
    }
  }
  return { vertices: Float32Array.from(out), count: out.length / 4 }
}

export function buildPois(
  list: [number, number, number, number, number, number, number][],
  origin: [number, number],
  terrain: Terrain,
  scale = .1,
) {
  const out: number[] = []
  for (const [cat, , , , x, z, rank] of [...list].sort((a, b) => a[6] - b[6])) {
    const wx = origin[0] + x * scale
    const wz = origin[1] + z * scale
    out.push(wx, terrain.heightAt(wx, wz) + 1.2, wz, cat, rank)
  }
  return { vertices: Float32Array.from(out), count: out.length / 5 }
}

export function buildClusters(list: [number, number, string, number][], terrain: Terrain, categoryIndex: Map<string, number>) {
  const out: number[] = []
  const selected = list
    .filter(([, , , count]) => count >= 30)
    .sort((a, b) => b[3] - a[3])
    .slice(0, 60)
  for (const [x, z, category, count] of selected) {
    out.push(x, terrain.heightAt(x, z) + 1, z, 8 + (categoryIndex.get(category) ?? 0), count)
  }
  return { vertices: Float32Array.from(out), count: out.length / 5 }
}

export function buildTerrainMesh(terrain: Terrain) {
  const { width, height, bounds } = terrain.data
  const vertices = new Float32Array(width * height * 6)
  const indices = new Uint32Array((width - 1) * (height - 1) * 6)
  const xz = (ix: number, iy: number) => {
    const lon = bounds[0] + (bounds[2] - bounds[0]) * ix / (width - 1)
    const lat = bounds[3] - (bounds[3] - bounds[1]) * iy / (height - 1)
    return project(lon, lat)
  }
  for (let iy = 0; iy < height; iy++) {
    for (let ix = 0; ix < width; ix++) {
      const [x, z] = xz(ix, iy)
      const y = terrain.heightAt(x, z)
      const [xl, zl] = xz(Math.max(0, ix - 1), iy)
      const [xr, zr] = xz(Math.min(width - 1, ix + 1), iy)
      const [xu, zu] = xz(ix, Math.max(0, iy - 1))
      const [xd, zd] = xz(ix, Math.min(height - 1, iy + 1))
      const hl = terrain.heightAt(xl, zl)
      const hr = terrain.heightAt(xr, zr)
      const hu = terrain.heightAt(xu, zu)
      const hd = terrain.heightAt(xd, zd)
      const nx = hl - hr
      const nz = hu - hd
      const ny = Math.max(.05, Math.hypot(nx, nz) * .35)
      const length = Math.hypot(nx, ny, nz) || 1
      const offset = (iy * width + ix) * 6
      vertices[offset] = x
      vertices[offset + 1] = y
      vertices[offset + 2] = z
      vertices[offset + 3] = nx / length
      vertices[offset + 4] = ny / length
      vertices[offset + 5] = nz / length
    }
  }
  let index = 0
  for (let iy = 0; iy < height - 1; iy++) {
    for (let ix = 0; ix < width - 1; ix++) {
      const a = iy * width + ix
      const b = a + 1
      const c = a + width
      const d = c + 1
      indices[index++] = a
      indices[index++] = c
      indices[index++] = b
      indices[index++] = b
      indices[index++] = c
      indices[index++] = d
    }
  }
  return { vertices, indices, count: indices.length }
}

export function buildBuildingOutline(rings: [number, number][][], origin: [number, number], terrain: Terrain, top: number) {
  const out: number[] = []
  const outer = rings[0]
  for (let i = 0; i < outer.length; i++) {
    const [x1, z1] = outer[i]
    const [x2, z2] = outer[(i + 1) % outer.length]
    const ax = origin[0] + x1
    const az = origin[1] + z1
    const bx = origin[0] + x2
    const bz = origin[1] + z2
    const base = terrain.heightAt(ax, az) + .2
    out.push(ax, base, az, 9, bx, base, bz, 9)
    out.push(ax, top + .5, az, 9, bx, top + .5, bz, 9)
    out.push(ax, base, az, 9, ax, top + .5, az, 9)
  }
  return { vertices: Float32Array.from(out), count: out.length / 4 }
}

export function buildCircleOutline(x: number, y: number, z: number, radius: number, level = 9) {
  const out: number[] = []
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2
    const b = (i + 1) / 24 * Math.PI * 2
    out.push(x + Math.cos(a) * radius, y, z + Math.sin(a) * radius, level, x + Math.cos(b) * radius, y, z + Math.sin(b) * radius, level)
  }
  return { vertices: Float32Array.from(out), count: out.length / 4 }
}

export function greenKind(layer: string) {
  return GREEN_KINDS.indexOf(layer)
}

export function boundsCenter(bounds: [number, number, number, number]) {
  return project((bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2)
}

export const CITY_CENTER = project((CITY_BBOX[0] + CITY_BBOX[2]) / 2, (CITY_BBOX[1] + CITY_BBOX[3]) / 2)
