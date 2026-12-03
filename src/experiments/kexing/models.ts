import { boundsOf, centerOf, kexingPath, overlaps } from './data'
import type { Accuracy, Bounds, Campus, Point, Position } from './data'
import { volume } from './mesh'
import type { World } from './mesh'
import type { FloorPlan } from './plan'

const root = `${kexingPath}models/`
const mipBudget = 96 * 1024 ** 2
const geometryBudget = 96 * 1024 ** 2
const cacheBudget = 48 * 1024 ** 2
const chunkBudget = 8 * 1024 ** 2
export const MAX_FLOORS = 3
export const modelStride = 8
export const maps = ['baseColor', 'metallicRoughness', 'normal', 'occlusion', 'emissive'] as const
export const modelKinds = ['as-built-bim', 'survey', 'drawing', 'mesh'] as const
const assetName = /^[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,86}\.f32$/
const textureName = /^tex-[0-9a-f]{24}\.png$/
const hash = /^[0-9a-f]{64}$/
const token = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/
const identifier = /^[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,79}$/
const wayId = /^way\/\d+$/
const sourceDate = /^\d{4}-\d{2}-\d{2}$/

export type Aabb = readonly [Position, Position]

export interface ModelPart {
  id: string
  type: string
  bounds: Aabb
  ranges: { first: number; count: number; material: number }[]
}

interface Integrity {
  bytes: number
  sha256: string
}

interface Asset extends Integrity {
  file: string
  bounds: Aabb
  parts: ModelPart[]
}

interface Texture extends Integrity {
  width: number
  height: number
}

interface Storey extends FloorPlan {
  assets: Asset[]
  yRange: Point
}

export interface ModelReference {
  buildingId: string
  version: string
}

export interface PbrSurface {
  origin: 'fallback' | 'ifc-surface' | 'gltf-source' | 'gltf-default'
  color: readonly [number, number, number, number]
  emissive: Position
  roughness: number
  metallic: number
  alpha: 'OPAQUE' | 'MASK' | 'BLEND'
  cutoff: number
  normalScale: number
  occlusionStrength: number
  doubleSided: boolean
  maps: Partial<Record<typeof maps[number], string>>
}

export interface ModelManifest extends ModelReference {
  schema: 2
  source: {
    name: string; url: string; license: string; licenseUrl: string; sha256: string
    kind: typeof modelKinds[number]; format: 'ifc' | 'obj' | 'glb' | 'gltf'
  }
  updated: string
  accuracy: Exclude<Accuracy, 'D'>
  anchor: Point
  datum: number
  sourceOrigin: Position
  yaw: number
  bounds: Bounds
  yRange: Point
  exterior: Asset[]
  floors: Storey[]
  materials: PbrSurface[]
  textures: Record<string, Texture>
}

export interface ImportedWorld {
  translation: Position
  materials: readonly PbrSurface[]
  materialIds: ReadonlySet<number>
  textureBudgetExceeded: boolean
  getTexture(file: string, signal: AbortSignal): Promise<ImageBitmap>
  chunks: readonly { id: string; vertices: Float32Array<ArrayBuffer>; parts: readonly ModelPart[]; bounds: Aabb }[]
}

export const countKeys = ['elements', 'rendered', 'spaces', 'outlines', 'walls', 'doors', 'windows', 'styled', 'textured'] as const
export const metricKeys = ['extentX', 'extentY', 'extentZ', 'storeyCount', 'elevation', 'height',
  'nextStoreySpacing', 'overallWidth', 'overallHeight', 'wallThickness'] as const
export const scanMetrics = ['fitRmseM', 'checkRmseM', 'meanDistanceM', 'p95DistanceM', 'maxDistanceM'] as const
export interface QualityScope {
  counts: Record<typeof countKeys[number], number | null>
  metrics: Partial<Record<typeof metricKeys[number], number>>
}

