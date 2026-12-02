import { boundsOf, centerOf, kexingPath, overlaps } from './data'
import type { Accuracy, Bounds, Campus, Point } from './data'
import { vertexFloats, volume } from './mesh'
import type { ModelPart, World } from './mesh'
import type { FloorPlan } from './plan'

const root = `${kexingPath}models/`
const MAX_ASSET_BYTES = 32 * 1024 * 1024
const MAX_CACHE_BYTES = 48 * 1024 * 1024
export const MAX_FLOORS = 3
const fileName = /^[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,79}\.f32$/
const token = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/
const identifier = /^[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,79}$/
const wayId = /^way\/\d+$/
const sourceDate = /^\d{4}-\d{2}-\d{2}$/

export interface ModelReference {
  buildingId: string
  version: string
}

interface Asset {
  file: string
  bytes: number
  parts: ModelPart[]
}

interface Storey extends FloorPlan {
  asset: Asset
}

export interface ModelManifest extends ModelReference {
  schema: 1
  source: { name: string; url?: string }
  updated: string
  accuracy: Exclude<Accuracy, 'D'>
  anchor: Point
  datum: number
  bounds: Bounds
  yRange: Point
  exterior?: Asset
  floors: Storey[]
}

export function modelCache() {
  return new Map<string, Float32Array<ArrayBuffer>>()
}

function directory(reference: ModelReference) {
  if (!wayId.test(reference.buildingId) || !token.test(reference.version)) throw new Error('Invalid model reference.')
  return `${root}${reference.buildingId.slice(4)}/${reference.version}/`
}

