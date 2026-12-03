import { vec3 } from 'gl-matrix'
import { createDepthView, depthFormat, uploadBuffer } from '../../gpu/mesh'
import type { GpuScene } from '../../gpu/scene'
import { compileWGSL } from '../../gpu/WebGPUContext'
import type { WebGPUContext } from '../../gpu/WebGPUContext'
import { createCamera } from './camera'
import type { CameraInput } from './camera'
import { inRing } from './data'
import type { Axis, Position } from './data'
import { material, Mesh, pickVolume, rectangle, vertexFloats } from './mesh'
import type { Layer, World } from './mesh'
import { pickModel } from './modelPicking'
import { createModelRenderer } from './modelRenderer'
import type { TextureState } from './modelRenderer'
import shaderCode from './scene.wgsl?raw'

const axisIndex = { x: 0, y: 1, z: 2 }

export interface ViewerSettings extends CameraInput {
  world: World
  selected: string
  night: boolean
  axis: Axis
  cut: number
  roof: boolean
  shell: boolean
  structure: boolean
  furniture: boolean
  sourceMaterials: boolean
  sourceFurniture: boolean
  schematicFacade: boolean
  demoLighting: boolean
  hiddenParts: ReadonlySet<string>
}

export interface ViewStatus {
  lod: number
  position: Position
  space: string
  bearing: number
  pitch: number
  camera: Position
  labels: { id: string; x: number; y: number }[]
}

export type ViewerApi = Pick<ReturnType<typeof createCamera>, 'reset' | 'focus' | 'orient' | 'zoom' | 'look' | 'place'> & {
  setWorld(world: World): void
}

interface Callbacks {
  api(next: ViewerApi): void
  select(id: string): void
  status(next: ViewStatus): void
  textures(state: TextureState): void
}

