import { GPUResourceManager } from './GPUResourceManager'

export class GPUUnavailable extends Error {}

export async function openWebGPU(canvas: HTMLCanvasElement, signal: AbortSignal, decorative: boolean) {
  if (!isSecureContext) throw new GPUUnavailable('WebGPU requires HTTPS or localhost.')
  if (!navigator.gpu) throw new GPUUnavailable('This browser does not expose WebGPU.')
  const adapter = await navigator.gpu.requestAdapter()
  signal.throwIfAborted()
  if (!adapter) throw new GPUUnavailable('The browser could not find a WebGPU adapter.')

  const device = await adapter.requestDevice()
  if (signal.aborted) {
    device.destroy()
    signal.throwIfAborted()
  }

  const resources = new GPUResourceManager()
  let context: GPUCanvasContext | null = null
  signal.addEventListener('abort', () => {
    context?.unconfigure()
    resources.dispose()
    device.destroy()
  }, { once: true })
  context = canvas.getContext('webgpu')
  if (!context) throw new GPUUnavailable('The browser could not initialize a WebGPU canvas.')
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: decorative ? 'premultiplied' : 'opaque' })

  return { device, resources, context, format, signal, isFallback: adapter.info?.isFallbackAdapter ?? false }
}

export type WebGPUContext = Awaited<ReturnType<typeof openWebGPU>>

export async function withValidation<T>(device: GPUDevice, create: () => Promise<T>) {
  device.pushErrorScope('validation')
  const [result] = await Promise.allSettled([Promise.resolve().then(create)])
  const error = await device.popErrorScope()
  if (result.status === 'rejected') throw result.reason
  if (error) throw new Error(error.message)
  return result.value
}

export async function compileWGSL(device: GPUDevice, label: string, code: string) {
  const module = device.createShaderModule({ label, code })
  if (typeof module.getCompilationInfo !== 'function') return module
  const info = await module.getCompilationInfo()
  const errors = info.messages.filter(message => message.type === 'error')
  if (errors.length) {
    throw new Error(`${label}: ${errors.map(error => `${error.lineNum}:${error.linePos} ${error.message}`).join('; ')}`)
  }
  return module
}
