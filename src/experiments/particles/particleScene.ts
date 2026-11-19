import { compileWGSL } from '../../gpu/WebGPUContext'
import type { WebGPUContext } from '../../gpu/WebGPUContext'
import { uniformBuffer } from '../../gpu/scene'
import type { GpuScene } from '../../gpu/scene'
import type { Settings } from '../catalog'
import code from './particles.wgsl?raw'

const heroCount = 48000
const countFormat = new Intl.NumberFormat('en')

export async function createParticles(gpu: WebGPUContext, settings?: Settings): Promise<GpuScene> {
  const { device, format, resources } = gpu
  const { limits } = device
  const capacity = settings ? Math.min(
    1000000,
    Math.floor(limits.maxStorageBufferBindingSize / 32),
    Math.floor(limits.maxBufferSize / 32),
    limits.maxComputeWorkgroupsPerDimension * 128,
  ) : heroCount
  const data = new Float32Array(20)
  const uniform = uniformBuffer(gpu, 'Particle settings', data)
  const state = resources.own(device.createBuffer({
    label: 'Particle positions, velocities and lifetimes',
    size: capacity * 32,
    usage: GPUBufferUsage.STORAGE,
  }))
  const module = await compileWGSL(device, 'Particle field', code)
  const readLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ],
  })
  const renderLayout = device.createPipelineLayout({ bindGroupLayouts: [readLayout] })
  function renderer(points: boolean) {
    return device.createRenderPipelineAsync({
      label: points ? 'Particle points' : 'Particle billboards',
      layout: renderLayout,
      primitive: { topology: points ? 'point-list' : 'triangle-list' },
      vertex: { module, entryPoint: points ? 'drawPoint' : 'draw' },
      fragment: {
        module, entryPoint: points ? 'shadePoint' : 'shade',
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
    })
  }

  const [simulate, render, renderPoints] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'Particle integration',
      layout: 'auto',
      compute: { module, entryPoint: 'simulate' },
    }),
    renderer(false),
    settings ? renderer(true) : undefined,
  ])
  const steps = device.createBindGroup({
    layout: simulate.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: state } }],
  })
  const draw = device.createBindGroup({
    layout: readLayout,
    entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 2, resource: { buffer: state } }],
  })
  const baseCount = gpu.isFallback ? 48000 : 120000
  let activeCount = settings ? Math.min(capacity, settings.budget, baseCount) : heroCount
  let initialized = 0
  let lastLayout = settings?.layout ?? 0
  let adaptive = Boolean(settings?.adaptive)
  let nextSample = 1.3
  let simulationTime = 0
  let lookX = 0
  let lookY = 0

  return {
    reset() {
      initialized = 0
      lookX = lookY = simulationTime = 0
      nextSample = 1.3
      if (settings) activeCount = Math.min(capacity, settings.budget, baseCount)
    },
    readout: settings ? () => `${countFormat.format(activeCount)} particles` : undefined,
    frame(encoder, target, frame) {
      const { width, height, time, dt, pointer, fps } = frame
      if (settings) {
        const ceiling = Math.min(capacity, settings.budget)
        if (!settings.adaptive) {
          activeCount = ceiling
        } else if (!adaptive) {
          activeCount = Math.min(ceiling, baseCount)
          nextSample = time + 1.3
        } else {
          activeCount = Math.min(activeCount, ceiling)
          if (dt > 0 && time > nextSample && fps > 0) {
            nextSample = time + 1.3
            if (fps < 43) activeCount = Math.min(ceiling, Math.max(10000, Math.floor(activeCount * .72)))
            else if (fps >= 54) activeCount = Math.min(ceiling, Math.ceil(activeCount * 1.23))
          }
        }
        adaptive = Boolean(settings.adaptive)
        if (lastLayout !== settings.layout) {
          initialized = 0
          lastLayout = settings.layout
        }
      }

      const step = dt * (settings?.speed ?? 1)
      simulationTime += step
      const ease = 1 - Math.exp(-dt * 2.4)
      lookX += ((pointer.active ? pointer.x : 0) - lookX) * ease
      lookY += ((pointer.active ? pointer.y : 0) - lookY) * ease
      data[0] = width
      data[1] = height
      data[2] = activeCount
      data[3] = initialized
      data[4] = simulationTime
      data[5] = step
      data[8] = pointer.x
      data[9] = pointer.y
      data[10] = pointer.active ? (settings ? 7.8 : 4.6) : 0
      data[11] = settings && pointer.pressed ? 1 : 0
      data[12] = -.57 - lookY * .16
      data[13] = lookX * .29
      data[14] = .34
      data[15] = 1.32
      data[16] = settings?.palette ?? 0
      data[17] = lastLayout
      data[18] = Math.min(1.16, Math.sqrt(heroCount / activeCount))
      device.queue.writeBuffer(uniform, 0, data)

      if (activeCount > initialized || step > 0) {
        const pass = encoder.beginComputePass()
        pass.setPipeline(simulate)
        pass.setBindGroup(0, steps)
        pass.dispatchWorkgroups(Math.ceil(activeCount / 128))
        pass.end()
      }
      initialized = activeCount
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, clearValue: settings ? [.035, .042, .077, 1] : [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }],
      })
      const usePoints = renderPoints && activeCount > 280000
      if (usePoints) {
        pass.setPipeline(renderPoints)
        pass.setBindGroup(0, draw)
        pass.draw(activeCount)
      }
      pass.setPipeline(render)
      pass.setBindGroup(0, draw)
      pass.draw(6, usePoints ? 8000 : activeCount)
      pass.end()
    },
  }
}
