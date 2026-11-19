import { vec3 } from 'gl-matrix'
import raw from './molecules.json?raw'

export const symbols = ['H', 'C', 'N', 'O', 'P', 'S']
export const vdw = [1.20, 1.70, 1.55, 1.52, 1.80, 1.80]
const pigments = [[.85, .91, 1], [.35, .53, .60], [.33, .52, 1], [.99, .32, .30], [1, .58, .25], [.98, .83, .30]]

export interface Molecule {
  name: string
  formula: string
  description: string
  source: string
  atoms: [string, number, number, number][]
  bonds: [number, number, number][]
  ribbons: [number, number][][]
}

export const molecules: Molecule[] = JSON.parse(raw)

export function prepareMolecule(molecule: Molecule) {
  const center = vec3.create()
  const positions = molecule.atoms.map(([, x, y, z]) => {
    const point = vec3.fromValues(x, y, z)
    vec3.add(center, center, point)
    return point
  })
  vec3.scale(center, center, 1 / positions.length)
  let extent = 0
  for (const position of positions) {
    vec3.sub(position, position, center)
    extent = Math.max(extent, vec3.length(position))
  }
  const unit = 1.53 / (extent + (positions.length < 30 ? .52 : .2))
  const elements = molecule.atoms.map(([symbol]) => symbols.indexOf(symbol))
  const atoms = new Float32Array(positions.length * 8)
  for (const [i, position] of positions.entries()) {
    const e = elements[i]
    vec3.scale(position, position, unit)
    atoms.set(position, i * 8)
    atoms[i * 8 + 3] = vdw[e] * unit
    atoms.set(pigments[e], i * 8 + 4)
    atoms[i * 8 + 7] = e
  }

  const bonds: number[] = []
  for (const [i, [a, b, order]] of molecule.bonds.entries()) {
    const lanes = Math.ceil(order)
    for (let lane = 0; lane < lanes; lane++) bonds.push(a, b, (lane - (lanes - 1) * .5) * 2, i)
  }

  const ribbons: number[] = []
  const ribbonColors = [[.27, .56, .61], [.95, .44, .30], [.97, .78, .36], [.35, .72, .98], [.85, .40, .78]]
  const forward = vec3.fromValues(0.1, 0.64, 0.76)
  for (const [chain, path] of molecule.ribbons.entries()) {
    const strips = []
    for (let index = 0; index < path.length - 1; index++) {
      const [i, kind] = path[index]
      const next = path[index + 1][0]
      const p0 = positions[path[Math.max(index - 1, 0)][0]]
      const p1 = positions[i]
      const p2 = positions[next]
      const p3 = positions[path[Math.min(index + 2, path.length - 1)][0]]
      const tangent = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), p2, p1))
      const width = kind === 0 ? .19 : kind === 2 ? .95 : kind === 3 ? .68 : .88
      const axis = Math.abs(vec3.dot(tangent, forward)) > .97 ? vec3.fromValues(1, 0, 0) : forward
      const side = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), tangent, axis))
      if (strips.length && vec3.dot(side, strips.at(-1)!.side) < 0) vec3.negate(side, side)
      const color = ribbonColors[kind === 3 ? kind + chain % 2 : kind]
      const samples = index === path.length - 2 ? 6 : 5
      const incoming = vec3.scale(vec3.create(), vec3.sub(vec3.create(), p2, p0), .5)
      const outgoing = vec3.scale(vec3.create(), vec3.sub(vec3.create(), p3, p1), .5)
      for (let j = 0; j < samples; j++) {
        const t = j / 5
        const curve = vec3.hermite(vec3.create(), p1, incoming, outgoing, p2, t)
        const nextCurve = vec3.hermite(vec3.create(), p1, incoming, outgoing, p2, t + .001)
        const along = vec3.normalize(nextCurve, vec3.sub(nextCurve, nextCurve, curve))
        const normal = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), side, along))
        const wing = kind === 2 && path[index + 1][1] !== 2 ? width * (1.65 - t * 1.50) : width
        const left = vec3.scaleAndAdd(vec3.create(), curve, side, wing * unit)
        const right = vec3.scaleAndAdd(vec3.create(), curve, side, -wing * unit)
        strips.push({ left: [...left, ...normal, ...color], right: [...right, ...normal, ...color], side })
      }
    }
    for (let i = 1; i < strips.length; i++) {
      const a = strips[i - 1]
      const b = strips[i]
      ribbons.push(...a.left, ...a.right, ...b.left, ...b.left, ...a.right, ...b.right)
    }
  }
  return { molecule, unit, atoms, positions, elements, bonds: new Float32Array(bonds), ribbons: new Float32Array(ribbons) }
}