export interface QualityReport extends ModelReference {
  schema: 1
  sourceSha256: string
  updated: string
  coordinates: { sourceToMetre: number; lengthUnit?: string; sourceAxes: string; renderAxes: string }
  buildingCount: number | null
  sourceMaterialCount: number | null
  sourceTextureCount: number | null
  renderTextureCount: number
  scopes: Record<string, QualityScope>
  measurements: {
    scope: string; metric: typeof metricKeys[number]; value: number; unit: 'm' | 'cm' | 'mm' | 'count'
    source: string; date: string; method: string; url?: string; status: 'compared' | 'unverified'
    reference: 'as-built-measurement' | 'reference-only'
    model: number | null; referenceValue: number; absoluteError: number | null; relativeError: number | null
  }[]
  scan?: Record<typeof scanMetrics[number], number> & {
    scope: string; points: number; checkPoints: number; source: string; url: string; date: string; method: string; license: string
  }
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

const tuple = (items: unknown, size: number) => Array.isArray(items) && items.length === size && items.every(Number.isFinite)
const unit = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1
const count = (value: number | null) => value === null || Number.isSafeInteger(value) && value >= 0
const boxIsValid = (box: Aabb) => Array.isArray(box) && box.length === 2 && tuple(box[0], 3) && tuple(box[1], 3) &&
  box[0].every((low, axis) => Math.abs(low) <= 50000 && Math.abs(box[1][axis]) <= 50000 && low <= box[1][axis])
const boundsAreValid = (bounds: Bounds) => tuple(bounds, 4) && bounds[2] >= bounds[0] && bounds[3] >= bounds[1]

function https(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  } catch {
    return false
  }
}

function validAsset(asset: Asset, materialCount: number) {
  if (!asset || !assetName.test(asset.file) || !hash.test(asset.sha256) || !boxIsValid(asset.bounds) ||
      !Number.isInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > chunkBudget ||
      asset.bytes % (modelStride * 12) || !Array.isArray(asset.parts)) return false
  let end = 0
  const vertices = asset.bytes / (4 * modelStride)
  const ids = new Set<string>()
  for (const part of asset.parts) {
    if (!part || !identifier.test(part.id) || ids.has(part.id) || typeof part.type !== 'string' ||
        !boxIsValid(part.bounds) || !Array.isArray(part.ranges) || !part.ranges.length) return false
    ids.add(part.id)
    for (const range of part.ranges) {
      if (!range || range.first !== end || !Number.isInteger(range.count) || range.count <= 0 || range.count % 3 ||
          !Number.isInteger(range.material) || range.material < 0 || range.material >= materialCount) return false
      end += range.count
      if (end > vertices) return false
    }
  }
  return end === vertices
}

export async function loadModelIndex(signal: AbortSignal) {
  const index: { schema: number; models: ModelReference[] } = await readJson(`${root}index.json`, signal)
  if (index.schema !== 1 || !Array.isArray(index.models)) throw new Error('Invalid model index.')
  return index.models.filter(model => model && wayId.test(model.buildingId) && token.test(model.version))
}

export async function loadManifest(reference: ModelReference, campus: Campus, signal: AbortSignal) {
  const model: ModelManifest = await readJson(`${directory(reference)}manifest.json`, signal)
  const building = campus.named.find(item => item.id === reference.buildingId)
  const source = model?.source
  if (!building || model?.schema !== 2 || model.version !== reference.version || model.buildingId !== reference.buildingId ||
      !['A', 'B', 'C'].includes(model.accuracy) || !sourceDate.test(model.updated) ||
      !source || typeof source.name !== 'string' || !https(source.url) || typeof source.license !== 'string' ||
      !https(source.licenseUrl) || !hash.test(source.sha256) || !modelKinds.includes(source.kind) ||
      !['ifc', 'gltf', 'glb', 'obj'].includes(source.format) || source.kind === 'as-built-bim' && source.format !== 'ifc' ||
      !tuple(model.anchor, 2) || Math.abs(model.anchor[0]) > 180 || Math.abs(model.anchor[1]) > 90 ||
      !Number.isFinite(model.datum) || !Number.isFinite(model.yaw) || !tuple(model.sourceOrigin, 3) ||
      !boundsAreValid(model.bounds) || !tuple(model.yRange, 2) || model.yRange[1] < model.yRange[0] ||
      !Array.isArray(model.floors) || !Array.isArray(model.exterior) || (!model.exterior.length && !model.floors.length) ||
      !Array.isArray(model.materials) || !model.materials.length || !model.textures || typeof model.textures !== 'object') {
    throw new Error('Invalid or unreviewed model manifest.')
  }
  for (const [file, texture] of Object.entries(model.textures)) {
    if (!texture || !textureName.test(file) || !hash.test(texture.sha256) || !Number.isInteger(texture.bytes) ||
        texture.bytes <= 0 || texture.bytes > 20 * 1024 ** 2 ||
        ![texture.width, texture.height].every(side => Number.isInteger(side) && side > 0 && side <= 2048)) {
      throw new Error('Invalid model texture.')
    }
  }
  const validSurface = (surface: PbrSurface) => surface &&
    ['fallback', 'ifc-surface', 'gltf-source', 'gltf-default'].includes(surface.origin) &&
    ['OPAQUE', 'MASK', 'BLEND'].includes(surface.alpha) && typeof surface.doubleSided === 'boolean' &&
    tuple(surface.color, 4) && surface.color.every(unit) && tuple(surface.emissive, 3) && surface.emissive.every(unit) &&
    [surface.roughness, surface.metallic, surface.cutoff, surface.occlusionStrength].every(unit) &&
    Number.isFinite(surface.normalScale) && surface.normalScale >= 0 && surface.maps && typeof surface.maps === 'object' &&
    Object.entries(surface.maps).every(([role, file]) => maps.some(key => key === role) && Object.hasOwn(model.textures, file))
  if (!model.materials.every(validSurface) || model.materials[0].origin !== 'fallback' ||
      model.materials[0].alpha !== 'OPAQUE' || Object.keys(model.materials[0].maps).length) throw new Error('Invalid material.')
  const [x, z] = campus.project(model.anchor)
  const ids = new Set<string>()
  const files = new Set<string>()
  const uniqueAsset = (asset: Asset) => {
    if (!validAsset(asset, model.materials.length) || files.has(asset.file)) return false
    files.add(asset.file)
    return true
  }
  const validFloor = (floor: Storey) => {
    if (!floor || !identifier.test(floor.id) || ids.has(floor.id) || !Number.isFinite(floor.elevation) ||
        !boundsAreValid(floor.bounds) || !tuple(floor.yRange, 2) || floor.yRange[1] < floor.yRange[0] ||
        !Array.isArray(floor.spaces) || !Array.isArray(floor.assets) || !floor.assets.length || !floor.assets.every(uniqueAsset)) return false
    ids.add(floor.id)
    const hasOutline = (feature: { id: string; boundary: readonly Point[] }) =>
      feature && identifier.test(feature.id) && Array.isArray(feature.boundary) &&
      feature.boundary.length >= 3 && feature.boundary.every(point => tuple(point, 2))
    return floor.spaces.every(hasOutline) && (!floor.features || Array.isArray(floor.features) && floor.features.every(hasOutline))
  }
  const footprintOverlaps = !(model.bounds[2] + x < building.bounds[0] || model.bounds[0] + x > building.bounds[2] ||
    model.bounds[3] + z < building.bounds[1] || model.bounds[1] + z > building.bounds[3])
  if (!overlaps([x, z], campus.bounds) || !footprintOverlaps || !model.exterior.every(uniqueAsset) || !model.floors.every(validFloor)) {
    throw new Error('Model is outside the registered building or includes invalid assets.')
  }
  return model
}

