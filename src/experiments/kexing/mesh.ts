import earcut from 'earcut'
import { boundsOf, centerOf, inRing, overlaps, ringArea, segmentDistance } from './data'
import type { Bounds, Campus, Point, Position } from './data'

export type Material = readonly [number, number, number, number, number, number, number]
export type Layer = 'site' | 'shell' | 'roof' | 'structure' | 'details' | 'fine' | 'glass'

export interface ModelPart {
  id: string
  type: string
  first: number
  count: number
}

export function material(color: number, style = 0, roughness = .76, metallic = 0, emissive = 0): Material {
  return [(color >> 16) / 255, (color >> 8 & 255) / 255, (color & 255) / 255, style, roughness, metallic, emissive]
}

export const rectangle = ([x1, z1, x2, z2]: Bounds): Point[] => [[x1, z1], [x2, z1], [x2, z2], [x1, z2]]
export const vertexFloats = 13

export class Mesh {
  private vertices: number[] = []

  vertex([x, y, z]: Position, [nx, ny, nz]: Position, surface: Material) {
    this.vertices.push(x, y, z, nx, ny, nz, ...surface)
  }

  quad(a: Position, b: Position, c: Position, d: Position, normal: Position, surface: Material) {
    this.vertex(a, normal, surface); this.vertex(b, normal, surface); this.vertex(c, normal, surface)
    this.vertex(a, normal, surface); this.vertex(c, normal, surface); this.vertex(d, normal, surface)
  }

  flat(ring: readonly Point[], y: number, surface: Material, normalY = 1) {
    for (const index of earcut(ring.flat())) {
      const [x, z] = ring[index]
      this.vertex([x, y, z], [0, normalY, 0], surface)
    }
  }

  line([ax, az]: Point, [bx, bz]: Point, y: number, width: number, surface: Material) {
    const length = Math.hypot(bx - ax, bz - az)
    if (!length) return
    const wx = (bz - az) * width / (2 * length)
    const wz = (ax - bx) * width / (2 * length)
    this.quad([ax - wx, y, az - wz], [bx - wx, y, bz - wz],
      [bx + wx, y, bz + wz], [ax + wx, y, az + wz], [0, 1, 0], surface)
  }

  outline(ring: readonly Point[], y: number, width: number, surface: Material) {
    ring.forEach((point, index) => this.line(point, ring[(index + 1) % ring.length], y, width, surface))
  }

  sides(ring: readonly Point[], bottom: number, top: number, surface: Material) {
    const winding = Math.sign(ringArea(ring))
    ring.forEach(([x, z], i) => {
      const [nx, nz] = ring[(i + 1) % ring.length]
      const length = Math.hypot(nx - x, nz - z)
      if (length) this.quad([x, bottom, z], [nx, bottom, nz], [nx, top, nz], [x, top, z],
        [(nz - z) / length * winding, 0, (x - nx) / length * winding], surface)
    })
  }

  box(bounds: Bounds, bottom: number, top: number, surface: Material) {
    const ring = rectangle(bounds)
    this.sides(ring, bottom, top, surface)
    this.flat(ring, top, surface)
    this.flat(ring, bottom, surface, -1)
  }

  packed() {
    return new Float32Array(this.vertices)
  }
}

export function volume(id: string, points: readonly Point[], base: number, top: number) {
  const bounds = boundsOf(points)
  return { id, points, bounds, base, top }
}

export type Volume = ReturnType<typeof volume>

export interface World {
  id: string
  bounds: Bounds
  focus: Position
  distance: number
  floor: number
  flyLimit: number
  sectionTop?: number
  spawn: Position
  walkSpeed: number
  volumes: readonly Volume[]
  obstacles: readonly Volume[]
  labels?: readonly { id: string; position: Position }[]
  detailPoints?: readonly Position[]
  layers: Partial<Record<Layer, () => Float32Array<ArrayBuffer>>>
  instances?: { build(): Float32Array<ArrayBuffer>; transforms: Float32Array<ArrayBuffer> }
  import?: {
    translation: Position
    chunks: readonly { id: string; vertices: Float32Array<ArrayBuffer>; parts: readonly ModelPart[] }[]
  }
}

