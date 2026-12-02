export type Point = readonly [number, number]
export type Position = readonly [number, number, number]
export type Bounds = readonly [number, number, number, number]
export type Accuracy = 'A' | 'B' | 'C' | 'D'
export type CameraMode = 'orbit' | 'walk' | 'follow' | 'fly' | 'section'
export type Axis = 'x' | 'y' | 'z'

interface Feature {
  id: string
  name?: string
  nameEn?: string
  points: readonly Point[]
}

interface MapBuilding extends Feature {
  kind: 'building'
  campus: boolean
  height?: number
  minHeight?: number
  levels?: number
  material?: string
}

type MapFeature = MapBuilding | (Feature & (
  { kind: 'road'; width: number; segment: number } | { kind: 'green' | 'water' | 'parking' }
))

interface CampusFile {
  schema: 1
  updated: string
  origin: Point
  bounds: Bounds
  boundary: Feature
  features: MapFeature[]
}

export const CAMPUS_SOURCE = 'https://www.kexingservice.com/Project/Detail/6939'
export const GOVERNMENT_SOURCE = 'https://www.sz.gov.cn/szzt2010/yhyshj/zdyq/nsq/content/post_10879394.html'
export const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright'
export const kexingPath = `${import.meta.env.BASE_URL}kexing/`

export function boundsOf(points: readonly Point[]) {
  return points.reduce<Bounds>(([minX, minZ, maxX, maxZ], [x, z]) =>
    [Math.min(minX, x), Math.min(minZ, z), Math.max(maxX, x), Math.max(maxZ, z)],
  [Infinity, Infinity, -Infinity, -Infinity])
}

export function centerOf([minX, minZ, maxX, maxZ]: Bounds): Point {
  return [(minX + maxX) / 2, (minZ + maxZ) / 2]
}

export function ringArea(points: readonly Point[]) {
  if (points.length < 3) return 0
  return points.reduce((area, [x, z], i) => {
    const [nx, nz] = points[(i + 1) % points.length]
    return area + x * nz - z * nx
  }, 0) * .5
}

export function inRing([x, z]: Point, points: readonly Point[]) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i]
    const [c, d] = points[j]
    if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) inside = !inside
  }
  return inside
}

export function segmentDistance([x, z]: Point, [ax, az]: Point, [bx, bz]: Point) {
  const dx = bx - ax
  const dz = bz - az
  const square = dx * dx + dz * dz
  const t = square ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / square)) : 0
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}

export function overlaps([x, z]: Point, [west, north, east, south]: Bounds, margin = 0) {
  return x >= west - margin && x <= east + margin && z >= north - margin && z <= south + margin
}

export function localWgs84([originLon, originLat]: Point) {
  const radians = Math.PI / 180
  const lat = originLat * radians
  const radius = 6378137
  const eccentricitySquared = .0066943799901413165
  const w = Math.sqrt(1 - eccentricitySquared * Math.sin(lat) ** 2)
  const east = radius / w * Math.cos(lat) * radians
  const north = radius * (1 - eccentricitySquared) / w ** 3 * radians
  return {
    project: ([lon, latitude]: Point): Point => [(lon - originLon) * east, (originLat - latitude) * north],
    unproject: ([x, z]: Point): Point => [originLon + x / east, originLat - z / north],
  }
}

export function prepareCampus(data: CampusFile) {
  const transform = localWgs84(data.origin)
  const features = data.features.map(feature => ({ ...feature, points: feature.points.map(transform.project) }))
  const buildings = features.flatMap(feature => feature.kind === 'building' ? [{
    ...feature,
    bounds: boundsOf(feature.points),
    area: Math.abs(ringArea(feature.points)),
    top: feature.height ?? (feature.levels ? feature.levels * 3.7 : 5),
    base: feature.minHeight ?? 0,
  }] : [])
  const boundary = { ...data.boundary, points: data.boundary.points.map(transform.project) }
  const [west, south, east, north] = data.bounds
  const bounds = boundsOf([transform.project([west, north]), transform.project([east, south])])
  return {
    ...data, ...transform, bounds, boundary, buildings,
    boundsCampus: boundsOf(boundary.points),
    named: buildings.filter(building => building.campus).sort((a, b) => (a.nameEn ?? '').localeCompare(b.nameEn ?? '')),
    ground: features.filter(feature => feature.kind !== 'building'),
  }
}

export type Campus = ReturnType<typeof prepareCampus>
export type Building = Campus['buildings'][number]

export async function loadCampus(signal: AbortSignal) {
  const response = await fetch(`${kexingPath}campus.json`, { signal })
  if (!response.ok) throw new Error(`Campus data HTTP ${response.status}`)
  const data: CampusFile = await response.json()
  if (data.schema !== 1 || data.boundary?.points.length < 3 || !data.features?.length) {
    throw new Error('Invalid campus data.')
  }
  return prepareCampus(data)
}
