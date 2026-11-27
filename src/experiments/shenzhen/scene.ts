import { vec3 } from 'gl-matrix'
import { compileWGSL } from '../../gpu/WebGPUContext'
import type { WebGPUContext } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat } from '../../gpu/mesh'
import { uploadBuffer } from '../../gpu/mesh'
import type { GpuScene, SceneFrame } from '../../gpu/scene'
import { MapCamera } from './camera'
import { loadAdmin, loadManifest, loadOverview, loadTerrain, loadTile, Terrain, districtRings, decodeRings } from './data'
import {
  buildBuildings, buildBuildingOutline, buildCircleOutline, buildClusters, buildGreen, buildLines,
  buildPois, buildRoads, buildTerrainMesh, buildTrees, buildWater,
} from './geometry'
import type { MeshData } from './geometry'
import { project, tileOrigin, unproject } from './projection'
import type {
  AdminData, AdminDistrict, Manifest, ManifestTile, MapLabel, OverviewData, SearchEntry, Selection,
  SceneStatus, ShenzhenApi, ShenzhenSettings, TileData,
} from './types'
import { CATEGORY_BIT, POI_CATEGORIES, POI_CATEGORY_LABELS } from './types'
import common from './shaders/common.wgsl?raw'
import terrainShader from './shaders/terrain.wgsl?raw'
import buildingShader from './shaders/building.wgsl?raw'
import roadShader from './shaders/road.wgsl?raw'
import flatShader from './shaders/flat.wgsl?raw'
import lineShader from './shaders/line.wgsl?raw'
import poiShader from './shaders/poi.wgsl?raw'
import skyShader from './shaders/sky.wgsl?raw'
import heatShader from './shaders/heat.wgsl?raw'
import treeShader from './shaders/tree.wgsl?raw'
import screen from '../../gpu/screen.wgsl?raw'

interface GpuMesh {
  vertex: GPUBuffer
  index?: GPUBuffer
  count: number
}

interface TileEntry {
  info: ManifestTile
  origin: [number, number]
  data: TileData
  buildings: GpuMesh
  buildingsLow: GpuMesh
  roads: GpuMesh
  water: GpuMesh
  green: GpuMesh
  lines: GpuMesh
  pois: GpuMesh
  trees: GpuMesh
  poiCount: number
}

interface TileMeta extends ManifestTile {
  center: [number, number]
}

interface Callbacks {
  onLabels(labels: MapLabel[]): void
  onSelect(selection: Selection | null): void
  onStatus(status: SceneStatus): void
  onApi(api: ShenzhenApi): void
}

const CATEGORY_INDEX = new Map(POI_CATEGORIES.map((category, index) => [category, index]))
const CATEGORY_LABEL = POI_CATEGORY_LABELS
const CLASS_LABEL: Record<string, string> = {
  motorway: 'Motorway', trunk: 'Trunk road', primary: 'Primary road', secondary: 'Secondary road',
  tertiary: 'Tertiary road', residential: 'Residential road', service: 'Service road',
  pedestrian: 'Pedestrian way', footway: 'Footway', path: 'Path', cycleway: 'Cycleway',
  steps: 'Steps', track: 'Track', unclassified: 'Unclassified road', minor: 'Minor road',
}


function createFacadeAtlas(gpu: WebGPUContext) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create the procedural facade atlas.')
  const tiles = [
    { base: '#7c9aab', line: '#b7d7e3', horizontal: 18, vertical: 12 },
    { base: '#8b8b84', line: '#c0bdb2', horizontal: 9, vertical: 26 },
    { base: '#7b4b3e', line: '#a06a55', horizontal: 8, vertical: 22 },
    { base: '#a49a87', line: '#d1c4ab', horizontal: 16, vertical: 10 },
  ]
  tiles.forEach((tile, index) => {
    const x = index * 128
    context.fillStyle = tile.base
    context.fillRect(x, 0, 128, 128)
    context.strokeStyle = tile.line
    context.lineWidth = 1.4
    for (let y = 0; y <= 128; y += tile.horizontal) {
      context.beginPath(); context.moveTo(x, y); context.lineTo(x + 128, y); context.stroke()
    }
    for (let gx = 0; gx <= 128; gx += tile.vertical) {
      context.beginPath(); context.moveTo(x + gx, 0); context.lineTo(x + gx, 128); context.stroke()
    }
  })
  const source = context.getImageData(0, 0, 512, 128).data
  const levels: { data: Uint8Array; width: number; height: number }[] = []
  let data = new Uint8Array(source)
  let width = 512
  let height = 128
  for (let level = 0; level < 4; level++) {
    levels.push({ data, width, height })
    if (level === 3) break
    const nextWidth = Math.max(1, width >> 1)
    const nextHeight = Math.max(1, height >> 1)
    const next = new Uint8Array(nextWidth * nextHeight * 4)
    for (let y = 0; y < nextHeight; y++) {
      for (let x = 0; x < nextWidth; x++) {
        for (let channel = 0; channel < 4; channel++) {
          const offset = (y * 2 * width + x * 2) * 4 + channel
          next[(y * nextWidth + x) * 4 + channel] = Math.round((data[offset] + data[offset + 4] + data[offset + width * 4] + data[offset + width * 4 + 4]) / 4)
        }
      }
    }
    data = next
    width = nextWidth
    height = nextHeight
  }
  const texture = gpu.resources.own(gpu.device.createTexture({
    label: 'Procedural facade base-color atlas', size: [512, 128], format: 'rgba8unorm',
    mipLevelCount: levels.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  }))
  levels.forEach((level, index) => gpu.device.queue.writeTexture(
    { texture, mipLevel: index },
    level.data as Uint8Array<ArrayBuffer>,
    { bytesPerRow: level.width * 4, rowsPerImage: level.height },
    { width: level.width, height: level.height },
  ))
  const sampler = gpu.device.createSampler({
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat',
    maxAnisotropy: Math.min(4, (gpu.device.limits as unknown as { maxSamplerAnisotropy?: number }).maxSamplerAnisotropy ?? 1),
  })
  return { texture, sampler, view: texture.createView() }
}

