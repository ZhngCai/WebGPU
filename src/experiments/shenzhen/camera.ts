import { mat4, vec3, vec4 } from 'gl-matrix'
import type { SceneFrame } from '../../gpu/scene'
import { metersPerPixel } from './projection'

export type MapMode = '2D' | '3D'
type Goal = { x: number; z: number; distance: number; yaw: number; pitch: number }

const FOV = .82
const MIN_DISTANCE = 140
const MAX_DISTANCE = 72000

export class MapCamera {
  target = [0, 0]
  distance = 28000
  yaw = 0
  pitch = .78
  mode: MapMode = '3D'
  readonly eye = vec3.create()
  readonly vp = mat4.create()
  readonly inverse = mat4.create()
  width = 1
  height = 1
  #goal: Goal | null = null
  #dragging = false

  reset(mode = this.mode) {
    this.mode = mode
    this.#goal = {
      x: 0, z: 0,
      distance: mode === '2D' ? 23000 : 28000,
      yaw: 0,
      pitch: mode === '2D' ? Math.PI / 2 : .78,
    }
  }

  setMode(mode: MapMode) {
    if (mode === this.mode) return
    this.mode = mode
    this.#goal = {
      x: this.target[0], z: this.target[1],
      distance: mode === '2D' ? Math.min(this.distance, 30000) : this.distance,
      yaw: this.yaw,
      pitch: mode === '2D' ? Math.PI / 2 : .78,
    }
  }

  focus(x: number, z: number, distance = this.distance, pitch = this.mode === '2D' ? Math.PI / 2 : .78) {
    this.#goal = {
      x, z,
      distance: Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, distance)),
      yaw: this.yaw,
      pitch,
    }
  }

  cancelGoal() {
    this.#goal = null
  }

  zoomBy(factor: number) {
    this.#goal = null
    this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this.distance * factor))
  }

  zoomAt(factor: number, x: number, y: number) {
    const before = this.groundPoint(x, y)
    const old = this.distance
    this.zoomBy(factor)
    if (before) {
      const keep = Math.max(0, 1 - this.distance / old) * .82
      this.target[0] += (before[0] - this.target[0]) * keep
      this.target[1] += (before[1] - this.target[1]) * keep
    }
  }

  update(frame: SceneFrame, heightAt: (x: number, z: number) => number) {
    const pointer = frame.pointer
    this.width = frame.width
    this.height = frame.height
    this.#dragging = pointer.down && (Math.abs(pointer.dragX) + Math.abs(pointer.dragY) > 0)
    if (this.#dragging) {
      this.#goal = null
      const scale = this.mode === '2D' ? this.distance * .78 : this.distance * .72
      if (this.mode === '3D' && pointer.button === 2) {
        this.yaw -= pointer.dragX * 2.5
        this.pitch = Math.max(.12, Math.min(1.48, this.pitch + pointer.dragY * 1.9))
      } else {
        this.target[0] -= pointer.dragX * scale
        this.target[1] += pointer.dragY * scale
      }
    }
    if (pointer.wheel) {
      const before = this.groundPoint(pointer.x, pointer.y)
      const old = this.distance
      this.zoomBy(Math.exp(pointer.wheel * .0017))
      if (before) {
        const keep = Math.max(0, 1 - this.distance / old) * .82
        this.target[0] += (before[0] - this.target[0]) * keep
        this.target[1] += (before[1] - this.target[1]) * keep
      }
    }
    if (this.#goal && frame.dt > 0) {
      const ease = 1 - Math.exp(-frame.dt * 5.2)
      this.target[0] += (this.#goal.x - this.target[0]) * ease
      this.target[1] += (this.#goal.z - this.target[1]) * ease
      this.distance += (this.#goal.distance - this.distance) * ease
      this.yaw += (this.#goal.yaw - this.yaw) * ease
      this.pitch += (this.#goal.pitch - this.pitch) * ease
      if (Math.abs(this.#goal.distance - this.distance) < 2 && Math.abs(this.#goal.x - this.target[0]) < .5) this.#goal = null
    }

    const ground = heightAt(this.target[0], this.target[1])
    const center = vec3.fromValues(this.target[0], Math.max(0, ground) + 4, this.target[1])
    if (this.mode === '2D') {
      const half = this.distance * .78
      const aspect = this.width / this.height
      vec3.set(this.eye, this.target[0], Math.max(2000, this.distance * 2), this.target[1] + .01)
      mat4.lookAt(this.vp, this.eye, vec3.fromValues(this.target[0], 0, this.target[1]), vec3.fromValues(0, 0, -1))
      mat4.orthoZO(this.inverse, -half * aspect, half * aspect, -half, half, .1, this.distance * 6 + 5000)
      mat4.multiply(this.vp, this.inverse, this.vp)
    } else {
      const flat = Math.cos(this.pitch) * this.distance
      vec3.set(this.eye, center[0] + Math.sin(this.yaw) * flat, center[1] + Math.sin(this.pitch) * this.distance, center[2] + Math.cos(this.yaw) * flat)
      const floor = heightAt(this.eye[0], this.eye[2]) + 3
      if (this.eye[1] < floor) this.eye[1] = floor
      mat4.lookAt(this.vp, this.eye, center, vec3.fromValues(0, 1, 0))
      mat4.perspectiveZO(this.inverse, FOV, this.width / this.height, 1, 120000)
      mat4.multiply(this.vp, this.inverse, this.vp)
    }
    mat4.invert(this.inverse, this.vp)
  }

  get level(): 'City' | 'District' | 'Street' | 'Building' | 'Close-up' | 'Shop' {
    if (this.distance > 20000) return 'City'
    if (this.distance > 7000) return 'District'
    if (this.distance > 2200) return 'Street'
    if (this.distance > 800) return 'Building'
    if (this.distance > 320) return 'Close-up'
    return 'Shop'
  }

  get lod() {
    if (this.distance > 20000) return 0
    if (this.distance > 7000) return 1
    if (this.distance > 2200) return 2
    if (this.distance > 800) return 3
    return 4
  }

  get zoom() {
    return Math.max(1, Math.min(20, 10 + Math.log2(60000 / this.distance)))
  }

  get pixelScale() {
    if (this.mode === '2D') return this.distance * 1.56 / Math.max(1, this.height)
    return metersPerPixel(this.distance, this.height, FOV)
  }

  groundPoint(x: number, y: number): [number, number] | null {
    const ray = this.ray(x, y)
    if (!ray) return null
    if (Math.abs(ray.direction[1]) < 1e-6) return [ray.origin[0], ray.origin[2]]
    const t = -ray.origin[1] / ray.direction[1]
    if (t < 0) return null
    return [ray.origin[0] + ray.direction[0] * t, ray.origin[2] + ray.direction[2] * t]
  }

  ray(x: number, y: number) {
    const near = vec3.fromValues(x, y, 0)
    const far = vec3.fromValues(x, y, 1)
    vec3.transformMat4(near, near, this.inverse)
    vec3.transformMat4(far, far, this.inverse)
    const direction = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), far, near))
    return { origin: near, direction }
  }

  project(x: number, y: number, z: number) {
    const clip = vec4.transformMat4(vec4.create(), [x, y, z, 1], this.vp)
    if (clip[3] <= 0) return null
    const nx = clip[0] / clip[3]
    const ny = clip[1] / clip[3]
    if (nx < -1.2 || nx > 1.2 || ny < -1.2 || ny > 1.2) return null
    return { x: (nx * .5 + .5) * this.width, y: (.5 - ny * .5) * this.height }
  }
}
