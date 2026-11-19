import { mat4, vec3 } from 'gl-matrix'
import { plane, roundedCube, sphere, torus } from 'primitive-geometry'
import { compileWGSL } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat, positionNormalLayout, uploadMesh } from '../../gpu/mesh'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import screen from '../../gpu/screen.wgsl?raw'
import { lightingMaterials } from '../catalog'
import type { ExperimentFactory } from '../catalog'
import composite from './composite.wgsl?raw'
import code from './lighting.wgsl?raw'

const createLighting: ExperimentFactory = async (gpu, settings) => {
  const { device, format, resources } = gpu
  const camera = createOrbitCamera({ yaw: .25, pitch: .31, distance: 5.6, target: [0, .01, 0], fitAspect: 1.35 })
  const scene = new Float32Array(48)
  const globals = uniformBuffer(gpu, 'Studio lights and cameras', scene)
  const depthView = createDepthView(gpu)
  const shadowMap = resources.own(device.createTexture({
    label: 'Directional light shadow map',
    size: gpu.isFallback ? [512, 512] : [1024, 1024],
    format: depthFormat,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })).createView()
  const shadowSampler = device.createSampler({ compare: 'less-equal' })
  const glassSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const [module, compositeModule] = await Promise.all([
    compileWGSL(device, 'Studio lighting and refraction', `${screen}\n${code}`),
    compileWGSL(device, 'Studio color copy', `${screen}\n${composite}`),
  ])
  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const uniform = { binding: 0, visibility, buffer: { type: 'uniform' } } as const
  const lightLayout = device.createBindGroupLayout({ entries: [uniform] })
  const objectLayout = device.createBindGroupLayout({ entries: [uniform] })
  const shadingLayout = device.createBindGroupLayout({ entries: [
    uniform,
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
  ] })
  const transmissionLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
  ] })
  const solidVertex = { module, entryPoint: 'drawMesh', buffers: [positionNormalLayout] }
  const screenVertex = { module, entryPoint: 'fullscreen' }
  const depth = { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' } as const
  const overlay = { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' } as const
  const primitive = { cullMode: 'back' } as const
  const [shadow, backdrop, opaque, glass, blit] = await Promise.all([
    device.createRenderPipelineAsync({
      label: 'Directional shadow pass',
      layout: device.createPipelineLayout({ bindGroupLayouts: [lightLayout, objectLayout] }),
      vertex: { module, entryPoint: 'drawShadow', buffers: [positionNormalLayout] },
      primitive,
      depthStencil: { ...depth, depthBias: 2, depthBiasSlopeScale: 1.6 },
    }),
    device.createRenderPipelineAsync({
      label: 'Studio backdrop',
      layout: device.createPipelineLayout({ bindGroupLayouts: [lightLayout] }),
      vertex: screenVertex,
      fragment: { module, entryPoint: 'backdrop', targets: [{ format }] },
      depthStencil: overlay,
    }),
    device.createRenderPipelineAsync({
      label: 'Opaque studio materials',
      layout: device.createPipelineLayout({ bindGroupLayouts: [shadingLayout, objectLayout] }),
      vertex: solidVertex,
      fragment: { module, entryPoint: 'opaque', targets: [{ format }] },
      primitive,
      depthStencil: depth,
    }),
    device.createRenderPipelineAsync({
      label: 'Screen-space transmission',
      layout: device.createPipelineLayout({ bindGroupLayouts: [shadingLayout, objectLayout, transmissionLayout] }),
      vertex: solidVertex,
      fragment: { module, entryPoint: 'glass', targets: [{ format }] },
      primitive,
      depthStencil: depth,
    }),
    device.createRenderPipelineAsync({
      label: 'Studio color composite',
      layout: device.createPipelineLayout({ bindGroupLayouts: [transmissionLayout] }),
      vertex: { module: compositeModule, entryPoint: 'fullscreen' },
      fragment: { module: compositeModule, entryPoint: 'composite', targets: [{ format }] },
      depthStencil: overlay,
    }),
  ])
  const lightGroup = device.createBindGroup({ layout: lightLayout, entries: [{ binding: 0, resource: { buffer: globals } }] })
  const lighting = device.createBindGroup({ layout: shadingLayout, entries: [
    { binding: 0, resource: { buffer: globals } },
    { binding: 1, resource: shadowMap },
    { binding: 2, resource: shadowSampler },
  ] })

  function object(
    name: string,
    shape: Parameters<typeof uploadMesh>[2],
    position: Parameters<typeof mat4.fromTranslation>[1],
    tint: number[],
    defaultMaterial: number,
    yaw = 0,
    pitch = 0,
  ) {
    const model = mat4.fromTranslation(mat4.create(), position)
    mat4.rotateY(model, model, yaw)
    mat4.rotateX(model, model, pitch)
    const data = new Float32Array(20)
    data.set(model)
    data.set(tint, 16)
    const buffer = uniformBuffer(gpu, `${name} transform and material`, data)
    const material = device.createBindGroup({ layout: objectLayout, entries: [{ binding: 0, resource: { buffer } }] })
    const mesh = uploadMesh(gpu, name, shape)

    return {
      material: defaultMaterial,
      setMaterial(preset: number) {
        this.material = preset === 0 ? defaultMaterial : preset - 1
        data[19] = this.material
        device.queue.writeBuffer(buffer, 0, data)
      },
      draw(pass: GPURenderPassEncoder) {
        pass.setBindGroup(1, material)
        mesh.bind(pass)
        pass.drawIndexed(mesh.count)
      },
    }
  }

  const ground = object('Studio floor', plane({ sx: 30, sy: 30, direction: 'y' }), [0, -.73, 0], [.20, .21, .29], 3)
  ground.setMaterial(0)
  const subjects = [
    object('Sphere', sphere({ radius: .68, nx: 64, ny: 40 }), [-1.34, -.048, .10], [.66, .74, .95], 0),
    object('Cube', roundedCube({ sx: 1.05, radius: .12 }), [0, -.203, -.23], [.66, .39, .38], 2, -.42),
    object('Torus', torus({ radius: .55, minorRadius: .17, segments: 64, minorSegments: 32 }), [1.34, .01, .10], [.40, .67, .74], 1, .35, -.21),
  ]
  const direction = vec3.create()
  const lightPosition = vec3.create()
  const center = vec3.fromValues(0, -.22, 0)
  const up = vec3.fromValues(0, 1, 0)
  const lightView = mat4.create()
  const lightProjection = mat4.orthoZO(mat4.create(), -4.2, 4.2, -3.4, 3.4, .15, 20)
  const lightVP = mat4.create()
  let opaqueColor: { texture: GPUTexture; view: GPUTextureView; sampling: GPUBindGroup } | undefined
  let materialMode = -1
  let time = 0

  function colorTarget(width: number, height: number) {
    if (opaqueColor?.texture.width === width && opaqueColor.texture.height === height) return opaqueColor
    if (opaqueColor) resources.release(opaqueColor.texture)
    const texture = resources.own(device.createTexture({
      label: 'Opaque color behind glass',
      size: [width, height],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }))
    const view = texture.createView()
    const sampling = device.createBindGroup({ layout: transmissionLayout, entries: [
      { binding: 0, resource: view },
      { binding: 1, resource: glassSampler },
    ] })
    opaqueColor = { texture, view, sampling }
    return opaqueColor
  }

  return {
    reset() {
      time = 0
      camera.reset()
    },
    readout: () => lightingMaterials[settings.material],
    frame(encoder, target, frame) {
      if (settings.motion) time += frame.dt
      camera.update(frame)
      vec3.set(direction, -.62 + .58 * Math.sin(time * .53), .88, .40 + .30 * Math.cos(time * .40))
      vec3.normalize(direction, direction)
      vec3.scaleAndAdd(lightPosition, center, direction, 8.8)
      mat4.lookAt(lightView, lightPosition, center, up)
      mat4.multiply(lightVP, lightProjection, lightView)
      scene.set(camera.vp)
      scene.set(lightVP, 16)
      scene.set(camera.eye, 32)
      scene.set(direction, 36)
      scene[39] = settings.sun
      scene[40] = 1.28 * Math.cos(time * .67)
      scene[41] = 1.23 + .49 * Math.sin(time * .58)
      scene[42] = .88 + 1.1 * Math.sin(time * .67)
      scene[43] = settings.point
      scene[44] = time
      scene[45] = settings.shadow
      scene[46] = 1 / frame.width
      scene[47] = 1 / frame.height
      device.queue.writeBuffer(globals, 0, scene)

      if (materialMode !== settings.material) {
        materialMode = settings.material
        for (const subject of subjects) subject.setMaterial(materialMode)
      }
      if (settings.shadow && settings.sun > 0) {
        const pass = encoder.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: { view: shadowMap, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
        })
        pass.setPipeline(shadow)
        pass.setBindGroup(0, lightGroup)
        for (const subject of subjects) subject.draw(pass)
        pass.end()
      }

      const surfaceDepth = depthView(frame.width, frame.height)
      const hasGlass = materialMode === 0 || materialMode === 2
      const color = hasGlass ? colorTarget(frame.width, frame.height) : undefined
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: color?.view ?? target, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: surfaceDepth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: hasGlass ? 'store' : 'discard' },
      })
      pass.setPipeline(backdrop)
      pass.setBindGroup(0, lightGroup)
      pass.draw(3)
      pass.setPipeline(opaque)
      pass.setBindGroup(0, lighting)
      ground.draw(pass)
      for (const subject of subjects) if (subject.material !== 1) subject.draw(pass)
      pass.end()

      if (color) {
        const final = encoder.beginRenderPass({
          colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
          depthStencilAttachment: { view: surfaceDepth, depthLoadOp: 'load', depthStoreOp: 'discard' },
        })
        final.setPipeline(blit)
        final.setBindGroup(0, color.sampling)
        final.draw(3)
        final.setPipeline(glass)
        final.setBindGroup(0, lighting)
        final.setBindGroup(2, color.sampling)
        for (const subject of subjects) if (subject.material === 1) subject.draw(final)
        final.end()
      }
    },
  }
}

export default createLighting