function uploadMesh(gpu: WebGPUContext, label: string, mesh: MeshData): GpuMesh {
  if (!mesh.count || !mesh.vertices.length) {
    return { vertex: gpu.resources.own(gpu.device.createBuffer({ label: `${label} empty`, size: 4, usage: GPUBufferUsage.VERTEX })), count: 0 }
  }
  const vertex = uploadBuffer(gpu, `${label} vertices`, mesh.vertices, GPUBufferUsage.VERTEX)
  const index = mesh.indices
    ? uploadBuffer(gpu, `${label} indices`, mesh.indices, GPUBufferUsage.INDEX)
    : undefined
  return { vertex, index, count: mesh.count }
}

function releaseMesh(gpu: WebGPUContext, mesh: GpuMesh | undefined) {
  if (!mesh) return
  gpu.resources.release(mesh.vertex)
  if (mesh.index) gpu.resources.release(mesh.index)
}

function drawMesh(pass: GPURenderPassEncoder, mesh: GpuMesh | undefined) {
  if (!mesh || !mesh.count) return
  pass.setVertexBuffer(0, mesh.vertex)
  if (mesh.index) {
    pass.setIndexBuffer(mesh.index, 'uint32')
    pass.drawIndexed(mesh.count)
  } else {
    pass.draw(mesh.count)
  }
}

