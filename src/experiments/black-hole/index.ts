import { mat4 } from 'gl-matrix'
import { compileWGSL } from '../../gpu/WebGPUContext'
import cosmos from '../../gpu/cosmos.wgsl?raw'
import noise from '../../gpu/noise.wgsl?raw'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import code from './black-hole.wgsl?raw'

const formatCount = new Intl.NumberFormat('en')

const createBlackHole: ExperimentFactory = async (gpu, settings) => {
  const { device, format, resources } = gpu
  const capacity = Math.min(60000, Math.floor(device.limits.maxStorageBufferBindingSize / 32), device.limits.maxComputeWorkgroupsPerDimension * 128)
  const particles = resources.own(device.createBuffer({ label: 'Infalling dust orbits', size: capacity * 32, usage: GPUBufferUsage.STORAGE }))
  const data = new Float32Array(48)
  const uniform = uniformBuffer(gpu, 'Black hole camera and gravity', data)
  const camera = createOrbitCamera({ yaw: .17, pitch: .21, distance: 7.6, minDistance: 4.4, maxDistance: 14, fitAspect: 1.25, parallax: .105 })
  const inverse = mat4.create()
  const module = await compileWGSL(device, 'Black hole optics and orbital dynamics', `${noise}\n${cosmos}\n${screen}\n${code}`)
  const [update, lens, dust] = await Promise.all([
    device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'advanceDust' } }),
    device.createRenderPipelineAsync({
      layout: 'auto', vertex: { module, entryPoint: 'fullscreen' }, fragment: { module, entryPoint: 'lensImage', targets: [{ format }] },
    }),
    device.createRenderPipelineAsync({
      layout: 'auto', vertex: { module, entryPoint: 'showDust' }, fragment: {
        module, entryPoint: 'starDust', targets: [{
          format, blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
    }),
  ])
  const globals = { binding: 0, resource: { buffer: uniform } }
  const simulation = device.createBindGroup({
    layout: update.getBindGroupLayout(0), entries: [globals, { binding: 1, resource: { buffer: particles } }],
  })
  const lensGroup = device.createBindGroup({ layout: lens.getBindGroupLayout(0), entries: [globals] })
  const dustGroup = device.createBindGroup({
    layout: dust.getBindGroupLayout(0), entries: [globals, { binding: 2, resource: { buffer: particles } }],
  })

  let elapsed = 0
  let initialized = 0
  let count = 0
  let radius = 0
  let outer = 0
  let gravity = 0
  return {
    resetView: camera.reset,
    reset() {
      camera.reset()
      elapsed = initialized = 0
    },
    readout: () => `${formatCount.format(count)} dust particles`,
    population: () => ({ count, label: 'Dust particles' }),
    frame(encoder, target, frame) {
      camera.update(frame)
      mat4.invert(inverse, camera.vp)
      elapsed += frame.dt * settings.speed
      count = Math.min(capacity, settings.count)
      if (radius !== settings.radius || outer !== settings.disk || gravity !== settings.gravity) initialized = 0
      radius = settings.radius
      outer = settings.disk
      gravity = settings.gravity

      data.set(camera.vp)
      data.set(inverse, 16)
      data.set(camera.eye, 32)
      data[35] = frame.dt
      data[36] = frame.width
      data[37] = frame.height
      data[38] = elapsed
      data[39] = count
      data[40] = radius
      data[41] = gravity
      data[42] = outer
      data[43] = settings.speed
      data[44] = settings.stars
      data[45] = settings.lens
      data[46] = settings.palette
      data[47] = initialized
      device.queue.writeBuffer(uniform, 0, data)

      if (count > initialized || frame.dt > 0) {
        const compute = encoder.beginComputePass()
        compute.setPipeline(update)
        compute.setBindGroup(0, simulation)
        compute.dispatchWorkgroups(Math.ceil(count / 128))
        compute.end()
      }
      initialized = count
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] })
      pass.setPipeline(lens)
      pass.setBindGroup(0, lensGroup)
      pass.draw(3)
      pass.setPipeline(dust)
      pass.setBindGroup(0, dustGroup)
      pass.draw(6, count)
      pass.end()
    },
  }
}

export default createBlackHole
