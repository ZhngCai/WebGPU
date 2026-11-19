import { mat4 } from 'gl-matrix'
import { compileWGSL } from '../../gpu/WebGPUContext'
import cosmos from '../../gpu/cosmos.wgsl?raw'
import noise from '../../gpu/noise.wgsl?raw'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import { galaxyTypes } from './entry'
import code from './galaxy.wgsl?raw'

const number = new Intl.NumberFormat('en')
const stride = 48

const createGalaxy: ExperimentFactory = async (gpu, settings) => {
  const { device, format, resources, isFallback } = gpu
  const { limits } = device
  const capacity = Math.min(isFallback ? 240000 : 600000, Math.floor(Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize) / stride), limits.maxComputeWorkgroupsPerDimension * 128)
  const stars = resources.own(device.createBuffer({ label: 'Seeded star positions, velocities and luminosity', size: capacity * stride, usage: GPUBufferUsage.STORAGE }))
  const camera = createOrbitCamera({ yaw: .30, pitch: .83, distance: 10.75, minDistance: 4.7, maxDistance: 19, fitAspect: 1.37, parallax: .14 })
  const inverse = mat4.create()
  const data = new Float32Array(52)
  const uniform = uniformBuffer(gpu, 'Galaxy formation, camera and color theme', data)
  const module = await compileWGSL(device, 'Seeded galaxy and volumetric dust', `${noise}\n${cosmos}\n${screen}\n${code}`)
  const additive = { srcFactor: 'one', dstFactor: 'one', operation: 'add' } as const
  function starPipeline(point: boolean) {
    return device.createRenderPipelineAsync({
      label: point ? 'Wide population point pass' : 'Stellar billboard glows',
      layout: 'auto', primitive: { topology: point ? 'point-list' : 'triangle-list' },
      vertex: { module, entryPoint: point ? 'point' : 'sprite' },
      fragment: { module, entryPoint: point ? 'sparkPoint' : 'glow', targets: [{ format, blend: { color: additive, alpha: additive } }] },
    })
  }
  const [compute, background, sprites, points] = await Promise.all([
    device.createComputePipelineAsync({ label: 'Stellar generation and orbital update', layout: 'auto', compute: { module, entryPoint: 'galaxyStep' } }),
    device.createRenderPipelineAsync({
      layout: 'auto', vertex: { module, entryPoint: 'fullscreen' }, fragment: { module, entryPoint: 'background', targets: [{ format }] },
    }),
    starPipeline(false), starPipeline(true),
  ])
  const global = { binding: 0, resource: { buffer: uniform } }
  const generation = device.createBindGroup({
    layout: compute.getBindGroupLayout(0), entries: [global, { binding: 1, resource: { buffer: stars } }],
  })
  const atmosphere = device.createBindGroup({ layout: background.getBindGroupLayout(0), entries: [global] })
  const spriteGroup = device.createBindGroup({
    layout: sprites.getBindGroupLayout(0), entries: [global, { binding: 2, resource: { buffer: stars } }],
  })
  const pointGroup = device.createBindGroup({
    layout: points.getBindGroupLayout(0), entries: [global, { binding: 2, resource: { buffer: stars } }],
  })
  let time = 0
  let initialized = 0
  let count = 0
  let signature = ''
  return {
    resetView: camera.reset,
    reset() {
      camera.reset()
      initialized = time = 0
    },
    readout: () => `${number.format(count)} stars · ${galaxyTypes[settings.type]} · Seed ${settings.seed}`,
    population: () => ({ count, label: 'Stars' }),
    frame(encoder, target, frame) {
      camera.update(frame)
      mat4.invert(inverse, camera.vp)
      count = Math.min(capacity, settings.count)
      const next = `${settings.seed}/${settings.type}/${settings.arms}/${settings.radius}/${settings.density}/${settings.scatter}`
      if (next !== signature) {
        signature = next
        initialized = time = 0
      }
      const previous = time
      const dt = frame.dt * settings.rotation
      time += dt
      data.set(camera.vp)
      data.set(inverse, 16)
      data.set(camera.eye, 32)
      data[35] = time
      data.set([frame.width, frame.height, dt, count], 36)
      data.set([settings.type, settings.radius, settings.density, settings.scatter], 40)
      data.set([settings.arms, settings.seed, initialized, previous], 44)
      data.set([settings.size, settings.nebula, settings.palette, Math.min(2.2, Math.pow(115000 / count, .49))], 48)
      device.queue.writeBuffer(uniform, 0, data)

      if (count > initialized || dt > 0) {
        const pass = encoder.beginComputePass()
        pass.setPipeline(compute)
        pass.setBindGroup(0, generation)
        pass.dispatchWorkgroups(Math.ceil(count / 128))
        pass.end()
      }
      initialized = count
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] })
      pass.setPipeline(background)
      pass.setBindGroup(0, atmosphere)
      pass.draw(3)
      const dense = count > (isFallback ? 125000 : 235000)
      if (dense) {
        pass.setPipeline(points)
        pass.setBindGroup(0, pointGroup)
        pass.draw(count)
      }
      pass.setPipeline(sprites)
      pass.setBindGroup(0, spriteGroup)
      pass.draw(6, dense ? Math.floor(count * .28) : count)
      pass.end()
    },
  }
}

export default createGalaxy