export async function loadQuality(model: ModelManifest, signal: AbortSignal) {
  const report: QualityReport = await readJson(`${directory(model)}quality.json`, signal)
  if (report?.schema !== 1 || report.buildingId !== model.buildingId || report.version !== model.version ||
      report.sourceSha256 !== model.source.sha256 || report.updated !== model.updated || !report.scopes?.building ||
      typeof report.coordinates?.sourceAxes !== 'string' || !Number.isFinite(report.coordinates.sourceToMetre) ||
      !count(report.buildingCount) || !count(report.renderTextureCount) || !count(report.sourceTextureCount) ||
      !count(report.sourceMaterialCount) || report.scan && (!https(report.scan.url) ||
        ![report.scan.points, report.scan.checkPoints].every(value => count(value) && value > 0) ||
        !scanMetrics.every(key => Number.isFinite(report.scan?.[key]) && report.scan![key] >= 0)) ||
      !Object.values(report.scopes).every(scope => scope?.counts && countKeys.every(key => count(scope.counts[key])) &&
        scope.metrics && Object.values(scope.metrics).every(Number.isFinite)) ||
      !Array.isArray(report.measurements) || !report.measurements.every(row => row && metricKeys.includes(row.metric) &&
        (!row.url || https(row.url)) && ['as-built-measurement', 'reference-only'].includes(row.reference) &&
        (row.status === 'unverified' && row.absoluteError === null && row.relativeError === null ||
         row.status === 'compared' && row.reference === 'as-built-measurement' && Number.isFinite(row.absoluteError)) &&
        (row.model === null || Number.isFinite(row.model)) && (row.relativeError === null || Number.isFinite(row.relativeError)) &&
        Number.isFinite(row.value) && ['count', 'm', 'cm', 'mm'].includes(row.unit) && sourceDate.test(row.date) &&
        typeof row.scope === 'string' && typeof row.source === 'string' && typeof row.method === 'string')) {
    throw new Error('Invalid quality report for this version.')
  }
  return report
}

async function readBytes(url: string, asset: Integrity, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`Model asset HTTP ${response.status}`)
  const reader = response.body.getReader()
  const bytes = new Uint8Array(asset.bytes)
  let position = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (position + value.byteLength > bytes.byteLength) throw new Error('Model asset exceeds the declared size.')
      bytes.set(value, position)
      position += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  signal.throwIfAborted()
  if (position !== bytes.byteLength) throw new Error('Truncated model asset.')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') !== asset.sha256) {
    throw new Error('Model asset checksum mismatch.')
  }
  signal.throwIfAborted()
  return bytes
}

