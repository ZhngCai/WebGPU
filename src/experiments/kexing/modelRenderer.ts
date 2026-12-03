import type { mat4 } from 'gl-matrix'
import { depthFormat, uploadBuffer } from '../../gpu/mesh'
import { compileWGSL } from '../../gpu/WebGPUContext'
import type { WebGPUContext } from '../../gpu/WebGPUContext'
import type { Position } from './data'
import { maps, modelStride } from './models'
import type { Aabb, ImportedWorld, PbrSurface } from './models'
import shaderCode from './model.wgsl?raw'

const mipCode = `
struct V { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) index: u32) -> V {
  let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return V(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv);
}
@group(0) @binding(0) var filtering: sampler;
@group(0) @binding(1) var source: texture_2d<f32>;
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(source, filtering, v.uv); }
`

export type TextureState = 'none' | 'loading' | 'ready' | 'limited' | 'failed'

function visibleChunks(matrix: mat4, offset: Position) {
  const row = (index: number, sign: number) => [0, 4, 8, 12].map(column => matrix[column + 3] + sign * matrix[column + index])
  const planes = [row(0, 1), row(0, -1), row(1, 1), row(1, -1),
    [matrix[2], matrix[6], matrix[10], matrix[14]], row(2, -1)]
  return (box: Aabb) => planes.every(([a, b, c, d]) =>
    a * (box[Number(a >= 0)][0] + offset[0]) + b * (box[Number(b >= 0)][1] + offset[1]) +
    c * (box[Number(c >= 0)][2] + offset[2]) + d >= 0)
}

