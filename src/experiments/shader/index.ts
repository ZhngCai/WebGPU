import { mat4 } from 'gl-matrix'
import { superellipsoid } from 'primitive-geometry'
import { compileWGSL } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat, positionNormalLayout, uploadMesh } from '../../gpu/mesh'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import noise from '../../gpu/noise.wgsl?raw'
import screen from '../../gpu/screen.wgsl?raw'
import { shaderPresets } from '../catalog'
import type { ExperimentFactory } from '../catalog'
import code from './playground.wgsl?raw'

const createPlayground: ExperimentFactory = async (gpu, settings) => {
  const { device, format } = gpu
  const shape = superellipsoid({ radius: .94, sx: 1.04, sy: 1.05, sz: .87, n1: 1.43, n2: 1.57, nx: 112, ny: 72 })
  const mesh = uploadMesh(gpu, 'Shader superellipsoid', shape)
  const depth = createDepthView(gpu)
  const camera = createOrbitCamera({ yaw: .36, pitch: .26, distance: 4.2 })
  const model = mat4.create()
  const data = new Float32Array(40)
  const uniform = uniformBuffer(gpu, 'Shader playground uniforms', data)
  const module = await compileWGSL(device, 'WGSL material presets', `${noise}\n${screen}\n${code}`)
  const layout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const [background, materials] = await Promise.all([
    device.createRenderPipelineAsync({
      label: 'Playground studio',
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreen' },
      fragment: { module, entryPoint: 'backdrop', targets: [{ format }] },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }),
    Promise.all(['spectral', 'contour', 'alloy'].map(entryPoint => device.createRenderPipelineAsync({
      label: `Material: ${entryPoint}`,
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'mesh', buffers: [positionNormalLayout] },
      fragment: { module, entryPoint, targets: [{ format }] },
      primitive: { cullMode: 'back' },
      depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    }))),
  ])
  const inputs = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uniform } }] })
  let time = 0

  return {
    reset() {
      time = 0
      camera.reset()
    },
    readout: () => shaderPresets[settings.preset],
    frame(encoder, target, frame) {
      time += frame.dt * settings.speed
      camera.update(frame)
      mat4.identity(model)
      mat4.rotateY(model, model, -.28 + time * .28)
      mat4.rotateX(model, model, .59 + Math.sin(time * .48) * .15)
      data.set(camera.vp, 0)
      data.set(model, 16)
      data.set(camera.eye, 32)
      data[36] = time
      data[37] = settings.frequency
      data[38] = settings.deform
      device.queue.writeBuffer(uniform, 0, data)

      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: {
          view: depth(frame.width, frame.height), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard',
        },
      })
      pass.setPipeline(background)
      pass.draw(3)
      pass.setPipeline(materials[settings.preset])
      pass.setBindGroup(0, inputs)
      mesh.bind(pass)
      pass.drawIndexed(mesh.count)
      pass.end()
    },
  }
}

export default createPlayground