export function collides(world: World, [x, y, z]: Position, radius: number, bodyHeight = 0) {
  if (!overlaps([x, z], world.bounds, -radius)) return true
  return world.obstacles.some(thing => {
    if (y + radius < thing.base || y - bodyHeight - radius > thing.top || !overlaps([x, z], thing.bounds, radius)) return false
    return inRing([x, z], thing.points) || thing.points.some((point, index) =>
      segmentDistance([x, z], point, thing.points[(index + 1) % thing.points.length]) < radius)
  })
}

export function campusWorld(campus: Campus): World {
  const [cx, cz] = centerOf(campus.boundsCampus)
  const boundary = campus.boundary.points
  const volumes = campus.buildings.map(building => volume(building.id, building.points, building.base, building.top))
  const west = campus.boundsCampus[0]
  const site = () => {
    const mesh = new Mesh()
    const [x1, z1, x2, z2] = campus.bounds
    mesh.flat(rectangle([x1, z1, x2, z2]), -.08, material(0x26332e, 3))
    mesh.outline(rectangle([x1, z1, x2, z2]), -.06, .7, material(0x5e7766, 0, .9, 0, .12))
    mesh.flat(boundary.slice(0, -1), -.04, material(0x434b37, 3))
    mesh.outline(boundary, .07, .85, material(0xc6d98e, 0, .9, 0, .22))
    for (const feature of campus.ground) {
      if (feature.kind === 'road') {
        const [start, end] = feature.points
        mesh.line(start, end, -.005, feature.width + .85, material(0x5a6557))
        mesh.line(start, end, .005, feature.width, material(feature.width > 4 ? 0x353e3c : 0x626b57))
        if (feature.width > 6) mesh.line(start, end, .018, .20, material(0x7f8971))
      } else {
        mesh.flat(feature.points, -.02, material(feature.kind === 'water' ? 0x408b8d : feature.kind === 'parking' ? 0x616658 : 0x375b43))
      }
    }
    return mesh.packed()
  }
  return {
    id: 'campus', bounds: campus.bounds, focus: [cx, 48, cz], distance: 550, floor: 0, flyLimit: 290,
    spawn: [west - 9, 1.65, cz + 12], walkSpeed: 5, volumes, obstacles: volumes,
    labels: campus.named.map(building => {
      const [x, z] = centerOf(building.bounds)
      return { id: building.id, position: [x, building.top + 3.2, z] }
    }),
    layers: {
      site,
      shell: () => {
        const mesh = new Mesh()
        for (const building of campus.buildings) {
          const tower = building.height !== undefined && building.top > 100
          const shade = building.campus ? (tower ? 0x597c72 : 0x7f9071) : 0x53635c
          const style = building.campus ? 1 : 2
          mesh.sides(building.points, building.base, building.top, material(shade, style, .4, .34))
          mesh.flat(building.points, building.top, material(building.campus ? 0xb4bda0 : 0x7c8d80, 3))
        }
        return mesh.packed()
      },
      details: () => {
        const mesh = new Mesh()
        for (const building of campus.named) {
          mesh.outline(building.points, building.top + .052, .52, material(0xd6dda9, 0, .7, 0, .12))
        }
        return mesh.packed()
      },
    },
  }
}

export function pickVolume(things: readonly Volume[], origin: Position, direction: Position, visible: (point: Position) => boolean) {
  const [ox, oy, oz] = origin
  const [dx, dy, dz] = direction
  let distance = Infinity
  let picked = ''
  for (const thing of things) {
    const hit = (t: number) => {
      if (t > 0 && t < distance && visible([ox + t * dx, oy + t * dy, oz + t * dz])) {
        distance = t
        picked = thing.id
      }
    }
    const roof = (thing.top - oy) / dy
    if (inRing([ox + roof * dx, oz + roof * dz], thing.points)) hit(roof)
    thing.points.forEach(([ax, az], i) => {
      const [bx, bz] = thing.points[(i + 1) % thing.points.length]
      const ex = bx - ax, ez = bz - az
      const determinant = dx * ez - dz * ex
      if (Math.abs(determinant) < 1e-8) return
      const fx = ax - ox, fz = az - oz
      const t = (fx * ez - fz * ex) / determinant
      const along = (fx * dz - fz * dx) / determinant
      const y = oy + t * dy
      if (along >= 0 && along <= 1 && y >= thing.base && y <= thing.top) hit(t)
    })
  }
  return picked
}