async function readJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Model request HTTP ${response.status}`)
  return response.json()
}

const finite = (items: readonly unknown[], size: number) =>
  Array.isArray(items) && items.length === size && items.every(value => Number.isFinite(value))

function validBounds(bounds: Bounds) {
  return finite(bounds, 4) && bounds[2] > bounds[0] && bounds[3] > bounds[1]
}

function validAsset(asset: Asset) {
  if (!asset || !fileName.test(asset.file) || !Number.isInteger(asset.bytes) || asset.bytes <= 0 ||
      asset.bytes > MAX_ASSET_BYTES || asset.bytes % (vertexFloats * 12) || !Array.isArray(asset.parts)) return false
  let end = 0
  const ids = new Set<string>()
  return asset.parts.every(part => {
    if (typeof part.id !== 'string' || ids.has(part.id) || typeof part.type !== 'string' || part.first !== end ||
        !Number.isInteger(part.count) || part.count <= 0 || part.count % 3) return false
    ids.add(part.id)
    end += part.count
    return end <= asset.bytes / (4 * vertexFloats)
  }) && end === asset.bytes / (4 * vertexFloats)
}

export async function loadModelIndex(signal: AbortSignal) {
  const index: { schema: number; models: ModelReference[] } = await readJson(`${root}index.json`, signal)
  if (index.schema !== 1 || !Array.isArray(index.models)) throw new Error('Invalid model index.')
  return index.models.filter(model => model && wayId.test(model.buildingId) && token.test(model.version))
}

export async function loadManifest(reference: ModelReference, campus: Campus, signal: AbortSignal) {
  const model: ModelManifest = await readJson(`${directory(reference)}manifest.json`, signal)
  const building = campus.buildings.find(item => item.id === reference.buildingId)
  if (!building || model.schema !== 1 || model.version !== reference.version || model.buildingId !== reference.buildingId ||
      !['A', 'B', 'C'].includes(model.accuracy) || !sourceDate.test(model.updated) ||
      typeof model.source?.name !== 'string' || model.source.url && !/^https?:\/\//i.test(model.source.url) ||
      !finite(model.anchor, 2) || !Number.isFinite(model.datum) || !validBounds(model.bounds) ||
      !finite(model.yRange, 2) || model.yRange[1] < model.yRange[0] ||
      !Array.isArray(model.floors) || (!model.exterior && !model.floors.length)) {
    throw new Error('Invalid model manifest.')
  }
  const [x, z] = campus.project(model.anchor)
  const ids = new Set<string>()
  const files = new Set<string>()
  const validFloor = (floor: Storey) => {
    if (!identifier.test(floor.id) || ids.has(floor.id) || !Number.isFinite(floor.elevation) || !validBounds(floor.bounds) ||
        !Array.isArray(floor.spaces) || !validAsset(floor.asset) || files.has(floor.asset.file)) return false
    ids.add(floor.id)
    files.add(floor.asset.file)
    const hasOutline = (feature: { id: string; boundary: readonly Point[] }) =>
      identifier.test(feature.id) && Array.isArray(feature.boundary) &&
      feature.boundary.length >= 3 && feature.boundary.every(point => finite(point, 2))
    return floor.spaces.every(hasOutline) &&
      (!floor.features || Array.isArray(floor.features) && floor.features.every(hasOutline))
  }
  const footprintOverlaps = !(model.bounds[2] + x < building.bounds[0] || model.bounds[0] + x > building.bounds[2] ||
    model.bounds[3] + z < building.bounds[1] || model.bounds[1] + z > building.bounds[3])
  if (!overlaps([x, z], campus.bounds) || !footprintOverlaps ||
      (model.exterior && !validAsset(model.exterior)) || !model.floors.every(validFloor)) {
    throw new Error('Model is outside the registered building or includes invalid assets.')
  }
  return model
}

async function readAsset(model: ModelReference, asset: Asset, cache: ReturnType<typeof modelCache>, signal: AbortSignal) {
  const url = `${directory(model)}${asset.file}`
  const stored = cache.get(url)
  if (stored) {
    cache.delete(url)
    cache.set(url, stored)
    return stored
  }
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`Model geometry HTTP ${response.status}`)
  const reader = response.body.getReader()
  const bytes = new Uint8Array(asset.bytes)
  let position = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (position + value.byteLength > bytes.byteLength) throw new Error('Model geometry exceeds the declared size.')
      bytes.set(value, position)
      position += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  signal.throwIfAborted()
  if (position !== bytes.byteLength) throw new Error('Truncated model geometry.')
  const vertices = new Float32Array(bytes.buffer)
  if (!vertices.every(Number.isFinite)) throw new Error('Invalid model vertex buffer.')
  cache.set(url, vertices)
  let budget = Array.from(cache.values(), item => item.byteLength).reduce((sum, bytes) => sum + bytes, 0)
  for (const [key, item] of cache) {
    if (budget <= MAX_CACHE_BYTES) break
    cache.delete(key)
    budget -= item.byteLength
  }
  return vertices
}

export async function modelWorld(
  model: ModelManifest, campus: Campus, floors: readonly string[], cache: ReturnType<typeof modelCache>, signal: AbortSignal,
) {
  const requested = model.floors.filter(floor => floors.includes(floor.id))
  if (requested.length > MAX_FLOORS) throw new Error('Too many storeys selected.')
  const assets = requested.length ? requested.map(floor => ({ id: floor.id, asset: floor.asset }))
    : model.exterior ? [{ id: 'exterior', asset: model.exterior }] : []
  if (!assets.length) throw new Error('No available geometry for this selection.')
  const chunks = await Promise.all(assets.map(async ({ id, asset }) => ({
    id, parts: asset.parts, vertices: await readAsset(model, asset, cache, signal),
  })))
  signal.throwIfAborted()
  const [x, z] = campus.project(model.anchor)
  const translate = ([a, b]: Point): Point => [a + x, b + z]
  const [west, north, east, south] = model.bounds
  const rawBounds = requested.length ? boundsOf(requested.flatMap(floor => [
    translate([floor.bounds[0], floor.bounds[1]]), translate([floor.bounds[2], floor.bounds[3]]),
  ])) : boundsOf([translate([west, north]), translate([east, south])])
  const extent = Math.max(rawBounds[2] - rawBounds[0], rawBounds[3] - rawBounds[1])
  const [cx, cz] = centerOf(rawBounds)
  const low = model.yRange[0] + model.datum
  const top = model.yRange[1] + model.datum
  const active = requested.find(floor => floor.id === floors.at(-1))
  const level = active ? active.elevation + model.datum : low
  const floorPlan = active ? {
    ...active, elevation: level,
    bounds: boundsOf([translate([active.bounds[0], active.bounds[1]]), translate([active.bounds[2], active.bounds[3]])]),
    spaces: active.spaces.map(space => ({
      ...space, boundary: space.boundary.map(translate),
      elevation: space.elevation === undefined ? level : space.elevation + model.datum,
    })),
    features: active.features?.map(feature => ({ ...feature, boundary: feature.boundary.map(translate) })),
  } : undefined
  const pad = Math.max(2, extent * .12)
  const bottom = Math.min(...requested.map(floor => floor.elevation + model.datum), level)
  const elevationSpan = active && requested.length === 1 ? active.height ?? Math.max(2, top - bottom) : top - bottom
  const world: World = {
    id: `model/${model.buildingId}/${model.version}`, floor: bottom, flyLimit: top + 8, sectionTop: top,
    bounds: [rawBounds[0] - pad, rawBounds[1] - pad, rawBounds[2] + pad, rawBounds[3] + pad],
    focus: [cx, bottom + elevationSpan / 2, cz], distance: Math.max(7, extent * 1.75, elevationSpan * 1.8),
    spawn: [cx, level + 1.65, cz], walkSpeed: 0, obstacles: [], layers: {},
    volumes: floorPlan?.spaces.map(space => volume(space.id, space.boundary, space.elevation, space.elevation + .04)) ?? [],
    import: { translation: [x, model.datum, z], chunks },
  }
  return { world, floorPlan }
}
