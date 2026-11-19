import { mat4, vec3 } from 'gl-matrix'
import type { SceneFrame } from './scene'

export function createOrbitCamera(config: {
  yaw: number
  pitch: number
  distance: number
  target?: [number, number, number]
  minDistance?: number
  maxDistance?: number
  fitAspect?: number
  minPitch?: number
  parallax?: number
}) {
  const center = vec3.fromValues(...(config.target ?? [0, 0, 0]))
  const up = vec3.fromValues(0, 1, 0)
  const eye = vec3.create()
  const view = mat4.create()
  const projection = mat4.create()
  const vp = mat4.create()
  let { yaw, pitch, distance } = config
  let steerX = 0
  let steerY = 0
  const min = config.minDistance ?? config.distance * .55
  const max = config.maxDistance ?? config.distance * 2

  return {
    eye,
    vp,
    reset() {
      yaw = config.yaw
      pitch = config.pitch
      distance = config.distance
      steerX = steerY = 0
    },
    update({ pointer, width, height, dt }: SceneFrame) {
      yaw -= pointer.dragX * 2.4
      pitch = Math.max(config.minPitch ?? -.10, Math.min(1.28, pitch + pointer.dragY * 1.7))
      distance = Math.max(min, Math.min(max, distance * Math.exp(pointer.wheel * .0019)))
      const aspect = width / height
      const radius = distance * Math.max(1, (config.fitAspect ?? 0) / aspect)
      if (config.parallax && dt > 0) {
        const strength = pointer.active && !pointer.down ? config.parallax : 0
        const ease = 1 - Math.exp(-dt * 4)
        steerX += (pointer.x * strength - steerX) * ease
        steerY += (pointer.y * strength * .55 - steerY) * ease
      }
      const flat = Math.cos(pitch + steerY) * radius
      vec3.set(eye, center[0] + Math.sin(yaw + steerX) * flat, center[1] + Math.sin(pitch + steerY) * radius, center[2] + Math.cos(yaw + steerX) * flat)
      mat4.lookAt(view, eye, center, up)
      mat4.perspectiveZO(projection, .68, aspect, .08, 65)
      mat4.multiply(vp, projection, view)
    },
  }
}
