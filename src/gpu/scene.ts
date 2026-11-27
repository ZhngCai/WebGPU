import type { WebGPUContext } from './WebGPUContext'

export interface ScenePointer {
  x: number
  y: number
  dragX: number
  dragY: number
  active: boolean
  down: boolean
  pressed: boolean
  wheel: number
  button: number
}

export interface SceneFrame {
  time: number
  dt: number
  width: number
  height: number
  fps: number
  pointer: ScenePointer
}

export interface SceneInfo {
  title: string
  formula: string
  atoms: number
  bonds: number
  description: string
  source: string
  selection: string
}

export interface ScenePopulation {
  count: number
  label: string
  resolution?: [number, number]
}

export interface GpuScene {
  frame(encoder: GPUCommandEncoder, target: GPUTextureView, frame: SceneFrame): void
  reset?(): void
  resetView?(): void
  pick?(x: number, y: number): void
  info?(): SceneInfo
  population?(): ScenePopulation
  action?(): void
  readout?(): string
}

export type SceneFactory = (gpu: WebGPUContext) => Promise<GpuScene>

export function createFrame(): SceneFrame {
  return {
    time: 0, dt: 0, width: 1, height: 1, fps: 0,
    pointer: { x: 0, y: 0, dragX: 0, dragY: 0, active: false, down: false, pressed: false, wheel: 0, button: -1 },
  }
}

export function uniformBuffer(gpu: WebGPUContext, label: string, data: Float32Array<ArrayBuffer>) {
  return gpu.resources.own(gpu.device.createBuffer({
    label,
    size: data.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))
}