export async function createKexingScene(gpu: WebGPUContext, options: ViewerSettings, callbacks: Callbacks): Promise<GpuScene> {
  const { device, resources, signal } = gpu
  const shader = await compileWGSL(device, 'Kexing architectural materials', shaderCode)
  signal.throwIfAborted()
  const uniformData = new Float32Array(32)
  const uniform = resources.own(device.createBuffer({
    label: 'Kexing camera and layers', size: uniformData.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))
  const layout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
  })
  const bindings = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uniform } }] })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const meshLayout: GPUVertexBufferLayout = {
    arrayStride: vertexFloats * 4, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x3' },
      { shaderLocation: 3, offset: 36, format: 'float32x4' },
    ],
  }
  const makePipeline = (entryPoint: string, blend?: GPUBlendState, vertexEntry = 'vs') => device.createRenderPipelineAsync({
    label: `Kexing ${entryPoint}${blend ? ' glass' : ''}`, layout: pipelineLayout,
    vertex: {
      module: shader, entryPoint: vertexEntry,
      buffers: vertexEntry === 'vs_instances' ? [meshLayout, {
        arrayStride: 12, stepMode: 'instance', attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x3' }],
      }] : [meshLayout],
    },
    fragment: { module: shader, entryPoint, targets: [{ format: gpu.format, blend }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: !blend, depthCompare: 'less' },
    primitive: { topology: 'triangle-list' },
  })
  const alphaBlend = { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' } as const
  const [ground, structure, glass, instances, imported] = await Promise.all([
    makePipeline('ground'), makePipeline('structure'),
    makePipeline('structure', { color: alphaBlend, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }),
    makePipeline('structure', undefined, 'vs_instances'),
    createModelRenderer(gpu, layout, callbacks.textures),
  ])
  signal.throwIfAborted()
  const camera = createCamera(options.world)
  const depth = createDepthView(gpu)
  const upload = (name: string, data: Float32Array<ArrayBuffer>) => data.length ? ({
    buffer: uploadBuffer(gpu, `Kexing ${name}`, data, GPUBufferUsage.VERTEX),
    vertexCount: data.length / vertexFloats,
  }) : undefined
  const layers = new Map<Layer, ReturnType<typeof upload>>()
  const player = new Mesh()
  player.box([-.23, -.97, .23, .23], -1.55, -.36, material(0xdbe7a1, 7, .58, 0, .16))
  player.box([-.14, -.14, .14, .14], -.33, -.03, material(0xf1f7d5, 7, .7, 0, .22))
  const avatar = upload('roaming marker', player.packed())
  const screen = vec3.create()
  let highlight: ReturnType<typeof upload>
  let instanceBatch: { mesh: NonNullable<ReturnType<typeof upload>>; transforms: GPUBuffer } | undefined
  let world = options.world
  let selected = ''
  let lastStatus = -1
  let frameDrawn = false

  function release(batch: ReturnType<typeof upload>) {
    if (batch) resources.release(batch.buffer)
  }

  function getLayer(layer: Layer) {
    const build = world.layers[layer]
    if (!layers.has(layer) && build) layers.set(layer, upload(`${world.id} ${layer}`, build()))
    return layers.get(layer)
  }

  function cutAt() {
    const [west, north, east, south] = world.bounds
    if (options.axis === 'x') return west + (east - west) * options.cut
    if (options.axis === 'z') return north + (south - north) * options.cut
    return world.floor + ((world.sectionTop ?? world.flyLimit) - world.floor) * options.cut
  }

  function selectVolume() {
    release(highlight)
    highlight = undefined
    const mesh = new Mesh()
    const style = material(0xe9fba0, 0, .9, 0, .9)
    const thing = world.volumes.find(item => item.id === selected)
    if (thing) mesh.outline(thing.points, thing.top + .04, world.id === 'campus' ? 1.25 : .10, style)
    else if (world.import && !options.hiddenParts.has(selected)) {
      const [x, y, z] = world.import.translation
      for (const chunk of world.import.chunks) {
        const part = chunk.parts.find(item => item.id === selected)
        if (!part || !options.sourceFurniture && part.type.startsWith('IfcFurniture')) continue
        const [[west, , north], [east, top, south]] = part.bounds
        mesh.outline(rectangle([west + x - .025, north + z - .025, east + x + .025, south + z + .025]), y + top + .04, .065, style)
      }
    }
    highlight = upload('selection outline', mesh.packed())
  }

  function setWorld(next: World) {
    if (world === next) return
    world = next
    for (const layer of layers.values()) release(layer)
    layers.clear()
    if (instanceBatch) {
      release(instanceBatch.mesh)
      resources.release(instanceBatch.transforms)
      instanceBatch = undefined
    }
    release(highlight)
    highlight = undefined
    camera.setWorld(world)
    if (options.selected) {
      const thing = world.volumes.find(volume => volume.id === options.selected)
      if (thing) camera.focus(thing)
    }
    selected = '\0'
    lastStatus = -1
    frameDrawn = false
  }

  callbacks.api({ ...camera, setWorld })
  return {
    frame(encoder, target, frame) {
      setWorld(options.world)
      imported.setModel(world.import, options.sourceMaterials)
      const visibleSelection = options.hiddenParts.has(options.selected) ||
        !options.sourceFurniture && world.import?.chunks.some(chunk =>
          chunk.parts.some(part => part.id === options.selected && part.type.startsWith('IfcFurniture'))) ? '' : options.selected
      if (selected !== visibleSelection) {
        selected = visibleSelection
        selectVolume()
      }
      const view = camera.update(frame, options)
      const isCampus = world.id === 'campus'
      const isDemo = world.id === 'demo'
      const section = options.mode === 'section'
      const nearDetail = view.range < 12 && world.detailPoints?.some(([x, y, z]) =>
        (x - view.eye[0]) ** 2 + (y - view.eye[1]) ** 2 + (z - view.eye[2]) ** 2 < 3.2 ** 2)
      const campusDetail = !section && (view.range < 255 || Boolean(selected) && view.range < 490)
      const lod = isCampus ? Number(campusDetail) : (view.range >= 24 ? 2 : view.range >= 12 ? 3 : nearDetail ? 5 : 4)
      const night = Number(options.night)
      uniformData.set(view.vp)
      uniformData.set(view.eye, 16)
      uniformData.set([night, section ? axisIndex[options.axis] + 1 : 0, cutAt(), Number(isDemo)], 20)
      uniformData[27] = Number(options.demoLighting)
      uniformData[31] = Number(options.schematicFacade)
      uniformData.set(view.walker, 24)
      if (world.import) uniformData.set(world.import.translation, 28)
      device.queue.writeBuffer(uniform, 0, uniformData)
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: target, loadOp: 'clear', storeOp: 'store',
          clearValue: options.night ? [0.021, .039, .064, 1] : [.093, .142, .121, 1],
        }],
        depthStencilAttachment: {
          view: depth(frame.width, frame.height),
          depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1,
        },
      })
      const draw = (batch: ReturnType<typeof upload>) => {
        if (!batch) return
        pass.setVertexBuffer(0, batch.buffer)
        pass.draw(batch.vertexCount)
      }
      const walking = options.mode === 'walk' || options.mode === 'follow' || options.mode === 'fly'
      pass.setPipeline(ground)
      pass.setBindGroup(0, bindings)
      draw(getLayer('site'))
      if (options.mode === 'follow' && vec3.distance(view.eye, view.walker) > .35) draw(avatar)
      pass.setPipeline(structure)
      if (options.shell || walking) draw(getLayer('shell'))
      if (options.structure || walking) draw(getLayer('structure'))
      if (options.roof || walking) draw(getLayer('roof'))
      const drawDetails = isCampus ? campusDetail && (options.shell || walking) :
        (options.furniture || walking) && (lod >= 4 || view.range < 42 && frame.height / view.range > 13)
      if (drawDetails) {
        draw(getLayer('details'))
        const batch = world.instances
        if (batch?.transforms.length) {
          if (!instanceBatch) {
            const mesh = upload('detail prototype', batch.build())
            if (mesh) instanceBatch = { mesh, transforms: uploadBuffer(gpu, 'detail transforms', batch.transforms, GPUBufferUsage.VERTEX) }
          }
          if (instanceBatch) {
            pass.setPipeline(instances)
            pass.setVertexBuffer(0, instanceBatch.mesh.buffer)
            pass.setVertexBuffer(1, instanceBatch.transforms)
            pass.draw(instanceBatch.mesh.vertexCount, batch.transforms.length / 3)
            pass.setPipeline(structure)
          }
        }
      }
      if ((options.furniture || walking) && lod >= 5) draw(getLayer('fine'))
      else if (layers.has('fine') && view.range > 12) {
        release(layers.get('fine'))
        layers.delete('fine')
      }
      if (world.import) {
        imported.draw(pass, { eye: [view.eye[0], view.eye[1], view.eye[2]], vp: view.vp }, options.hiddenParts, options.sourceFurniture)
        pass.setPipeline(structure)
      }
      if (!isCampus || options.shell || walking) draw(highlight)
      if (world.layers.glass && (options.shell || walking)) {
        pass.setPipeline(glass)
        draw(getLayer('glass'))
      }
      pass.end()
      frameDrawn = true
      if (frame.time - lastStatus > .11) {
        lastStatus = frame.time
        const point = walking ? view.walker : view.eye
        const [x, y, z] = point
        const space = walking && isDemo && y <= world.floor + 2.8
          ? world.volumes.find(thing => inRing([x, z], thing.points))?.id ?? '' : ''
        const labels = !walking && !section && !frame.pointer.down ? world.labels?.flatMap(label => {
          const [sx, sy, depth] = vec3.transformMat4(screen, vec3.set(screen, ...label.position), view.vp)
          if (depth <= 0 || depth >= 1 || Math.abs(sx) >= .84 || Math.abs(sy) >= .79) return []
          const ray = camera.ray(sx, sy)
          const front = pickVolume(world.volumes, ray.origin, ray.direction, () => true)
          return !front || front === label.id ? [{ id: label.id, x: (1 + sx) * 50, y: (1 - sy) * 50 }] : []
        }) ?? [] : []
        callbacks.status({ lod, position: [x, y, z], space, bearing: view.bearing, pitch: view.pitch,
          camera: [view.eye[0], view.eye[1], view.eye[2]], labels })
      }
    },
    pick(x, y) {
      if (!frameDrawn || world !== options.world || world.id === 'campus' && !options.shell) return
      const { origin, direction } = camera.ray(x, y)
      const end = cutAt()
      const id = world.import ? pickModel(world.import, origin, direction, options.hiddenParts, options.sourceMaterials,
        options.sourceFurniture, options.mode === 'section' ? { axis: axisIndex[options.axis], offset: end } : undefined)
        : pickVolume(world.volumes, origin, direction,
        point => options.mode !== 'section' || point[axisIndex[options.axis]] <= end)
      if (id) callbacks.select(id)
    },
  }
}
