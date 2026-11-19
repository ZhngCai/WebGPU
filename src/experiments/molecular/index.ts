import { mat4, vec3 } from 'gl-matrix'
import { cylinder, sphere } from 'primitive-geometry'
import { compileWGSL } from '../../gpu/WebGPUContext'
import { createDepthView, depthFormat, positionNormalLayout, uploadMesh } from '../../gpu/mesh'
import { createOrbitCamera } from '../../gpu/orbitCamera'
import { uniformBuffer } from '../../gpu/scene'
import screen from '../../gpu/screen.wgsl?raw'
import type { ExperimentFactory } from '../catalog'
import { molecules, prepareMolecule, symbols, vdw } from './data'
import { displayModes, elements } from './entry'
import code from './molecular.wgsl?raw'

const createMolecular: ExperimentFactory = async (gpu, settings) => {
  const { device, resources, format } = gpu
  const datasets = molecules.map(prepareMolecule)
  const camera = createOrbitCamera({ yaw: .18, pitch: .16, distance: 5.9, minDistance: 3.1, maxDistance: 13, fitAspect: 1.15 })
  const atom = uploadMesh(gpu, 'Instanced molecular atom', sphere({ radius: 1, nx: 24, ny: 16 }))
  const bond = uploadMesh(gpu, 'Instanced molecular bond', cylinder({ height: 1, radiusBase: 1, radiusApex: 1, nx: 12 }))
  const depth = createDepthView(gpu)
  const data = new Float32Array(32)
  const uniform = uniformBuffer(gpu, 'Molecular camera, mode and selection', data)
  function storage(label: string, key: 'atoms' | 'bonds' | 'ribbons', usage: GPUBufferUsageFlags) {
    return resources.own(device.createBuffer({
      label, size: Math.max(...datasets.map(entry => entry[key].byteLength)), usage: usage | GPUBufferUsage.COPY_DST,
    }))
  }
  const atoms = storage('Atom coordinates and elements', 'atoms', GPUBufferUsage.STORAGE)
  const bonds = storage('Bond endpoints and multiplicities', 'bonds', GPUBufferUsage.STORAGE)
  const ribbons = storage('Experimental biomolecule backbone ribbons', 'ribbons', GPUBufferUsage.VERTEX)
  const module = await compileWGSL(device, 'Molecular representation modes', `${screen}\n${code}`)
  const ribbonLayout: GPUVertexBufferLayout = {
    arrayStride: 36, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x3' },
    ],
  }
  function pipeline(
    vertex: string, fragment: string, buffers: GPUVertexBufferLayout[] = [],
    options: { depth?: boolean; blend?: GPUBlendState; wire?: boolean; cull?: boolean } = {},
  ) {
    return device.createRenderPipelineAsync({
      label: `Molecule / ${vertex}`, layout: 'auto', vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format, blend: options.blend }] },
      primitive: { topology: options.wire ? 'line-list' : 'triangle-list', cullMode: options.cull ? 'back' : 'none' },
      depthStencil: { format: depthFormat, depthWriteEnabled: !!options.depth, depthCompare: fragment === 'background' || fragment === 'electron' ? 'always' : 'less-equal' },
    })
  }
  const add = { srcFactor: 'one', dstFactor: 'one', operation: 'add' } as const
  const alpha = { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' } as const
  const [background, spheres, cylinders, wires, ribbon, clouds, labels] = await Promise.all([
    pipeline('fullscreen', 'background'),
    pipeline('atomVertex', 'material', [positionNormalLayout], { depth: true, cull: true }),
    pipeline('bondVertex', 'material', [positionNormalLayout], { depth: true }),
    pipeline('wireVertex', 'wire', [], { depth: true, wire: true }),
    pipeline('ribbonVertex', 'ribbonMaterial', [ribbonLayout], { depth: true }),
    pipeline('cloudVertex', 'electron', [], { blend: { color: add, alpha: add } }),
    pipeline('labelVertex', 'label', [], { blend: { color: alpha, alpha: add } }),
  ])
  function group(pipeline: GPURenderPipeline, count: number) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [uniform, atoms, bonds].slice(0, count).map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
  }
  const sphereGroup = group(spheres, 2)
  const cylinderGroup = group(cylinders, 3)
  const wireGroup = group(wires, 3)
  const ribbonGroup = group(ribbon, 1)
  const cloudGroup = group(clouds, 2)
  const labelGroup = group(labels, 2)
  const model = mat4.create()
  const inverse = mat4.create()
  const vp = mat4.create()
  const eye = vec3.create()
  const radii = [.27, 1, .19, 0, .60]
  let dataset = datasets[0]
  let last = -1
  let spin = 0
  let mode = 0
  let selectedAtom = -1
  let selectedBond = -1
  let pickText = ''

  function clearSelection() {
    selectedAtom = selectedBond = -1
    pickText = ''
  }

  function visible(index: number) {
    const e = dataset.elements[index]
    return (settings.hydrogen || e !== 0) && settings.hidden !== e + 1
  }

  function inspect(x: number, y: number) {
    clearSelection()
    if (mode === 3) return
    const p = vec3.transformMat4(vec3.create(), [x, y, 1], inverse)
    const direction = vec3.normalize(p, vec3.sub(p, p, eye))
    const offset = vec3.create()
    const segment = vec3.create()
    let closest = Infinity
    for (const [i, position] of dataset.positions.entries()) {
      if (!visible(i)) continue
      const radius = vdw[dataset.elements[i]] * dataset.unit * settings.atomSize * radii[mode]
      vec3.sub(offset, position, eye)
      const along = vec3.dot(direction, offset)
      const gap = vec3.squaredLength(offset) - along * along
      const distance = along - Math.sqrt(Math.max(0, radius * radius - gap))
      if (gap < radius * radius && distance > 0 && distance < closest) {
        closest = distance
        selectedAtom = i
      }
    }
    if (settings.bonds && mode !== 1 && mode !== 4) {
      for (const [index, [a, b]] of dataset.molecule.bonds.entries()) {
        if (!(visible(a) && visible(b))) continue
        vec3.sub(segment, dataset.positions[b], dataset.positions[a])
        vec3.sub(offset, eye, dataset.positions[a])
        const cross = vec3.dot(direction, segment)
        const q = vec3.dot(direction, offset)
        const t = Math.max(0, Math.min(1, (vec3.dot(segment, offset) - cross * q) / Math.max(.0001, vec3.squaredLength(segment) - cross * cross)))
        const distance = cross * t - q
        if (distance <= 0 || distance >= closest) continue
        vec3.scaleAndAdd(offset, offset, direction, distance)
        vec3.scaleAndAdd(offset, offset, segment, -t)
        if (vec3.length(offset) < dataset.unit * (.11 + .07 * settings.bondWidth)) {
          selectedBond = index
          selectedAtom = -1
          closest = distance
        }
      }
    }
    if (selectedAtom >= 0) {
      const element = dataset.elements[selectedAtom]
      pickText = `Atom ${selectedAtom + 1}: ${elements[element]} (${symbols[element]}) · van der Waals radius ${vdw[element].toFixed(2)} Å`
    } else if (selectedBond >= 0) {
      const [a, b, order] = dataset.molecule.bonds[selectedBond]
      const type = order === 1.5 ? 'Aromatic' : ['Single', 'Double', 'Triple'][order - 1]
      pickText = `${type} bond ${symbols[dataset.elements[a]]}–${symbols[dataset.elements[b]]} · order ${order}`
    }
  }

  return {
    resetView() { camera.reset(); spin = 0 },
    reset() { camera.reset(); spin = 0; clearSelection() },
    pick: inspect,
    readout: () => `${dataset.positions.length} atoms · ${displayModes[mode]}`,
    population: () => mode === 3
      ? { count: dataset.molecule.ribbons.reduce((count, strand) => count + strand.length, 0), label: 'Backbone sites' }
      : { count: dataset.elements.filter((_, i) => visible(i)).length, label: 'Visible atoms' },
    info: () => ({
      title: dataset.molecule.name, formula: dataset.molecule.formula, atoms: dataset.positions.length,
      bonds: dataset.molecule.bonds.length, description: dataset.molecule.description, source: dataset.molecule.source, selection: pickText,
    }),
    frame(encoder, target, frame) {
      if (settings.molecule !== last) {
        last = settings.molecule
        dataset = datasets[last]
        clearSelection()
        device.queue.writeBuffer(atoms, 0, dataset.atoms)
        device.queue.writeBuffer(bonds, 0, dataset.bonds)
        if (dataset.ribbons.length) device.queue.writeBuffer(ribbons, 0, dataset.ribbons)
      }
      mode = settings.mode === 3 && !dataset.ribbons.length ? 0 : settings.mode
      if (selectedAtom >= 0 && !visible(selectedAtom)) clearSelection()
      if (selectedBond >= 0 && (!settings.bonds || mode === 1 || mode >= 3 || dataset.molecule.bonds[selectedBond].slice(0, 2).some(i => !visible(i)))) clearSelection()
      camera.update(frame)
      if (settings.spin) spin += frame.dt * settings.rotation
      mat4.fromYRotation(model, spin)
      mat4.scale(model, model, [settings.scale, settings.scale, settings.scale])
      mat4.multiply(vp, camera.vp, model)
      mat4.invert(inverse, model)
      vec3.transformMat4(eye, camera.eye, inverse)
      mat4.invert(inverse, vp)
      data.set(vp)
      data.set(eye, 16)
      data[19] = dataset.unit
      data.set([frame.width, frame.height, Math.min(1, 12 / Math.sqrt(dataset.positions.length)), 0], 20)
      data.set([mode, settings.atomSize, settings.bondWidth, settings.scale], 24)
      data.set([settings.hydrogen, settings.hidden, selectedAtom + 1, selectedBond + 1], 28)
      device.queue.writeBuffer(uniform, 0, data)
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: depth(frame.width, frame.height), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
      })
      pass.setPipeline(background)
      pass.draw(3)
      if (mode === 3) {
        pass.setPipeline(ribbon)
        pass.setBindGroup(0, ribbonGroup)
        pass.setVertexBuffer(0, ribbons)
        pass.draw(dataset.ribbons.length / 9)
      } else if (mode === 4) {
        pass.setPipeline(clouds)
        pass.setBindGroup(0, cloudGroup)
        pass.draw(6, dataset.positions.length)
      } else {
        if (settings.bonds && mode !== 1) {
          if (mode === 2) {
            pass.setPipeline(wires)
            pass.setBindGroup(0, wireGroup)
            pass.draw(2, dataset.bonds.length / 4)
          } else {
            pass.setPipeline(cylinders)
            pass.setBindGroup(0, cylinderGroup)
            bond.bind(pass)
            pass.drawIndexed(bond.count, dataset.bonds.length / 4)
          }
        }
        pass.setPipeline(spheres)
        pass.setBindGroup(0, sphereGroup)
        atom.bind(pass)
        pass.drawIndexed(atom.count, dataset.positions.length)
      }
      if (settings.labels && mode !== 3) {
        pass.setPipeline(labels)
        pass.setBindGroup(0, labelGroup)
        pass.draw(6, dataset.positions.length)
      }
      pass.end()
    },
  }
}

export default createMolecular
