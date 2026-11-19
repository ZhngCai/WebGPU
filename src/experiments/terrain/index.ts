import { vec3 } from 'gl-matrix'
import { plane } from 'primitive-geometry'
import { compileWGSL } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat, uploadBuffer } from '../../gpu/mesh'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import noise from '../../gpu/noise.wgsl?raw'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import code from './terrain.wgsl?raw'

const defaultSeed = 3472

const createTerrain: ExperimentFactory = async (gpu, settings) => {
  const { device, format, resources } = gpu
  const segments = gpu.isFallback ? 112 : 192
  const size = segments + 1
  const cells = Uint16Array.from(plane({ nx: segments, ny: segments, direction: 'y' }).cells)
  const indices = uploadBuffer(gpu, 'Terrain grid topology', cells, GPUBufferUsage.INDEX)
  const heights = resources.own(device.createBuffer({
    label: 'Computed terrain elevations',
    size: size * size * 4,
    usage: GPUBufferUsage.STORAGE,
  }))
  const data = new Float32Array(32)
  const uniform = uniformBuffer(gpu, 'Terrain survey and lighting', data)
  const module = await compileWGSL(device, 'Procedural terrain', `${noise}\n${screen}\n${code}`)
  const depth = createDepthView(gpu)
  const camera = createOrbitCamera({ yaw: .49, pitch: .67, distance: 13.25, target: [0, .12, 0], minPitch: .15, fitAspect: 1.28 })
  const light = vec3.create()

  const [generate, atmosphere, render] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'Height-field generation',
      layout: 'auto',
      compute: { module, entryPoint: 'generate' },
    }),
    device.createRenderPipelineAsync({
      label: 'Terrain atmosphere',
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreen' },
      fragment: { module, entryPoint: 'atmosphere', targets: [{ format }] },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }),
    device.createRenderPipelineAsync({
      label: 'Height-field surface',
      layout: 'auto',
      vertex: { module, entryPoint: 'drawTerrain' },
      fragment: { module, entryPoint: 'shadeTerrain', targets: [{ format }] },
      primitive: { cullMode: 'back' },
      depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    }),
  ])
  const generation = device.createBindGroup({
    layout: generate.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: heights } }],
  })
  const surface = device.createBindGroup({
    layout: render.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 2, resource: { buffer: heights } }],
  })

  let seed = defaultSeed
  let lastSeed = -1
  let lastFrequency = -1

  return {
    reset() {
      seed = defaultSeed
      camera.reset()
    },
    action() {
      seed = ((Math.imul(seed, 1664525) + 1013904223) >>> 0) % 100000
    },
    readout: () => `SEED ${String(seed).padStart(5, '0')} / ${size}²`,
    frame(encoder, target, frame) {
      camera.update(frame)
      const t = frame.time
      vec3.set(light, -.61 + Math.sin(t * .25) * .53, .84, .59 * Math.cos(t * .19))
      vec3.normalize(light, light)
      data.set(camera.vp)
      data.set(camera.eye, 16)
      data.set(light, 20)
      data[24] = size
      data[25] = settings.height
      data[26] = settings.frequency
      data[27] = seed
      data[28] = t
      data[29] = settings.contours
      data[30] = settings.palette
      data[31] = 7.6
      device.queue.writeBuffer(uniform, 0, data)

      if (lastSeed !== seed || lastFrequency !== settings.frequency) {
        const pass = encoder.beginComputePass()
        pass.setPipeline(generate)
        pass.setBindGroup(0, generation)
        pass.dispatchWorkgroups(Math.ceil(size / 8), Math.ceil(size / 8))
        pass.end()
        lastSeed = seed
        lastFrequency = settings.frequency
      }

      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: {
          view: depth(frame.width, frame.height), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard',
        },
      })
      pass.setPipeline(atmosphere)
      pass.draw(3)
      pass.setPipeline(render)
      pass.setBindGroup(0, surface)
      pass.setIndexBuffer(indices, 'uint16')
      pass.drawIndexed(cells.length)
      pass.end()
    },
  }
}

export default createTerrain