function pointInRing(x: number, z: number, ring: [number, number][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]
    const [xj, zj] = ring[j]
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function polygonArea(ring: [number, number][]) {
  let area = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  }
  return Math.abs(area) / 2
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

export async function createShenzhenScene(
  gpu: WebGPUContext,
  settings: ShenzhenSettings,
  callbacks: Callbacks,
): Promise<GpuScene> {
  const { device, resources, format, signal } = gpu
  const [manifest, admin, overview, terrainData] = await Promise.all([
    loadManifest(signal), loadAdmin(signal), loadOverview(signal), loadTerrain(signal),
  ])
  signal.throwIfAborted()
  const terrain = new Terrain(terrainData)
  const camera = new MapCamera()
  camera.reset('3D')
  const canvas = gpu.context.canvas as HTMLCanvasElement
  const tileMeta: TileMeta[] = manifest.tiles.map(info => {
    const [west, south, east, north] = [
      info.x / 2 ** info.z * 360 - 180,
      Math.atan(Math.sinh(Math.PI * (1 - 2 * (info.y + 1) / 2 ** info.z))) * 180 / Math.PI,
      (info.x + 1) / 2 ** info.z * 360 - 180,
      Math.atan(Math.sinh(Math.PI * (1 - 2 * info.y / 2 ** info.z))) * 180 / Math.PI,
    ]
    return { ...info, center: project((west + east) / 2, (south + north) / 2) }
  })
  const tiles = new Map<string, TileEntry>()
  const loading = new Set<string>()
  const desired = new Set<string>()
  let loadingCount = 0
  let lastStatus = 0
  let lastLabels = 0
  let lastStatusKey = ''
  let selection: Selection | null = null
  let selectionMesh: GpuMesh | undefined
  let selectedBuilding: { tile: TileEntry; rings: [number, number][][]; height: number; minHeight: number; area: number } | undefined
  let selectedPoi: { tile: TileEntry; poi: [number, number, number, number, number, number, number]; point: [number, number, number] } | undefined
  let selectedRoad: { tile: TileEntry; road: [string, number, number, number, ...number[]] } | undefined
  let selectedDistrict: AdminDistrict | undefined

  const uniform = resources.own(device.createBuffer({
    label: 'Shenzhen digital twin scene uniform',
    size: 32 * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))
  const uniformData = new Float32Array(32)
  const sceneLayout = device.createBindGroupLayout({
    label: 'Shenzhen scene layout',
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout] })
  const facadeLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
    ],
  })
  const buildingPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, facadeLayout] })
  const sceneGroup = device.createBindGroup({ layout: sceneLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] })
  const facadeAtlas = createFacadeAtlas(gpu)
  const facadeGroup = device.createBindGroup({
    layout: facadeLayout,
    entries: [{ binding: 0, resource: facadeAtlas.view }, { binding: 1, resource: facadeAtlas.sampler }],
  })

  const [skyModule, terrainModule, buildingModule, roadModule, flatModule, lineModule, poiModule, heatModule, treeModule] = await Promise.all([
    compileWGSL(device, 'Shenzhen sky', `${screen}\n${common}\n${skyShader}`),
    compileWGSL(device, 'Shenzhen terrain', `${common}\n${terrainShader}`),
    compileWGSL(device, 'Shenzhen buildings', `${common}\n${buildingShader}`),
    compileWGSL(device, 'Shenzhen roads', `${common}\n${roadShader}`),
    compileWGSL(device, 'Shenzhen water and green', `${common}\n${flatShader}`),
    compileWGSL(device, 'Shenzhen boundaries', `${common}\n${lineShader}`),
    compileWGSL(device, 'Shenzhen POI markers', `${common}\n${poiShader}`),
    compileWGSL(device, 'Shenzhen POI density heat', `${common}\n${heatShader}`),
    compileWGSL(device, 'Shenzhen instanced trees', `${common}\n${treeShader}`),
  ])
  signal.throwIfAborted()

  const depth = createDepthView(gpu)
  const blend = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } as const
  const terrainLayout: GPUVertexBufferLayout = {
    arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }],
  }
  const buildingLayout: GPUVertexBufferLayout = {
    arrayStride: 48, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32' }, { shaderLocation: 3, offset: 28, format: 'float32' },
      { shaderLocation: 4, offset: 32, format: 'float32' }, { shaderLocation: 5, offset: 36, format: 'float32x3' },
    ],
  }
  const roadLayout: GPUVertexBufferLayout = {
    arrayStride: 32, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' },
      { shaderLocation: 2, offset: 20, format: 'float32' }, { shaderLocation: 3, offset: 24, format: 'float32' },
      { shaderLocation: 4, offset: 28, format: 'float32' },
    ],
  }
  const flatLayout: GPUVertexBufferLayout = {
    arrayStride: 32, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32' },
    ],
  }
  const lineLayout: GPUVertexBufferLayout = {
    arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' }],
  }
  const poiLayout: GPUVertexBufferLayout = {
    arrayStride: 20, stepMode: 'instance', attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32' },
    ],
  }
  const treeLayout: GPUVertexBufferLayout = {
    arrayStride: 20, stepMode: 'instance', attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' },
      { shaderLocation: 2, offset: 16, format: 'float32' },
    ],
  }
  const opaqueDepth = { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' } as const
  const [skyPipeline, terrainPipeline, buildingPipeline, roadPipeline, flatPipeline, linePipeline, poiPipeline, heatPipeline, treePipeline] = await Promise.all([
    device.createRenderPipelineAsync({
      label: 'Shenzhen sky', layout: pipelineLayout, vertex: { module: skyModule, entryPoint: 'fullscreen' },
      fragment: { module: skyModule, entryPoint: 'skyFragment', targets: [{ format }] },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen terrain', layout: pipelineLayout, vertex: { module: terrainModule, entryPoint: 'terrainVertex', buffers: [terrainLayout] },
      fragment: { module: terrainModule, entryPoint: 'terrainFragment', targets: [{ format }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen buildings', layout: buildingPipelineLayout, vertex: { module: buildingModule, entryPoint: 'buildingVertex', buffers: [buildingLayout] },
      fragment: { module: buildingModule, entryPoint: 'buildingFragment', targets: [{ format }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen roads', layout: pipelineLayout, vertex: { module: roadModule, entryPoint: 'roadVertex', buffers: [roadLayout] },
      fragment: { module: roadModule, entryPoint: 'roadFragment', targets: [{ format }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen water and green', layout: pipelineLayout, vertex: { module: flatModule, entryPoint: 'flatVertex', buffers: [flatLayout] },
      fragment: { module: flatModule, entryPoint: 'flatFragment', targets: [{ format }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen boundaries', layout: pipelineLayout, vertex: { module: lineModule, entryPoint: 'lineVertex', buffers: [lineLayout] },
      fragment: { module: lineModule, entryPoint: 'lineFragment', targets: [{ format, blend }] },
      primitive: { topology: 'line-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen POI markers', layout: pipelineLayout, vertex: { module: poiModule, entryPoint: 'poiVertex', buffers: [poiLayout] },
      fragment: { module: poiModule, entryPoint: 'poiFragment', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen instanced trees', layout: pipelineLayout, vertex: { module: treeModule, entryPoint: 'treeVertex', buffers: [treeLayout] },
      fragment: { module: treeModule, entryPoint: 'treeFragment', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    }),
    device.createRenderPipelineAsync({
      label: 'Shenzhen POI density heat', layout: pipelineLayout, vertex: { module: heatModule, entryPoint: 'heatVertex', buffers: [poiLayout] },
      fragment: { module: heatModule, entryPoint: 'heatFragment', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }),
  ])
  signal.throwIfAborted()

  const terrainMesh = uploadMesh(gpu, 'Shenzhen terrain mesh', buildTerrainMesh(terrain))
  const overviewBuildings = uploadMesh(gpu, 'City overview buildings', buildBuildings(
    overview.buildings.map(([height, rings]) => [height, 0, 0, rings]), [0, 0], terrain, 1,
  ))
  const overviewRoads = uploadMesh(gpu, 'City overview roads', buildRoads(
    overview.roads.map(([klass, width, coords]) => [klass, width, -1, coords.length / 2, ...coords]), [0, 0], terrain, 1,
  ))
  const overviewWater = uploadMesh(gpu, 'City overview water', buildWater(overview.water, [0, 0], 1))
  const overviewGreen = uploadMesh(gpu, 'City overview green', buildGreen(
    overview.green.map(([kind, name, rings]) => [kind, '', -1, rings]), [0, 0], terrain, 1,
  ))
  const overviewClusters = uploadMesh(gpu, 'City overview POI clusters', buildClusters(overview.clusters, terrain, CATEGORY_INDEX))
  const overviewTrees = uploadMesh(gpu, 'City overview trees', buildTrees(overview.green.map(([kind, name, rings]) => [kind, '', -1, rings]), [0, 0], terrain, 1))

  const boundaryRings = [
    ...admin.districts.flatMap(district => district.rings),
    ...admin.functionalZones.flatMap(zone => zone.rings ?? []),
  ]
  const adminLines = uploadMesh(gpu, 'Administrative boundaries', buildLines(
    boundaryRings.map(ring => {
      const coords = ring.flatMap(([lon, lat]) => { const [x, z] = project(lon, lat); return [x, z] })
      return [8, ring.length, ...coords] as [number, number, ...number[]]
    }), [0, 0], terrain, 1,
  ))
  const adminLocal = admin.districts.map(district => ({
    district,
    parts: district.rings.map(ring => ring.map(([lon, lat]) => project(lon, lat))),
    holes: (district.holes ?? []).map(ring => ring.map(([lon, lat]) => project(lon, lat))),
  }))

  function setSelectionMesh(mesh: MeshData) {
    releaseMesh(gpu, selectionMesh)
    selectionMesh = uploadMesh(gpu, 'Selected map object', mesh)
  }

  function clearSelection() {
    selection = null
    selectedBuilding = selectedPoi = selectedRoad = selectedDistrict = undefined
    releaseMesh(gpu, selectionMesh)
    selectionMesh = undefined
    callbacks.onSelect(null)
  }

  function selectionForDistrict(district: AdminDistrict): Selection {
    return {
      kind: 'district',
      title: district.name,
      subtitle: district.nameEn,
      fields: [
        { label: 'Administrative code', value: district.adcode },
        { label: 'Area (OSM/DataV polygon)', value: district.areaKm2 ? `${district.areaKm2.toFixed(1)} km²` : 'Not available' },
        { label: 'Mapped buildings', value: district.stats.buildings.toLocaleString('en') },
        { label: 'Named POIs', value: district.stats.pois.toLocaleString('en') },
        { label: 'Named road segments', value: district.stats.roads.toLocaleString('en') },
        { label: 'Centre (WGS84)', value: `${district.centerLonLat[0].toFixed(5)}, ${district.centerLonLat[1].toFixed(5)}` },
      ],
      source: 'DataV GeoAtlas (GCJ-02 → WGS84) · OpenStreetMap via OpenFreeMap',
      note: 'Subdistrict polygons are not bundled; OSM street-boundary lines are available as a separate layer.',
    }
  }

  function selectionForEntry(entry: SearchEntry): Selection {
    if (entry.type === 'district') {
      const district = admin.districts.find(item => item.name === entry.name)
      if (district) return selectionForDistrict(district)
      const zone = admin.functionalZones.find(item => item.name === entry.name)
      if (zone) {
        return {
          kind: 'zone', title: zone.name, subtitle: zone.nameEn,
          fields: [
            { label: 'Type', value: 'Functional zone' },
            { label: 'Area (OSM polygon)', value: zone.areaKm2 ? `${zone.areaKm2.toFixed(1)} km²` : 'Not available' },
            { label: 'Mapped buildings', value: zone.stats ? zone.stats.buildings.toLocaleString('en') : 'Not available' },
            { label: 'Named POIs', value: zone.stats ? zone.stats.pois.toLocaleString('en') : 'Not available' },
            { label: 'Centre (WGS84)', value: `${zone.centerLonLat[0].toFixed(5)}, ${zone.centerLonLat[1].toFixed(5)}` },
          ],
          source: 'OpenStreetMap relation 3536166 (ODbL) · DataV administrative context',
          note: zone.note,
        }
      }
    }
    if (entry.type === 'poi') {
      return {
        kind: 'poi', title: entry.name, subtitle: `${CATEGORY_LABEL[entry.category] ?? entry.category} · ${entry.class ?? ''}${entry.subclass ? ` / ${entry.subclass}` : ''}`,
        fields: [
          { label: 'District', value: entry.district ?? 'Not inside a bundled district polygon' },
          { label: 'Coordinates (WGS84)', value: `${entry.lon.toFixed(5)}, ${entry.lat.toFixed(5)}` },
          { label: 'Phone', value: 'Not provided by the vector-tile source' },
          { label: 'Opening hours', value: 'Not provided by the vector-tile source' },
          { label: 'Street address', value: 'Not provided by the vector-tile source' },
        ],
        source: 'OpenStreetMap POI via OpenFreeMap vector tiles (ODbL)',
        note: 'Only fields present in the source are shown. Missing fields are not inferred.',
        coordinates: [entry.lon, entry.lat],
      }
    }
    if (entry.type === 'road') {
      return {
        kind: 'road', title: entry.name, subtitle: CLASS_LABEL[entry.category] ?? entry.category,
        fields: [
          { label: 'Road class', value: entry.category },
          { label: 'Length of mapped segment', value: entry.length ? `${Math.round(entry.length)} m` : 'Not available' },
          { label: 'District', value: entry.district ?? 'Not inside a bundled district polygon' },
          { label: 'Coordinates (WGS84)', value: `${entry.lon.toFixed(5)}, ${entry.lat.toFixed(5)}` },
        ],
        source: 'OpenStreetMap named road via OpenFreeMap vector tiles (ODbL)',
        coordinates: [entry.lon, entry.lat],
      }
    }
    return {
      kind: 'place', title: entry.name, subtitle: entry.category,
      fields: [
        { label: 'Place class', value: entry.category },
        { label: 'Rank', value: entry.rank ? String(entry.rank) : 'Not available' },
        { label: 'Coordinates (WGS84)', value: `${entry.lon.toFixed(5)}, ${entry.lat.toFixed(5)}` },
      ],
      source: 'OpenStreetMap place node via OpenFreeMap vector tiles (ODbL)',
      coordinates: [entry.lon, entry.lat],
    }
  }

  function focusEntry(entry: SearchEntry) {
    const distance = entry.type === 'district' ? 11000 : entry.type === 'place' ? 2600 : entry.type === 'road' ? 3000 : 280
    camera.focus(entry.x, entry.z, distance)
    selection = selectionForEntry(entry)
    selectedDistrict = admin.districts.find(item => item.name === entry.name)
    selectedBuilding = selectedPoi = selectedRoad = undefined
    if (selectedDistrict) {
      const local = adminLocal.find(item => item.district === selectedDistrict)
      if (local) {
        const coords = local.parts.flatMap(ring => ring.flatMap(([x, z]) => [x, z]))
        if (coords.length >= 4) setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
      }
    } else if (entry.type === 'poi') {
      const [x, z] = project(entry.lon, entry.lat)
      setSelectionMesh(buildCircleOutline(x, terrain.heightAt(x, z) + 1.2, z, 22))
    } else {
      const [x, z] = project(entry.lon, entry.lat)
      setSelectionMesh(buildCircleOutline(x, terrain.heightAt(x, z) + 2, z, 18))
    }
    callbacks.onSelect(selection)
  }

  function focusDistrict(name: string) {
    const district = admin.districts.find(item => item.name === name)
    if (district) {
      camera.focus(district.center[0], district.center[1], 11000)
      selection = selectionForDistrict(district)
      selectedDistrict = district
      selectedBuilding = selectedPoi = selectedRoad = undefined
      const local = adminLocal.find(item => item.district === district)
      if (local) {
        const coords = local.parts.flatMap(ring => ring.flatMap(([x, z]) => [x, z]))
        if (coords.length >= 4) setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
      }
      callbacks.onSelect(selection)
      return
    }
    const zone = admin.functionalZones.find(item => item.name === name)
    if (zone) {
      camera.focus(zone.center[0], zone.center[1], 9000)
      selection = selectionForEntry({
        type: 'district', name: zone.name, en: zone.nameEn, category: 'functional zone',
        lon: zone.centerLonLat[0], lat: zone.centerLonLat[1], x: zone.center[0], z: zone.center[1],
      })
      selectedDistrict = undefined
      if (zone.rings?.length) {
        const coords = zone.rings.flatMap(ring => ring.flatMap(([lon, lat]) => {
          const [x, z] = project(lon, lat)
          return [x, z]
        }))
        setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
      } else {
        setSelectionMesh(buildCircleOutline(zone.center[0], terrain.heightAt(...zone.center) + 2, zone.center[1], 60))
      }
      callbacks.onSelect(selection)
    }
  }

  function selectAt(ndcX: number, ndcY: number) {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    const sx = (ndcX * .5 + .5) * width
    const sy = (.5 - ndcY * .5) * height
    const pointerScale = width / Math.max(1, camera.width)
    let bestPoi: { tile: TileEntry; poi: TileEntry['data']['p'][number]; point: [number, number, number]; distance: number } | undefined
    if (settings.pois) for (const tile of tiles.values()) {
      for (const poi of tile.data.p) {
        const category = POI_CATEGORIES[poi[0]] ?? 'other'
        if (!(settings.poiMask & (CATEGORY_BIT[category] ?? 0))) continue
        const x = tile.origin[0] + poi[4] * .1
        const z = tile.origin[1] + poi[5] * .1
        const y = terrain.heightAt(x, z) + 1.2
        const projected = camera.project(x, y, z)
        if (!projected) continue
        const distance = Math.hypot(projected.x * pointerScale - sx, projected.y * pointerScale - sy)
        if (distance < 15 && (!bestPoi || distance < bestPoi.distance)) {
          bestPoi = { tile, poi, point: [x, y, z], distance }
        }
      }
    }
    if (bestPoi) {
      const names = bestPoi.tile.data.n
      const name = names[bestPoi.poi[3]]
      const klass = names[bestPoi.poi[1]]
      const subclass = bestPoi.poi[2] >= 0 ? names[bestPoi.poi[2]] : ''
      const category = POI_CATEGORIES[bestPoi.poi[0]] ?? 'other'
      const [lon, lat] = unproject(bestPoi.point[0], bestPoi.point[2])
      const district = adminLocal.find(item => item.parts.some(ring => pointInRing(bestPoi!.point[0], bestPoi!.point[2], ring)) && !item.holes.some(ring => pointInRing(bestPoi!.point[0], bestPoi!.point[2], ring)))?.district
      selection = {
        kind: 'poi', title: name, subtitle: `${CATEGORY_LABEL[category] ?? category} · ${klass}${subclass ? ` / ${subclass}` : ''}`,
        fields: [
          { label: 'District', value: district?.name ?? 'Not inside a bundled district polygon' },
          { label: 'Coordinates (WGS84)', value: `${lon.toFixed(5)}, ${lat.toFixed(5)}` },
          { label: 'Phone', value: 'Not provided by the vector-tile source' },
          { label: 'Opening hours', value: 'Not provided by the vector-tile source' },
          { label: 'Street address', value: 'Not provided by the vector-tile source' },
        ],
        source: 'OpenStreetMap POI via OpenFreeMap vector tiles (ODbL)',
        note: 'Only fields present in the source are shown. Missing fields are not inferred.',
        coordinates: [lon, lat],
      }
      selectedPoi = { tile: bestPoi.tile, poi: bestPoi.poi, point: bestPoi.point }
      selectedBuilding = selectedRoad = selectedDistrict = undefined
      setSelectionMesh(buildCircleOutline(bestPoi.point[0], bestPoi.point[1] + .2, bestPoi.point[2], 18))
      callbacks.onSelect(selection)
      return
    }

    const ground = camera.groundPoint(ndcX, ndcY)
    if (settings.buildings && ground) {
      for (const tile of tiles.values()) {
        const scale = camera.distance > 3000 ? 2.2 : .25
        const list = camera.distance > 3000 ? tile.data.bl : tile.data.b
        for (const building of list) {
          const rings = decodeRings(building[3], .1).map(ring => ring.map(([x, z]) => [tile.origin[0] + x, tile.origin[1] + z] as [number, number]))
          if (!rings.length || !pointInRing(ground[0], ground[1], rings[0])) continue
          if (rings.slice(1).some(ring => pointInRing(ground[0], ground[1], ring))) continue
          const height = building[0] / 10
          const base = terrain.heightAt(ground[0], ground[1])
          const area = polygonArea(rings[0])
          selection = {
            kind: 'building', title: 'OSM building footprint', subtitle: `${height.toFixed(1)} m · ${area.toFixed(0)} m² footprint`,
            fields: [
              { label: 'Rendered height', value: `${height.toFixed(1)} m` },
              { label: 'Minimum height', value: `${(building[1] / 10).toFixed(1)} m` },
              { label: 'Footprint area', value: `${area.toFixed(0)} m²` },
              { label: 'Height source', value: 'OpenMapTiles render_height derived from OSM height/levels; may be estimated.' },
              { label: 'Material source', value: 'Procedural estimate — the vector-tile building schema has no facade material tags.' },
              { label: 'Building name', value: 'Not present in the vector-tile building schema' },
              { label: 'Tile', value: `${tile.info.z}/${tile.info.x}/${tile.info.y}` },
            ],
            source: 'OpenStreetMap building footprint via OpenFreeMap vector tiles (ODbL)',
            note: 'OSM building coverage is incomplete; this is a mapped footprint, not a complete cadastral record. Facade materials are procedural estimates because the tile schema has no material tags.',
            coordinates: unproject(ground[0], ground[1]),
          }
          selectedBuilding = { tile, rings, height, minHeight: building[1] / 10, area }
          selectedPoi = selectedRoad = selectedDistrict = undefined
          setSelectionMesh(buildBuildingOutline(rings, [0, 0], terrain, base + height))
          callbacks.onSelect(selection)
          return
        }
      }
    }

    if (settings.roads && ground) {
      let bestRoad: { tile: TileEntry; road: [string, number, number, number, ...number[]]; distance: number } | undefined
      for (const tile of tiles.values()) {
        for (const road of tile.data.rn) {
          const count = road[3]
          const coords = road.slice(4) as number[]
          let previous: { x: number; y: number } | undefined
          for (let i = 0; i < count; i++) {
            const x = tile.origin[0] + coords[i * 2] * .1
            const z = tile.origin[1] + coords[i * 2 + 1] * .1
            const projected = camera.project(x, terrain.heightAt(x, z) + .4, z)
            if (!projected) { previous = undefined; continue }
            const current = { x: projected.x * pointerScale, y: projected.y * pointerScale }
            if (previous) {
              const distance = distanceToSegment(sx, sy, previous.x, previous.y, current.x, current.y)
              if (distance < 8 && (!bestRoad || distance < bestRoad.distance)) bestRoad = { tile, road, distance }
            }
            previous = current
          }
        }
      }
      if (bestRoad) {
        const name = bestRoad.tile.data.n[bestRoad.road[2]]
        const klass = bestRoad.road[0]
        const mid = bestRoad.road[3] >> 1
        const roadCoords = bestRoad.road.slice(4) as number[]
        const lonLat = unproject(
          bestRoad.tile.origin[0] + roadCoords[mid * 2] * .1,
          bestRoad.tile.origin[1] + roadCoords[mid * 2 + 1] * .1,
        )
        selection = {
          kind: 'road', title: name || 'Unnamed OSM road', subtitle: CLASS_LABEL[klass] ?? klass,
          fields: [
            { label: 'Road class', value: klass },
            { label: 'Coordinates (WGS84)', value: `${lonLat[0].toFixed(5)}, ${lonLat[1].toFixed(5)}` },
            { label: 'District', value: adminLocal.find(item => item.parts.some(ring => pointInRing(ground[0], ground[1], ring)))?.district.name ?? 'Not inside a bundled district polygon' },
          ],
          source: 'OpenStreetMap named road via OpenFreeMap vector tiles (ODbL)',
          coordinates: lonLat,
        }
        selectedRoad = { tile: bestRoad.tile, road: bestRoad.road }
        selectedBuilding = selectedPoi = selectedDistrict = undefined
        const coords: number[] = []
        for (let i = 0; i < bestRoad.road[3]; i++) {
          coords.push(bestRoad.tile.origin[0] + roadCoords[i * 2] * .1, bestRoad.tile.origin[1] + roadCoords[i * 2 + 1] * .1)
        }
        setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
        callbacks.onSelect(selection)
        return
      }
    }

    if (settings.districts && ground) {
      const zone = admin.functionalZones.find(item => item.rings?.some(ring => pointInRing(ground[0], ground[1], ring.map(([lon, lat]) => project(lon, lat)))))
      if (zone) {
        selection = selectionForEntry({
          type: 'district', name: zone.name, en: zone.nameEn, category: 'functional zone',
          lon: zone.centerLonLat[0], lat: zone.centerLonLat[1], x: zone.center[0], z: zone.center[1],
        })
        selectedDistrict = undefined
        if (zone.rings?.length) {
          const coords = zone.rings.flatMap(ring => ring.flatMap(([lon, lat]) => {
            const [x, z] = project(lon, lat)
            return [x, z]
          }))
          setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
        }
        callbacks.onSelect(selection)
        return
      }
      const district = adminLocal.find(item => item.parts.some(ring => pointInRing(ground[0], ground[1], ring)) && !item.holes.some(ring => pointInRing(ground[0], ground[1], ring)))
      if (district) {
        selection = selectionForDistrict(district.district)
        selectedDistrict = district.district
        selectedBuilding = selectedPoi = selectedRoad = undefined
        const coords = district.parts.flatMap(ring => ring.flatMap(([x, z]) => [x, z]))
        if (coords.length >= 4) setSelectionMesh(buildLines([[9, coords.length / 2, ...coords] as [number, number, ...number[]]], [0, 0], terrain, 1))
        callbacks.onSelect(selection)
        return
      }
    }
    clearSelection()
  }

  function updateTiles() {
    desired.clear()
    if (camera.distance > 22000) return
    const radius = camera.mode === '2D' ? camera.distance * .95 : camera.distance * .78
    const candidates = tileMeta
      .map(tile => ({ tile, distance: Math.hypot(tile.center[0] - camera.target[0], tile.center[1] - camera.target[1]) }))
      .filter(item => item.distance < radius + 2200)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 38)
    for (const item of candidates) {
      const key = `${item.tile.z}/${item.tile.x}/${item.tile.y}`
      desired.add(key)
      if (!tiles.has(key) && !loading.has(key)) void loadTileEntry(item.tile, key)
    }
    if (tiles.size > 42) {
      const sorted = [...tiles.entries()].sort((a, b) => {
        const da = Math.hypot(a[1].origin[0] - camera.target[0], a[1].origin[1] - camera.target[1])
        const db = Math.hypot(b[1].origin[0] - camera.target[0], b[1].origin[1] - camera.target[1])
        return db - da
      })
      for (const [key, tile] of sorted) {
        if (desired.has(key)) continue
        releaseTile(tile)
        tiles.delete(key)
        if (tiles.size <= 36) break
      }
    }
  }

  async function loadTileEntry(info: ManifestTile, key: string) {
    loading.add(key)
    loadingCount++
    try {
      const data = await loadTile(info.file, signal)
      if (signal.aborted) return
      const origin = tileOrigin(info.z, info.x, info.y)
      const entry: TileEntry = {
        info, origin, data,
        buildings: uploadMesh(gpu, `${key} buildings`, buildBuildings(data.b, origin, terrain)),
        buildingsLow: uploadMesh(gpu, `${key} low buildings`, buildBuildings(data.bl, origin, terrain)),
        roads: uploadMesh(gpu, `${key} roads`, buildRoads(data.r, origin, terrain)),
        water: uploadMesh(gpu, `${key} water`, buildWater(data.w, origin)),
        green: uploadMesh(gpu, `${key} green`, buildGreen(data.g, origin, terrain)),
        lines: uploadMesh(gpu, `${key} street boundaries`, buildLines(data.l, origin, terrain)),
        pois: uploadMesh(gpu, `${key} POIs`, buildPois(data.p, origin, terrain)),
        trees: uploadMesh(gpu, `${key} trees`, buildTrees(data.g, origin, terrain)),
        poiCount: data.p.length,
      }
      tiles.set(key, entry)
    } catch (error) {
      if (!signal.aborted) console.warn(`Shenzhen tile ${key} failed`, error)
    } finally {
      loading.delete(key)
      loadingCount--
    }
  }

  function releaseTile(tile: TileEntry) {
    releaseMesh(gpu, tile.buildings)
    releaseMesh(gpu, tile.buildingsLow)
    releaseMesh(gpu, tile.roads)
    releaseMesh(gpu, tile.water)
    releaseMesh(gpu, tile.green)
    releaseMesh(gpu, tile.lines)
    releaseMesh(gpu, tile.pois)
    releaseMesh(gpu, tile.trees)
  }

  function visibleCounts() {
    let buildings = 0
    let pois = 0
    for (const tile of tiles.values()) {
      buildings += tile.data.b.length
      pois += tile.poiCount
    }
    if (camera.distance > 12000 || !tiles.size) {
      buildings = Math.max(buildings, overview.buildings.length)
      pois = Math.max(pois, overview.clusters.reduce((sum, cluster) => sum + cluster[3], 0))
    }
    return { buildings, pois }
  }

  function status(): SceneStatus {
    const counts = visibleCounts()
    return {
      level: camera.level,
      lod: camera.lod,
      zoom: camera.zoom,
      buildings: counts.buildings,
      pois: counts.pois,
      loadedTiles: tiles.size,
      totalTiles: manifest.tiles.length,
      loading: loadingCount > 0,
      mode: camera.mode,
      detailAvailable: tiles.size > 0,
    }
  }

  function publishStatus(now: number, force = false) {
    if (!force && now - lastStatus < 250) return
    lastStatus = now
    const value = status()
    const key = `${value.level}/${value.zoom.toFixed(1)}/${value.buildings}/${value.pois}/${value.loadedTiles}/${value.loading}/${value.mode}`
    if (key !== lastStatusKey) {
      lastStatusKey = key
      callbacks.onStatus(value)
    }
  }

  function buildLabels() {
    if (!settings.labels) {
      callbacks.onLabels([])
      return
    }
    const cssWidth = Math.max(1, canvas.clientWidth)
    const cssHeight = Math.max(1, canvas.clientHeight)
    const scaleX = cssWidth / Math.max(1, camera.width)
    const scaleY = cssHeight / Math.max(1, camera.height)
    const candidates: MapLabel[] = []
    for (const district of admin.districts) {
      const p = camera.project(district.center[0], terrain.heightAt(...district.center) + 40, district.center[1])
      if (p) candidates.push({
        id: `district-${district.adcode}`, kind: 'district', title: district.name, category: district.nameEn,
        x: p.x * scaleX, y: p.y * scaleY, priority: 100,
        entry: { type: 'district', name: district.name, en: district.nameEn, category: 'district', lon: district.centerLonLat[0], lat: district.centerLonLat[1], x: district.center[0], z: district.center[1], adcode: district.adcode },
      })
    }
    for (const zone of admin.functionalZones) {
      const p = camera.project(zone.center[0], terrain.heightAt(...zone.center) + 40, zone.center[1])
      if (p) candidates.push({
        id: `zone-${zone.name}`, kind: 'district', title: zone.name, category: 'functional zone',
        x: p.x * scaleX, y: p.y * scaleY, priority: 95,
        entry: { type: 'district', name: zone.name, en: zone.nameEn, category: 'functional zone', lon: zone.centerLonLat[0], lat: zone.centerLonLat[1], x: zone.center[0], z: zone.center[1] },
      })
    }
    if (camera.distance > 12000) {
      for (const place of overview.places) {
        if (place.rank > (camera.distance > 20000 ? 10 : 15)) continue
        const p = camera.project(place.x, terrain.heightAt(place.x, place.z) + 25, place.z)
        if (p) candidates.push({
          id: `place-${place.name}-${place.x}`, kind: 'place', title: place.name, category: place.class,
          x: p.x * scaleX, y: p.y * scaleY, priority: 70 - place.rank,
          entry: { type: 'place', name: place.name, en: place.en, category: place.class, lon: place.lon, lat: place.lat, x: place.x, z: place.z, rank: place.rank },
        })
      }
      let clusterLabels = 0
    for (const [x, z, category, count] of overview.clusters) {
        if (count < 60 || clusterLabels >= 6) continue
        clusterLabels++
        const p = camera.project(x, terrain.heightAt(x, z) + 30, z)
        if (p) candidates.push({
          id: `cluster-${x}-${z}-${category}`, kind: 'poi', title: `${count} mapped POIs`, category: CATEGORY_LABEL[category] ?? category,
          x: p.x * scaleX, y: p.y * scaleY, priority: 40,
        })
      }
    } else {
      for (const tile of tiles.values()) {
        for (const poi of tile.data.p) {
          if (poi[6] > (camera.distance > 5000 ? 1 : 5)) continue
          const x = tile.origin[0] + poi[4] * .1
          const z = tile.origin[1] + poi[5] * .1
          const p = camera.project(x, terrain.heightAt(x, z) + 2, z)
          if (!p) continue
          const name = tile.data.n[poi[3]]
          const category = POI_CATEGORIES[poi[0]] ?? 'other'
          if (!(settings.poiMask & (CATEGORY_BIT[category] ?? 0))) continue
          candidates.push({
            id: `poi-${tile.info.x}-${tile.info.y}-${poi[3]}-${poi[4]}-${poi[5]}`, kind: 'poi', title: name,
            category: CATEGORY_LABEL[category] ?? category, x: p.x * scaleX, y: p.y * scaleY, priority: 50 - poi[6],
            entry: { type: 'poi', name, en: '', category, class: tile.data.n[poi[1]], subclass: poi[2] >= 0 ? tile.data.n[poi[2]] : '', lon: unproject(x, z)[0], lat: unproject(x, z)[1], x, z, rank: poi[6] },
          })
        }
        if (camera.distance < 2500) {
          for (const road of tile.data.rn) {
            const count = road[3]
            const mid = count >> 1
            const coords = road.slice(4) as number[]
            const x = tile.origin[0] + coords[mid * 2] * .1
            const z = tile.origin[1] + coords[mid * 2 + 1] * .1
            const p = camera.project(x, terrain.heightAt(x, z) + 1, z)
            if (!p) continue
            const name = tile.data.n[road[2]]
            const lonLat = unproject(x, z)
            candidates.push({
              id: `road-${tile.info.x}-${tile.info.y}-${road[2]}-${x}`, kind: 'road', title: name, category: CLASS_LABEL[road[0]] ?? road[0],
              x: p.x * scaleX, y: p.y * scaleY, priority: 28,
              entry: { type: 'road', name, en: '', category: road[0], lon: lonLat[0], lat: lonLat[1], x, z },
            })
          }
        }
      }
    }
    candidates.sort((a, b) => b.priority - a.priority)
    const kept: MapLabel[] = []
    const boxes: { x1: number; y1: number; x2: number; y2: number }[] = []
    const labelCap = camera.distance > 12000 ? 18 : camera.distance > 5000 ? 18 : 30
    for (const label of candidates) {
      if (kept.length >= labelCap) break
      if (label.x < 8 || label.x > cssWidth - 8 || label.y < 8 || label.y > cssHeight - 8) continue
      const width = Math.min(220, Math.max(36, label.title.length * 12 + 18))
      const box = { x1: label.x - width / 2, y1: label.y - 10, x2: label.x + width / 2, y2: label.y + 10 }
      if (boxes.some(other => !(box.x2 < other.x1 || box.x1 > other.x2 || box.y2 < other.y1 || box.y1 > other.y2))) continue
      boxes.push(box)
      kept.push(label)
    }
    callbacks.onLabels(kept)
  }

  function updateUniforms(frame: SceneFrame) {
    const time = frame.time
    const sun = vec3.normalize(vec3.create(), [-.52 + Math.sin(time * .045) * .18, .82, .38])
    uniformData.set(camera.vp, 0)
    uniformData.set(camera.eye, 16)
    uniformData[19] = time
    uniformData.set(sun, 20)
    uniformData[23] = settings.night ? .26 : 1.05
    uniformData[24] = time
    uniformData[25] = settings.night
    uniformData[26] = camera.mode === '2D' ? 1 : 0
    uniformData[27] = settings.poiMask
    uniformData[28] = frame.width
    uniformData[29] = frame.height
    uniformData[30] = camera.distance > 12000 ? .62 : camera.distance > 5000 ? .55 : camera.distance > 2000 ? .75 : 1
    uniformData[31] = camera.distance > 15000 ? .35 : camera.distance > 5000 ? .58 : .85
    device.queue.writeBuffer(uniform, 0, uniformData)
  }

  const api: ShenzhenApi = {
    focus: focusEntry,
    focusDistrict,
    resetView: () => { camera.reset(); clearSelection() },
    setMode: mode => camera.setMode(mode),
    zoomBy: factor => camera.zoomBy(factor),
    zoomAt: (factor, x, y) => camera.zoomAt(factor, x, y),
    focusSelection: () => {
      if (!selection) return
      if (selection.kind === 'district') { focusDistrict(selection.title); return }
      if (selection.kind === 'zone') { focusDistrict(selection.title); return }
      const coords = selection.coordinates
      if (!coords) return
      const [x, z] = project(coords[0], coords[1])
      const distance = selection.kind === 'building' ? 420 : selection.kind === 'poi' ? 260 : 2600
      camera.focus(x, z, distance, selection.kind === 'building' ? .24 : .55)
    },
    selectAt,
    selectLabel: label => { if (label.entry) focusEntry(label.entry) },
    clearSelection,
    status,
  }
  callbacks.onApi(api)
  callbacks.onStatus(status())

  return {
    frame(encoder, target, frame) {
      camera.update(frame, (x, z) => terrain.heightAt(x, z))
      updateUniforms(frame)
      updateTiles()
      const useOverview = camera.distance > 12000 || !tiles.size
      const waterDetail = camera.distance <= 6000 && tiles.size > 0
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: depth(frame.width, frame.height), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      })
      pass.setBindGroup(0, sceneGroup)
      pass.setPipeline(skyPipeline)
      pass.draw(3)
      if (settings.terrain) {
        pass.setPipeline(terrainPipeline)
        drawMesh(pass, terrainMesh)
      }
      if (settings.heat && useOverview && overviewClusters.count) {
        pass.setPipeline(heatPipeline)
        pass.setVertexBuffer(0, overviewClusters.vertex)
        pass.draw(6, overviewClusters.count)
      }

      if (settings.green) {
        pass.setPipeline(treePipeline)
        if (useOverview) drawMesh(pass, overviewTrees)
        else for (const tile of tiles.values()) drawMesh(pass, tile.trees)
      }
      if (settings.water) {
        pass.setPipeline(flatPipeline)
        if (waterDetail) for (const tile of tiles.values()) drawMesh(pass, tile.water)
        else drawMesh(pass, overviewWater)
      }
      if (settings.green) {
        pass.setPipeline(flatPipeline)
        if (waterDetail) for (const tile of tiles.values()) drawMesh(pass, tile.green)
        else drawMesh(pass, overviewGreen)
      }
      if (settings.roads) {
        pass.setPipeline(roadPipeline)
        if (useOverview) drawMesh(pass, overviewRoads)
        else for (const tile of tiles.values()) drawMesh(pass, tile.roads)
      }
      if (settings.buildings) {
        pass.setPipeline(buildingPipeline)
        pass.setBindGroup(1, facadeGroup)
        if (useOverview) drawMesh(pass, overviewBuildings)
        else {
          const low = camera.distance > 3000
          for (const tile of tiles.values()) drawMesh(pass, low ? tile.buildingsLow : tile.buildings)
        }
      }
      if (settings.districts) {
        pass.setPipeline(linePipeline)
        drawMesh(pass, adminLines)
      }
      if (settings.streets && !useOverview) {
        pass.setPipeline(linePipeline)
        for (const tile of tiles.values()) drawMesh(pass, tile.lines)
      }
      if (selectionMesh) {
        pass.setPipeline(linePipeline)
        drawMesh(pass, selectionMesh)
      }
      if (settings.pois) {
        pass.setPipeline(poiPipeline)
        if (useOverview) {
          const clusters = overviewClusters
          if (clusters.count) {
            pass.setVertexBuffer(0, clusters.vertex)
            pass.draw(6, clusters.count)
          }
        } else {
          const limit = camera.distance > 5000 ? 6 : camera.distance > 2000 ? 70 : 300
          for (const tile of tiles.values()) {
            if (!tile.pois.count) continue
            pass.setVertexBuffer(0, tile.pois.vertex)
            pass.draw(6, Math.min(tile.pois.count, limit))
          }
        }
      }
      pass.end()

      const now = performance.now()
      publishStatus(now)
      if (now - lastLabels > 140) {
        lastLabels = now
        buildLabels()
      }
    },
    reset() {
      camera.reset()
      clearSelection()
    },
    resetView() {
      camera.reset()
      clearSelection()
    },
    pick(x, y) {
      selectAt(x, y)
    },
    readout() {
      const value = status()
      return `${value.level} · ${value.buildings.toLocaleString('en')} buildings · ${value.pois.toLocaleString('en')} POIs`
    },
    population() {
      const counts = visibleCounts()
      return { count: counts.buildings, label: 'Buildings' }
    },
  }
}
