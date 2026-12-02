import type { Bounds, Position } from './data'
import { material, Mesh, rectangle, volume } from './mesh'
import type { Material, World } from './mesh'
import { solidSections, wallBounds } from './plan'
import type { FloorPlan, Opening, Wall } from './plan'

export const demoVersion = '2026-12-02'
const footprint = [-12, -8, 12, 8] as const
const outside = [-19, -14, 19, 18] as const
const ceiling = 3.35
const eyeLevel = 1.65

function door(id: string, from: number, to: number, connects: Opening['connects']): Opening {
  return { id, type: 'door', from, to, bottom: 0, top: 2.27, connects }
}

function window(id: string, from: number, to: number): Opening {
  return { id, type: 'window', from, to, bottom: .92, top: 2.64 }
}

const walls: Wall[] = [
  { id: 'west', axis: 'z', at: -12, from: -8, to: 8, thickness: .22, exterior: true,
    openings: [window('W01', -6.8, -2.4), window('W02', 2.4, 6.8)] },
  { id: 'east', axis: 'z', at: 12, from: -8, to: 8, thickness: .22, exterior: true,
    openings: [window('W03', -6.8, -2.4), window('W04', 2.4, 6.8)] },
  { id: 'north', axis: 'x', at: -8, from: -11.89, to: 11.89, thickness: .22, exterior: true,
    openings: [window('W05', -10.1, -4.1), window('W06', 4.1, 10.1)] },
  { id: 'south', axis: 'x', at: 8, from: -11.89, to: 11.89, thickness: .22, exterior: true,
    openings: [window('W07', -10.1, -4.1), door('D01', -1.12, 1.12, ['outside', 'D00-C']), window('W08', 4.1, 10.1)] },
  { id: 'hall-west', axis: 'z', at: -1.72, from: -7.89, to: 7.89, thickness: .18,
    openings: [door('D02', -4.94, -3.48, ['D00-C', 'D101']), door('D03', 3.42, 4.88, ['D00-C', 'D103'])] },
  { id: 'hall-east', axis: 'z', at: 1.72, from: -7.89, to: 7.89, thickness: .18,
    openings: [door('D04', -4.94, -3.48, ['D00-C', 'D102']), door('D05', 3.42, 4.88, ['D00-C', 'D104'])] },
  { id: 'west-partition', axis: 'x', at: 0, from: -11.89, to: -1.81, thickness: .18 },
  { id: 'east-partition', axis: 'x', at: 0, from: 1.81, to: 11.89, thickness: .18 },
]

export const demoFloor: FloorPlan = {
  id: 'D00', elevation: 0, height: ceiling, bounds: footprint, walls,
  spaces: [
    { id: 'D00-C', type: 'corridor', boundary: rectangle([-1.63, -7.89, 1.63, 7.89]), height: ceiling,
      entry: { position: [0, eyeLevel, 5.7], bearing: Math.PI } },
    { id: 'D101', type: 'studio', boundary: rectangle([-11.89, -7.89, -1.81, -.09]), height: ceiling,
      entry: { position: [-2.45, eyeLevel, -4.21], bearing: -Math.PI / 2 } },
    { id: 'D102', type: 'meeting', boundary: rectangle([1.81, -7.89, 11.89, -.09]), height: ceiling,
      entry: { position: [2.45, eyeLevel, -4.21], bearing: Math.PI / 2 } },
    { id: 'D103', type: 'lounge', boundary: rectangle([-11.89, .09, -1.81, 7.89]), height: ceiling,
      entry: { position: [-2.45, eyeLevel, 4.15], bearing: -Math.PI / 2 } },
    { id: 'D104', type: 'workshop', boundary: rectangle([1.81, .09, 11.89, 7.89]), height: ceiling,
      entry: { position: [2.45, eyeLevel, 4.15], bearing: Math.PI / 2 } },
  ],
}