export async function createModelRenderer(
  gpu: WebGPUContext, cameraLayout: GPUBindGroupLayout, report: (state: TextureState) => void,
) {
  const { device, resources, signal } = gpu
  const shader = await compileWGSL(device, 'Kexing source PBR', shaderCode)
  const mipShader = await compileWGSL(device, 'Kexing texture mips', mipCode)
  signal.throwIfAborted()
  const fragment = GPUShaderStage.FRAGMENT
  const colorLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: fragment, buffer: { type: 'uniform' } },
      { binding: 1, visibility: fragment, sampler: { type: 'filtering' } },
      ...maps.map((_, i) => ({ binding: i + 2, visibility: fragment, texture: { sampleType: 'float' as const } })),
    ],
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [cameraLayout, colorLayout] })
  const alphaMix = { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' } as const
  const pipeline = (translucent: boolean) => device.createRenderPipelineAsync({
    layout, label: translucent ? 'Kexing source opacity' : 'Kexing source materials',
    vertex: {
      module: shader, entryPoint: 'vs_model',
      buffers: [{ arrayStride: modelStride * 4, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
      ] }],
    },
    fragment: { module: shader, entryPoint: 'source_pbr', targets: [{
      format: gpu.format, ...(translucent ? { blend: { color: alphaMix,
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } } : {}),
    }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: !translucent, depthCompare: 'less' },
  })
  const mipPipeline = (format: GPUTextureFormat) => device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: mipShader, entryPoint: 'vs' },
    fragment: { module: mipShader, entryPoint: 'fs', targets: [{ format }] },
  })
  const [opaque, translucent, linearMip, srgbMip] = await Promise.all([
    pipeline(false), pipeline(true), mipPipeline('rgba8unorm'), mipPipeline('rgba8unorm-srgb'),
  ])
  signal.throwIfAborted()
  const sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat',
    minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 })
  const downsample = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })
  const textureUsage = GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING
  let white: GPUTextureView | undefined
  const placeholder = () => {
    if (white) return white
    const texture = resources.own(device.createTexture({
      label: 'Kexing untextured surface', size: [1, 1], format: 'rgba8unorm', usage: textureUsage,
    }))
    device.queue.writeTexture({ texture }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1])
    return white = texture.createView()
  }
  const geometry = new Map<string, GPUBuffer>()
  const textures = new Map<string, GPUTexture>()
  const materials = new Map<number, { uniform: GPUBuffer; bindings: GPUBindGroup }>()
  let active: ImportedWorld | undefined
  let controller: AbortController | undefined
  let useSource = true
  const rgbMap = (map: typeof maps[number]) => map === 'baseColor' || map === 'emissive'
  const textureKey = (file: string, srgb: boolean) => `${file}/${srgb}`

  function unlockMaterials() {
    controller?.abort()
    for (const texture of textures.values()) resources.release(texture)
    for (const item of materials.values()) resources.release(item.uniform)
    textures.clear()
    materials.clear()
  }

  function uploadTexture(image: ImageBitmap, srgb: boolean) {
    const size = [image.width, image.height] as const
    const mipLevelCount = 1 + Math.floor(Math.log2(Math.max(...size)))
    const texture = resources.own(device.createTexture({
      label: 'Kexing reviewed source texture', size, mipLevelCount, format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
      usage: textureUsage | GPUTextureUsage.RENDER_ATTACHMENT,
    }))
    device.queue.copyExternalImageToTexture({ source: image }, { texture }, size)
    if (mipLevelCount > 1) {
      const mip = srgb ? srgbMip : linearMip
      const encoder = device.createCommandEncoder()
      for (let i = 1; i < mipLevelCount; i++) {
        const view = (level: number) => texture.createView({ baseMipLevel: level, mipLevelCount: 1 })
        const bindings = device.createBindGroup({ layout: mip.getBindGroupLayout(0), entries: [
          { binding: 0, resource: downsample }, { binding: 1, resource: view(i - 1) },
        ] })
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: view(i), loadOp: 'clear', storeOp: 'store' }] })
        pass.setPipeline(mip)
        pass.setBindGroup(0, bindings)
        pass.draw(3)
        pass.end()
      }
      device.queue.submit([encoder.finish()])
    }
    return texture
  }

  async function loadTextures(world: ImportedWorld, request: AbortSignal) {
    const files = new Map<string, boolean>()
    for (const id of world.materialIds) {
      for (const map of maps) {
        const file = world.materials[id].maps[map]
        if (file) files.set(textureKey(file, rgbMap(map)), rgbMap(map))
      }
    }
    if (!files.size) return
    report('loading')
    let failed = false
    const requests = files.entries()
    // Only a few full-resolution images are decoded at a time.
    await Promise.all(Array.from({ length: Math.min(4, files.size) }, async () => {
      for (const [key, srgb] of requests) {
        if (request.aborted) return
        try {
          const image = await world.getTexture(key.split('/')[0], request)
          try {
            if (!request.aborted) textures.set(key, uploadTexture(image, srgb))
          } finally {
            image.close()
          }
        } catch {
          failed = true
        }
      }
    }))
    if (request.aborted) return
    for (const item of materials.values()) resources.release(item.uniform)
    materials.clear()
    report(failed ? 'failed' : 'ready')
  }

  function setModel(world: ImportedWorld | undefined, authored: boolean) {
    if (active === world && useSource === authored) return
    const resident = new Set(world?.chunks.map(chunk => chunk.id))
    for (const [key, buffer] of geometry) {
      if (resident.has(key) && active?.chunks.find(chunk => chunk.id === key)?.vertices ===
          world?.chunks.find(chunk => chunk.id === key)?.vertices) continue
      resources.release(buffer)
      geometry.delete(key)
    }
    active = world
    useSource = authored
    unlockMaterials()
    report('none')
    if (!world || !authored) return
    if (world.textureBudgetExceeded) {
      report('limited')
      return
    }
    controller = new AbortController()
    void loadTextures(world, AbortSignal.any([controller.signal, signal]))
  }

  function materialBindings(id: number, style: PbrSurface) {
    const entry = materials.get(id)
    if (entry) return entry.bindings
    const images = maps.map(map => {
      const file = style.maps[map]
      return file ? textures.get(textureKey(file, rgbMap(map)))?.createView() : undefined
    })
    const values = new Float32Array([
      ...style.color, ...style.emissive, 0, style.roughness, style.metallic, style.cutoff,
      style.alpha === 'OPAQUE' ? 0 : style.alpha === 'MASK' ? 1 : 2,
      style.normalScale, style.occlusionStrength, Number(style.doubleSided), Number(!!images[2]),
    ])
    const uniform = uploadBuffer(gpu, 'Kexing source material factors', values, GPUBufferUsage.UNIFORM)
    const bindings = device.createBindGroup({ layout: colorLayout, entries: [
      { binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: sampler },
      ...images.map((image, i) => ({ binding: i + 2, resource: image ?? placeholder() })),
    ] })
    materials.set(id, { uniform, bindings })
    return bindings
  }

  function draw(pass: GPURenderPassEncoder, view: { eye: Position; vp: mat4 }, hidden: ReadonlySet<string>, furniture: boolean) {
    const world = active
    if (!world) return
    const visible = visibleChunks(view.vp, world.translation)
    const glass: { vertex: GPUBuffer; id: number; start: number; count: number; distance: number }[] = []
    let bound = -1
    const emit = (id: number, start: number, count: number) => {
      if (bound !== id) {
        pass.setBindGroup(1, materialBindings(id, world.materials[id]))
        bound = id
      }
      pass.draw(count, 1, start)
    }
    pass.setPipeline(opaque)
    for (const chunk of world.chunks) {
      if (!visible(chunk.bounds)) continue
      const vertex = geometry.get(chunk.id) ?? uploadBuffer(gpu, `Kexing model ${chunk.id}`, chunk.vertices, GPUBufferUsage.VERTEX)
      geometry.set(chunk.id, vertex)
      pass.setVertexBuffer(0, vertex)
      let material = -1, first = 0, length = 0
      for (const part of chunk.parts) {
        if (hidden.has(part.id) || !furniture && part.type.startsWith('IfcFurniture')) continue
        for (const range of part.ranges) {
          const id = useSource ? range.material : 0
          if (world.materials[id].alpha === 'BLEND') {
            const { bounds } = part
            const distance = view.eye.reduce((sum, value, axis) =>
              sum + (value - ((bounds[0][axis] + bounds[1][axis]) * .5 + world.translation[axis])) ** 2, 0)
            glass.push({ vertex, id, start: range.first, count: range.count, distance })
            continue
          }
          if (material !== id || first + length !== range.first) {
            if (length) emit(material, first, length)
            material = id
            first = range.first
            length = 0
          }
          length += range.count
        }
      }
      if (length) emit(material, first, length)
    }
    if (!glass.length) return
    pass.setPipeline(translucent)
    for (const range of glass.sort((a, b) => b.distance - a.distance)) {
      pass.setVertexBuffer(0, range.vertex)
      emit(range.id, range.start, range.count)
    }
  }

  return { setModel, draw }
}
