import type { Position } from './data'
import { modelStride } from './models'
import type { Aabb, ImportedWorld } from './models'

function rayBox(box: Aabb, origin: Position, direction: Position, limit: number) {
  let near = 0
  let far = limit
  for (let axis = 0; axis < 3; axis++) {
    if (direction[axis] === 0) {
      if (origin[axis] < box[0][axis] || origin[axis] > box[1][axis]) return false
    } else {
      const a = (box[0][axis] - origin[axis]) / direction[axis]
      const b = (box[1][axis] - origin[axis]) / direction[axis]
      near = Math.max(near, Math.min(a, b))
      far = Math.min(far, Math.max(a, b))
      if (near > far) return false
    }
  }
  return true
}

function rayTriangle(v: Float32Array, i: number, [x, y, z]: Position, [rx, ry, rz]: Position, doubleSided: boolean) {
  const ax = v[i], ay = v[i + 1], az = v[i + 2]
  const bx = v[i + modelStride] - ax, by = v[i + modelStride + 1] - ay, bz = v[i + modelStride + 2] - az
  const cx = v[i + 2 * modelStride] - ax, cy = v[i + 2 * modelStride + 1] - ay, cz = v[i + 2 * modelStride + 2] - az
  const px = ry * cz - rz * cy, py = rz * cx - rx * cz, pz = rx * cy - ry * cx
  const det = bx * px + by * py + bz * pz
  if ((doubleSided ? Math.abs(det) : det) < 1e-9) return Infinity
  const tx = x - ax, ty = y - ay, tz = z - az
  const u = (tx * px + ty * py + tz * pz) / det
  if (u < 0 || u > 1) return Infinity
  const qx = ty * bz - tz * by, qy = tz * bx - tx * bz, qz = tx * by - ty * bx
  const w = (rx * qx + ry * qy + rz * qz) / det
  if (w < 0 || u + w > 1) return Infinity
  return (cx * qx + cy * qy + cz * qz) / det
}

export function pickModel(
  world: ImportedWorld, origin: Position, direction: Position, hidden: ReadonlySet<string>,
  authored: boolean, furniture: boolean, cut?: { axis: number; offset: number },
) {
  const [x, y, z] = world.translation
  const local = [origin[0] - x, origin[1] - y, origin[2] - z] as const
  let nearest = Infinity
  let id = ''
  for (const chunk of world.chunks) {
    if (!rayBox(chunk.bounds, local, direction, nearest)) continue
    for (const part of chunk.parts) {
      if (hidden.has(part.id) || !furniture && part.type.startsWith('IfcFurniture') ||
          !rayBox(part.bounds, local, direction, nearest)) continue
      for (const range of part.ranges) {
        const surface = world.materials[authored ? range.material : 0]
        if (surface.alpha === 'BLEND' && !surface.color[3]) continue
        for (let vertex = range.first; vertex < range.first + range.count; vertex += 3) {
          const distance = rayTriangle(chunk.vertices, vertex * modelStride, local, direction, surface.doubleSided)
          if (distance > 0 && distance < nearest && (!cut || origin[cut.axis] + direction[cut.axis] * distance <= cut.offset)) {
            nearest = distance
            id = part.id
          }
        }
      }
    }
  }
  return id
}