const roomTints = [0xb6ab88, 0x8ea2a0, 0x837f77, 0xb59b73, 0x80938c]
const wallMaterial = material(0xacae9e, 0, .72)
const wood = material(0x9d6d40, 4, .76)
const metal = material(0x526968, 0, .39, .55)
const glass = material(0x7da9b8, 5, .20, .20)
const trim = material(0x485d51, 0, .47, .3)
const light = material(0xffdf93, 0, .4, 0, .6)

export function demoWorld(): World {
  const solids = walls.flatMap(wall => solidSections(wall, ceiling).map((piece, index) =>
    volume(`${wall.id}-${index}`, rectangle(piece.bounds), piece.bottom, piece.top)))
  const windows = walls.flatMap(wall => (wall.openings ?? []).flatMap(opening => opening.type === 'window'
    ? [volume(opening.id, rectangle(wallBounds(wall, opening.from, opening.to, .048)), opening.bottom, opening.top)] : []))
  const fixtures: { bounds: Bounds; bottom: number; top: number; surface: Material }[] = []
  const blockingFixtures: { bounds: Bounds; top: number }[] = []
  const chairs: number[] = []
  const table = (bounds: Bounds, color = wood, height = .79) => {
    const [x, z, x2, z2] = bounds
    blockingFixtures.push({ bounds, top: height })
    fixtures.push({ bounds, bottom: height - .07, top: height, surface: color })
    for (const legX of [x + .07, x2 - .14]) for (const legZ of [z + .07, z2 - .14]) {
      fixtures.push({ bounds: [legX, legZ, legX + .07, legZ + .07], bottom: .02, top: height - .07, surface: metal })
    }
  }
  const seat = (x: number, z: number, face: number) => {
    chairs.push(x, z, face)
    blockingFixtures.push({ bounds: [x - .24, z - .24, x + .24, z + .24], top: .88 })
  }
  for (const x of [-9.6, -6.65, -3.75]) {
    table([x - .96, -6.65, x + .96, -5.22])
    seat(x, -4.83, 1)
    fixtures.push({ bounds: [x - .34, -6.28, x + .34, -6.20], bottom: .85, top: 1.25, surface: metal })
  }
  table([4.0, -5.78, 9.87, -3.06], material(0x977957), .78)
  for (const x of [4.75, 6.15, 7.55, 8.95]) { seat(x, -6.25, -1); seat(x, -2.58, 1) }
  table([-8.88, 2.32, -6.48, 3.52], wood, .44)
  blockingFixtures.push({ bounds: [-11, 1.1, -10.07, 4.8], top: .88 }, { bounds: [-9.5, 5.05, -6.50, 6.03], top: .88 })
  fixtures.push(
    { bounds: [-11, 1.1, -10.07, 4.8], bottom: .09, top: .49, surface: material(0x778d6b) },
    { bounds: [-11, 1.1, -10.73, 4.8], bottom: .48, top: .88, surface: material(0x607751) },
    { bounds: [-9.5, 5.05, -6.50, 6.03], bottom: .08, top: .49, surface: material(0x778d6b) },
    { bounds: [-9.5, 5.78, -6.50, 6.03], bottom: .48, top: .88, surface: material(0x607751) },
  )
  table([5.35, 1.25, 10.72, 2.35], metal, .92)
  table([7.78, 5.16, 11.20, 6.85], wood, .83)
  table([-.42, -7.74, .42, -7.34], wood, .95)
  for (const x of [-6.9, 0, 6.9]) for (const z of [-4, 4]) {
    fixtures.push({ bounds: [x - .85, z - .14, x + .85, z + .14], bottom: 3.25, top: 3.31, surface: light })
  }
  const site = () => {
    const mesh = new Mesh()
    mesh.flat(rectangle(outside), -.09, material(0x596b50, 3))
    mesh.flat(rectangle([-3.1, 7.75, 3.1, 17]), -.057, material(0x949681, 4))
    mesh.flat(rectangle([-15.8, -10.3, 15.8, 10.8]), -.072, material(0x777e65, 4))
    mesh.flat(rectangle(footprint), -.01, material(0x8c8777, 4))
    demoFloor.spaces.forEach((space, i) => {
      mesh.flat(space.boundary, 0, material(roomTints[i], 4))
      mesh.outline(space.boundary, .006, .045, material(0xaaa588, 0, .74, 0, .1))
    })
    mesh.outline(rectangle(outside), -.05, .055, material(0xabb57e))
    return mesh.packed()
  }
  const wallsMesh = (exterior: boolean) => () => {
    const mesh = new Mesh()
    for (const wall of walls.filter(wall => Boolean(wall.exterior) === exterior)) {
      for (const piece of solidSections(wall, ceiling)) mesh.box(piece.bounds, piece.bottom, piece.top, wallMaterial)
      for (const opening of wall.openings ?? []) {
        const { from, to, bottom, top } = opening
        const halfFrame = .024
        mesh.box(wallBounds(wall, from, from + .048), bottom, top, trim)
        mesh.box(wallBounds(wall, to - .048, to), bottom, top, trim)
        mesh.box(wallBounds(wall, from, to), top - halfFrame, top, trim)
        if (opening.type === 'window') {
          mesh.box(wallBounds(wall, from, to), bottom, bottom + .048, trim)
          const mid = (from + to) / 2
          mesh.box(wallBounds(wall, mid - halfFrame, mid + halfFrame, .13), bottom, top, trim)
        }
      }
    }
    return mesh.packed()
  }
  return {
    id: 'demo', bounds: outside, focus: [0, 1.1, 0], distance: 33, floor: 0, flyLimit: 20,
    sectionTop: ceiling + .28, spawn: [0, eyeLevel, 13], walkSpeed: 2.7,
    volumes: demoFloor.spaces.map(space => volume(space.id, space.boundary, -.005, .015)),
    obstacles: [
      ...solids, ...windows,
      volume('roof', rectangle(footprint), ceiling, ceiling + .28),
      ...blockingFixtures.map((item, i) => volume(`fixture-${i}`, rectangle(item.bounds), 0, item.top)),
    ],
    detailPoints: fixtures.filter(item => item.top < 2).map(({ bounds: [x, z, x2, z2], top }): Position => [(x + x2) / 2, top, (z + z2) / 2]),
    instances: {
      transforms: new Float32Array(chairs),
      build() {
        const mesh = new Mesh()
        const cushion = material(0x587b71)
        mesh.box([-.26, -.26, .26, .26], .4, .49, cushion)
        mesh.box([-.05, -.05, .05, .05], 0, .40, metal)
        mesh.box([-.25, .175, .25, .245], .45, .89, cushion)
        return mesh.packed()
      },
    },
    layers: {
      site, shell: wallsMesh(true), structure: wallsMesh(false),
      roof: () => {
        const mesh = new Mesh()
        mesh.box([-12.19, -8.19, 12.19, 8.19], ceiling, ceiling + .28, material(0xb2b9ad))
        return mesh.packed()
      },
      glass: () => {
        const mesh = new Mesh()
        for (const window of windows) mesh.box(window.bounds, window.base, window.top, glass)
        return mesh.packed()
      },
      details: () => {
        const mesh = new Mesh()
        for (const fixture of fixtures) mesh.box(fixture.bounds, fixture.bottom, fixture.top, fixture.surface)
        return mesh.packed()
      },
      fine: () => {
        const mesh = new Mesh()
        for (const x of [-9.6, -6.65, -3.75]) {
          mesh.box([x - .28, -6.18, x + .28, -6.14], .88, 1.22, material(0x233a39, 0, .28, .25, .05))
          mesh.box([x - .27, -5.93, x + .27, -5.64], .79, .82, metal)
          for (let i = 0; i < 8; i++) {
            const key = x - .23 + i * .062
            mesh.box([key, -5.89, key + .038, -5.69], .82, .835, material(0xa9b3a9))
          }
        }
        return mesh.packed()
      },
    },
  }
}
