import type { WebGPUContext } from './WebGPUContext'

export const depthFormat = 'depth24plus'

export const positionNormalLayout: GPUVertexBufferLayout = {
  arrayStride: 24,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
  ],
}

export function uploadBuffer(gpu: WebGPUContext, label: string, data: ArrayBufferView<ArrayBufferLike>, usage: GPUBufferUsageFlags) {
  const buffer = gpu.resources.own(gpu.device.createBuffer({
    label, size: Math.ceil(data.byteLength / 4) * 4, usage, mappedAtCreation: true,
  }))
  new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  buffer.unmap()
  return buffer
}

export function uploadMesh(gpu: WebGPUContext, label: string, geometry: {
  positions: ArrayLike<number>
  normals: ArrayLike<number>
  cells: ArrayLike<number>
}) {
  const { positions, normals, cells } = geometry
  const vertices = new Float32Array(positions.length * 2)
  for (let src = 0, out = 0; src < positions.length; src += 3, out += 6) {
    vertices[out] = positions[src]
    vertices[out + 1] = positions[src + 1]
    vertices[out + 2] = positions[src + 2]
    vertices[out + 3] = normals[src]
    vertices[out + 4] = normals[src + 1]
    vertices[out + 5] = normals[src + 2]
  }
  const large = positions.length / 3 > 65536
  const indices = large ? Uint32Array.from(cells) : Uint16Array.from(cells)
  const vertex = uploadBuffer(gpu, `${label} vertices`, vertices, GPUBufferUsage.VERTEX)
  const index = uploadBuffer(gpu, `${label} indices`, indices, GPUBufferUsage.INDEX)

  return {
    bind(pass: GPURenderPassEncoder) {
      pass.setVertexBuffer(0, vertex)
      pass.setIndexBuffer(index, large ? 'uint32' : 'uint16')
    },
    count: indices.length,
  }
}

export function createDepthView(gpu: WebGPUContext) {
  let current: { texture: GPUTexture; view: GPUTextureView } | undefined
  return (width: number, height: number) => {
    if (current && current.texture.width === width && current.texture.height === height) return current.view
    if (current) gpu.resources.release(current.texture)
    const texture = gpu.resources.own(gpu.device.createTexture({
      label: 'Scene depth',
      size: [width, height],
      format: depthFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    }))
    current = { texture, view: texture.createView() }
    return current.view
  }
}
