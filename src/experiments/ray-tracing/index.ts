import { mat4, vec3 } from 'gl-matrix'
import { cube, plane, sphere, torus } from 'primitive-geometry'
import { compileWGSL } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat, positionNormalLayout, uploadMesh } from '../../gpu/mesh'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import { materials, renderModes } from './entry'
import presentCode from './present.wgsl?raw'
import rasterCode from './raster.wgsl?raw'
import studioCode from './studio.wgsl?raw'
import traceCode from './trace.wgsl?raw'

const colorFormat = 'rgba8unorm'
const major = .57
const minor = .17
const subjectStride = 28
const sampleLimit = 256

const createRayTracing: ExperimentFactory = async (gpu, settings) => {
  const { device, format, resources, isFallback } = gpu
  const { limits } = device
  const budget = Math.min(isFallback ? 140000 : 520000, Math.floor(Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize) / 16))
  const camera = createOrbitCamera({ yaw: .16, pitch: .32, distance: 8.25, minDistance: 4.5, maxDistance: 15, target: [0, -.20, .08], fitAspect: 1.40 })
  const inverse = mat4.create()
  const previousVP = mat4.create()
  const lightView = mat4.create()
  const lightProj = mat4.perspectiveZO(mat4.create(), 1.13, 1, .2, 19)
  const lightVP = mat4.create()
  const key = vec3.create()
  const focus = vec3.fromValues(0, -.60, -.20)
  const up = vec3.fromValues(0, 1, 0)
  const globals = new Float32Array(76)
  const uniform = uniformBuffer(gpu, 'Studio projection, lights and sampling', globals)
  const objectData = new Float32Array(6 * subjectStride)
  const objects = resources.own(device.createBuffer({
    label: 'Shared mesh and ray intersection parameters', size: objectData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  }))

  const ball = uploadMesh(gpu, 'Gallery sphere', sphere({ radius: 1, nx: 64, ny: 40 }))
  const box = uploadMesh(gpu, 'Gallery cube', cube({ sx: 2, sy: 2, sz: 2 }))
  const ring = uploadMesh(gpu, 'Gallery torus', torus({ radius: major, minorRadius: minor, segments: 72, minorSegments: 34 }))
  const ground = uploadMesh(gpu, 'Gallery floor', plane({ sx: 2, sy: 2, direction: 'y' }))
  const meshes = [ball, ball, ball, box, ring, ground]
  const rotation = mat4.create()
  function subject(index: number, center: number[], kind: number, shape: number[], yaw: number, pitch = 0) {
    const base = index * subjectStride
    mat4.fromYRotation(rotation, yaw)
    mat4.rotateX(rotation, rotation, pitch)
    objectData.set(center, base)
    objectData[base + 3] = kind
    objectData.set(shape, base + 4)
    for (let i = 0; i < 12; i++) objectData[base + 16 + i] = rotation[i]
  }
  subject(0, [-1.26, -.04, .68], 0, [.83, 0, 0, .83], 0)
  subject(1, [.89, -.095, .81], 0, [.775, 0, 0, .775], 0)
  subject(2, [-.07, -.25, -1.66], 0, [.62, 0, 0, .62], 0)
  subject(3, [-2.62, -.385, -.41], 1, [.49, .485, .49, .845], -.41)
  subject(4, [2.28, -.17, -.76], 2, [major, minor, 0, major + minor], -.34, .43)
  subject(5, [0, -.87, 0], 3, [15, 1, 15, 21], 0)

  const writeMaterial = (index: number, material: (typeof materials)[number]) => {
    const offset = index * subjectStride + 8
    objectData.set(material.color, offset)
    objectData[offset + 3] = material.roughness
    objectData[offset + 4] = material.metallic
    objectData[offset + 5] = material.ior
    objectData[offset + 6] = material.transmission
  }
  writeMaterial(2, materials[7])
  writeMaterial(3, materials[1])
  writeMaterial(4, { ...materials[2], color: [.54, .77, .95], roughness: .16 })
  writeMaterial(5, { ...materials[5], roughness: .31, metallic: .24 })

  const shadowSize = Math.min(limits.maxTextureDimension2D, isFallback ? 768 : 1280)
  const shadow = resources.own(device.createTexture({
    label: 'Raster reference shadow map', size: [shadowSize, shadowSize],
    format: depthFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })).createView()
  const shadowSampler = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' })
  const displaySampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const depth = createDepthView(gpu)
  const [meshShader, traceShader, displayShader] = await Promise.all([
    compileWGSL(device, 'Gallery mesh rasterization', `${screen}\n${studioCode}\n${rasterCode}`),
    compileWGSL(device, 'Specular and diffuse light transport', `${studioCode}\n${traceCode}`),
    compileWGSL(device, 'Gallery display', `${screen}\n${presentCode}`),
  ])
  const depthTest = { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' } as const
  const vertex = { module: meshShader, buffers: [positionNormalLayout] }
  const [raster, backdrop, shadowPipeline, compute, present] = await Promise.all([
    device.createRenderPipelineAsync({
      label: 'Rasterized gallery meshes', layout: 'auto', vertex: { ...vertex, entryPoint: 'drawRaster' },
      fragment: { module: meshShader, entryPoint: 'rasterSolid', targets: [{ format: colorFormat }] },
      primitive: { cullMode: 'back' }, depthStencil: depthTest,
    }),
    device.createRenderPipelineAsync({
      label: 'Rasterized gallery background', layout: 'auto', vertex: { module: meshShader, entryPoint: 'fullscreen' },
      fragment: { module: meshShader, entryPoint: 'rasterBackdrop', targets: [{ format: colorFormat }] },
      depthStencil: { ...depthTest, depthWriteEnabled: false, depthCompare: 'always' },
    }),
    device.createRenderPipelineAsync({
      label: 'Rasterized key shadow', layout: 'auto', vertex: { ...vertex, entryPoint: 'drawShadow' },
      primitive: { cullMode: 'back' }, depthStencil: { ...depthTest, depthBias: 2, depthBiasSlopeScale: 1.5 },
    }),
    device.createComputePipelineAsync({ label: 'Progressive ray transport', layout: 'auto', compute: { module: traceShader, entryPoint: 'tracePixels' } }),
    device.createRenderPipelineAsync({
      label: 'Present gallery image', layout: 'auto', vertex: { module: displayShader, entryPoint: 'fullscreen' },
      fragment: { module: displayShader, entryPoint: 'present', targets: [{ format }] },
    }),
  ])
  const globalBinding = { binding: 0, resource: { buffer: uniform } }
  const sceneBinding = [globalBinding, { binding: 1, resource: { buffer: objects } }]
  const rasterGroup = device.createBindGroup({
    layout: raster.getBindGroupLayout(0), entries: [
      ...sceneBinding, { binding: 2, resource: shadow }, { binding: 3, resource: shadowSampler },
    ],
  })
  const backdropGroup = device.createBindGroup({ layout: backdrop.getBindGroupLayout(0), entries: [globalBinding] })
  const shadowGroup = device.createBindGroup({ layout: shadowPipeline.getBindGroupLayout(0), entries: sceneBinding })
  let color: ReturnType<typeof makeColor> | undefined
  let history: GPUBuffer | undefined
  let traceGroup: GPUBindGroup | undefined
  let samples = 0
  let batch = 0
  let bounces = 0
  let width = 0
  let height = 0
  let time = 0
  let priorSignature = ''
  let priorMaterial = ''
  let nextQuality = 1.5
  let quality = 1

  function makeColor(width: number, height: number) {
    const texture = resources.own(device.createTexture({
      label: 'Gallery render resolution', size: [width, height], format: colorFormat,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    }))
    const view = texture.createView()
    const display = device.createBindGroup({
      layout: present.getBindGroupLayout(0), entries: [{ binding: 0, resource: view }, { binding: 1, resource: displaySampler }],
    })
    return { texture, view, display }
  }

  function drawMeshes(pass: GPURenderPassEncoder, count: number) {
    for (let i = 0; i < count; i++) {
      const mesh = meshes[i]
      mesh.bind(pass)
      pass.drawIndexed(mesh.count, 1, 0, 0, i)
    }
  }

  return {
    resetView() {
      camera.reset()
      priorSignature = ''
    },
    reset() {
      camera.reset()
      time = 0
      quality = 1
      nextQuality = 1.5
      priorSignature = ''
    },
    population: () => ({ count: meshes.length, label: 'Scene objects', resolution: [width, height] }),
    readout() {
      const mode = renderModes[settings.mode]
      return settings.mode === 0 ? mode : `${mode} · ${samples} spp · ${bounces} bounces`
    },
    frame(encoder, output, frame) {
      const { mode, shadow: shadowQuality, reflection, ao, material, metallic, roughness, ior } = settings
      const traced = mode !== 0
      const moving = mode !== 2 && settings.motion && frame.dt > 0
      if (moving) time += frame.dt
      if (traced && frame.dt > 0 && (moving || samples < sampleLimit) && frame.time >= nextQuality && frame.fps > 0) {
        nextQuality = frame.time + 1.7
        quality = frame.fps < 24 ? Math.max(.56, quality - .14) : moving && frame.fps >= 55 ? Math.min(1, quality + .08) : quality
      }
      bounces = Math.min(settings.bounces, isFallback || quality < .70 ? 3 : 6)
      batch = Math.min(settings.samples, isFallback || quality < .70 ? 4 : 8)
      const effectiveBudget = traced ? budget * quality * quality / (1 + (batch - 1) * .25 + Math.max(0, bounces - 3) * .055) : 1500000
      const factor = settings.resolution * Math.min(1, Math.sqrt(effectiveBudget / (frame.width * frame.height)))
      const dimLimit = Math.min(limits.maxTextureDimension2D, limits.maxComputeWorkgroupsPerDimension * 8)
      width = Math.max(1, Math.min(dimLimit, Math.floor(frame.width * factor)))
      height = Math.max(1, Math.min(dimLimit, Math.floor(frame.height * factor)))
      const resized = !color || width !== color.texture.width || height !== color.texture.height
      if (color && resized) resources.release(color.texture)
      if (!color || resized) {
        color = makeColor(width, height)
        traceGroup = undefined
      }
      if (traced && !traceGroup) {
        history ??= resources.own(device.createBuffer({ label: 'Progressive linear radiance', size: budget * 16, usage: GPUBufferUsage.STORAGE }))
        traceGroup = device.createBindGroup({
          layout: compute.getBindGroupLayout(0), entries: [
            ...sceneBinding, { binding: 2, resource: { buffer: history } }, { binding: 3, resource: color.view },
          ],
        })
      }

      camera.update(frame)
      mat4.invert(inverse, camera.vp)
      const materialSignature = `${material}/${roughness}/${metallic}/${ior}`
      if (materialSignature !== priorMaterial) {
        priorMaterial = materialSignature
        writeMaterial(0, { ...materials[material], roughness, metallic, ior })
        writeMaterial(1, { ...materials[3], ior })
        device.queue.writeBuffer(objects, 0, objectData)
      }
      const signature = `${mode}/${materialSignature}/${shadowQuality}/${reflection}/${ao}/${bounces}/${batch}/${time}`
      const changed = resized || signature !== priorSignature || !mat4.equals(previousVP, camera.vp)
      if (changed) {
        mat4.copy(previousVP, camera.vp)
        priorSignature = signature
        samples = 0
      }
      if (!traced || changed || (frame.dt > 0 && samples < sampleLimit)) {
        vec3.set(key, -2.7 + Math.sin(time * .65) * 1.15, 4.2 + Math.sin(time * .72) * .42, 2.65 + Math.cos(time * .51) * .51)
        mat4.lookAt(lightView, key, focus, up)
        mat4.multiply(lightVP, lightProj, lightView)
        globals.set(camera.vp)
        globals.set(inverse, 16)
        globals.set(lightVP, 32)
        globals.set(camera.eye, 48)
        globals[51] = samples
        globals.set([width, height, bounces, Math.min(batch, sampleLimit - samples)], 52)
        globals.set([mode, shadowQuality, reflection, ao], 56)
        globals.set(key, 60)
        globals[63] = .71
        globals.set([1, .74, .52, 24], 64)
        globals.set([2.9 + Math.sin(time * .78) * 1.0, 2.24 + Math.cos(time * .56) * .39, -1.65 + Math.sin(time * .41) * 1.42, .55], 68)
        globals.set([.41, .68, 1, 24], 72)
        device.queue.writeBuffer(uniform, 0, globals)

        if (traced && traceGroup) {
          const pass = encoder.beginComputePass()
          pass.setPipeline(compute)
          pass.setBindGroup(0, traceGroup)
          pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
          pass.end()
          samples += globals[55]
        } else if (!traced) {
          if (shadowQuality) {
            const pass = encoder.beginRenderPass({
              colorAttachments: [],
              depthStencilAttachment: { view: shadow, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
            })
            pass.setPipeline(shadowPipeline)
            pass.setBindGroup(0, shadowGroup)
            drawMeshes(pass, 5)
            pass.end()
          }
          const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: color.view, loadOp: 'clear', storeOp: 'store' }],
            depthStencilAttachment: { view: depth(width, height), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
          })
          pass.setPipeline(backdrop)
          pass.setBindGroup(0, backdropGroup)
          pass.draw(3)
          pass.setPipeline(raster)
          pass.setBindGroup(0, rasterGroup)
          drawMeshes(pass, meshes.length)
          pass.end()
        }
      }

      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store' }] })
      pass.setPipeline(present)
      pass.setBindGroup(0, color.display)
      pass.draw(3)
      pass.end()
    },
  }
}

export default createRayTracing
