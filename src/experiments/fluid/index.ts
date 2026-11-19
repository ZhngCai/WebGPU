import { uniformBuffer } from '../../gpu/scene'
import { compileWGSL } from '../../gpu/WebGPUContext'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import code from './fluid.wgsl?raw'

const createFluid: ExperimentFactory = async (gpu, settings) => {
  const { device, resources, format, isFallback } = gpu
  const [width, height, iterations] = isFallback ? [152, 96, 10] : [240, 152, 16]
  const data = new Float32Array(16)
  data.set([width, height])
  const uniform = uniformBuffer(gpu, 'Fluid grid and brush uniforms', data)
  function field(label: string) {
    return resources.own(device.createBuffer({
      label, size: width * height * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }))
  }

  const velocity = [field('Velocity'), field('Advected velocity')]
  const divergence = field('Divergence')
  const pressure = [field('Pressure A'), field('Pressure B')]
  const ink = [field('Ink A'), field('Ink B')]
  const module = await compileWGSL(device, 'Incompressible fluid', `${screen}\n${code}`)
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const pipelines = Promise.all(
    ['seedVelocity', 'seedInk', 'advectVelocity', 'divergence', 'pressure', 'projectVelocity', 'advectInk'].map(entryPoint =>
      device.createComputePipelineAsync({ label: entryPoint, layout: pipelineLayout, compute: { module, entryPoint } }),
    ),
  )
  const [computes, render] = await Promise.all([
    pipelines,
    device.createRenderPipelineAsync({
      label: 'Fluid optical density',
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreen' },
      fragment: { module, entryPoint: 'drawInk', targets: [{ format }] },
    }),
  ])
  const [seedVelocity, seedInk, advectVelocity, computeDivergence, relaxPressure, project, advectInk] = computes

  function bind(input: GPUBuffer, output: GPUBuffer, auxiliary = input) {
    return device.createBindGroup({
      layout,
      entries: [uniform, input, output, auxiliary].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
  }

  const startVelocity = bind(velocity[1], velocity[0])
  const startInk = bind(ink[1], ink[0])
  const flow = bind(velocity[0], velocity[1])
  const div = bind(velocity[1], divergence)
  const jacobi = [bind(pressure[0], pressure[1], divergence), bind(pressure[1], pressure[0], divergence)]
  const projection = bind(velocity[1], velocity[0], pressure[0])
  const dye = [bind(ink[0], ink[1], velocity[0]), bind(ink[1], ink[0], velocity[0])]
  const draw = ink.map(buffer => device.createBindGroup({
    layout: render.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer } }],
  }))

  let parity = 0
  let initialize = true
  let clear = false
  let elapsed = 0

  return {
    reset() {
      initialize = true
      clear = false
      elapsed = 0
    },
    action() { clear = true },
    readout: () => `${width} × ${height} fluid grid`,
    frame(encoder, target, { dt, pointer }) {
      const step = Math.min(.070, dt * settings.speed)
      elapsed += step
      data[4] = elapsed
      data[5] = step
      data[6] = settings.brush
      data[8] = .5 + pointer.x * .5
      data[9] = .5 - pointer.y * .5
      data[10] = pointer.dragX * .5
      data[11] = -pointer.dragY * .5
      data[12] = Number(pointer.down || pointer.pressed || pointer.dragX !== 0 || pointer.dragY !== 0)
      data[13] = settings.palette
      data[14] = settings.emitter
      device.queue.writeBuffer(uniform, 0, data)

      if (initialize || clear) {
        for (const field of ink) encoder.clearBuffer(field)
        parity = 0
      }
      if (initialize) for (const field of pressure) encoder.clearBuffer(field)

      if (initialize || (step > 0 && !clear)) {
        const pass = encoder.beginComputePass()
        function run(pipeline: GPUComputePipeline, group: GPUBindGroup) {
          pass.setPipeline(pipeline)
          pass.setBindGroup(0, group)
          pass.dispatchWorkgroups(width / 8, height / 8)
        }
        if (initialize) {
          run(seedVelocity, startVelocity)
          if (!clear) run(seedInk, startInk)
          initialize = false
        } else {
          // Semi-Lagrangian advection followed by a Jacobi pressure projection.
          run(advectVelocity, flow)
          run(computeDivergence, div)
          pass.setPipeline(relaxPressure)
          for (let i = 0; i < iterations; i++) {
            pass.setBindGroup(0, jacobi[i % 2])
            pass.dispatchWorkgroups(width / 8, height / 8)
          }
          run(project, projection)
          run(advectInk, dye[parity])
          parity = 1 - parity
        }
        pass.end()
      }
      clear = false

      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
      })
      pass.setPipeline(render)
      pass.setBindGroup(0, draw[parity])
      pass.draw(3)
      pass.end()
    },
  }
}

export default createFluid