async function readAsset(model: ModelReference, asset: Asset, cache: ReturnType<typeof modelCache>, signal: AbortSignal) {
  const url = `${directory(model)}${asset.file}`
  const key = `${url}#${asset.sha256}`
  const stored = cache.get(key)
  if (stored) {
    cache.delete(key)
    cache.set(key, stored)
    return stored
  }
  const vertices = new Float32Array((await readBytes(url, asset, signal)).buffer)
  if (!vertices.every(Number.isFinite)) throw new Error('Invalid model vertex buffer.')
  cache.set(key, vertices)
  let budget = Array.from(cache.values(), item => item.byteLength).reduce((sum, bytes) => sum + bytes, 0)
  for (const [id, item] of cache) {
    if (budget <= cacheBudget) break
    cache.delete(id)
    budget -= item.byteLength
  }
  return vertices
}

export async function modelWorld(
  model: ModelManifest, campus: Campus, floors: readonly string[], cache: ReturnType<typeof modelCache>, signal: AbortSignal,
) {
  const requested = model.floors.filter(floor => floors.includes(floor.id))
  if (requested.length > MAX_FLOORS) throw new Error('Too many storeys selected.')
  const assets = requested.length ? requested.flatMap(floor => floor.assets) : model.exterior
  if (!assets.length || assets.reduce((sum, asset) => sum + asset.bytes, 0) > geometryBudget) {
    throw new Error('No geometry is available within the selection budget; select fewer storeys.')
  }
  const materialIds = new Set(assets.flatMap(asset => asset.parts.flatMap(part => part.ranges.map(range => range.material))))
  const files = new Set<string>()
  let textureBytes = 0
  for (const id of materialIds) {
    for (const [map, file] of Object.entries(model.materials[id].maps)) {
      const key = `${file}/${map === 'baseColor' || map === 'emissive'}`
      if (files.has(key)) continue
      files.add(key)
      const { width, height } = model.textures[file]
      textureBytes += width * height * 6
    }
  }
  const chunks = await Promise.all(assets.map(async asset => ({
    id: asset.file, bounds: asset.bounds, parts: asset.parts, vertices: await readAsset(model, asset, cache, signal),
  })))
  signal.throwIfAborted()
  const [x, z] = campus.project(model.anchor)
  const translate = ([a, b]: Point): Point => [a + x, b + z]
  const rawBounds = boundsOf(assets.flatMap(asset => asset.bounds.map(([a, , b]) => translate([a, b]))))
  const extent = Math.max(rawBounds[2] - rawBounds[0], rawBounds[3] - rawBounds[1])
  const [cx, cz] = centerOf(rawBounds)
  const active = requested.find(floor => floor.id === floors.at(-1))
  const bottom = Math.min(...assets.map(asset => asset.bounds[0][1])) + model.datum
  const top = Math.max(...assets.map(asset => asset.bounds[1][1])) + model.datum
  const level = active ? active.elevation + model.datum : bottom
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
  const world: World = {
    id: `model/${model.buildingId}/${model.version}`, floor: bottom, flyLimit: top + 8, sectionTop: top,
    bounds: [rawBounds[0] - pad, rawBounds[1] - pad, rawBounds[2] + pad, rawBounds[3] + pad],
    focus: [cx, (bottom + top) / 2, cz], distance: Math.max(7, extent * 1.75, (top - bottom) * 1.8),
    spawn: [cx, level + 1.65, cz], walkSpeed: 0, obstacles: [], layers: {},
    volumes: floorPlan?.spaces.map(space => volume(space.id, space.boundary, space.elevation, space.elevation + .04)) ?? [],
    import: {
      translation: [x, model.datum, z], chunks, materials: model.materials, materialIds,
      textureBudgetExceeded: textureBytes > mipBudget,
      async getTexture(file, signal) {
        const texture = model.textures[file]
        if (!textureName.test(file) || !texture) throw new Error('Unknown model texture.')
        const bytes = await readBytes(`${directory(model)}${file}`, texture, signal)
        const header = new DataView(bytes.buffer)
        if (bytes.length < 33 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
            header.getUint32(16) !== texture.width || header.getUint32(20) !== texture.height) throw new Error('Invalid texture header.')
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }),
          { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
        if (signal.aborted || image.width !== texture.width || image.height !== texture.height) {
          image.close()
          throw new Error('Invalid texture dimensions or selection changed.')
        }
        return image
      },
    },
  }
  return { world, floorPlan }
}
