import { mat4, vec3 } from 'gl-matrix'
import type { SceneFrame } from '../../gpu/scene'
import { centerOf } from './data'
import type { CameraMode, Position } from './data'
import { collides } from './mesh'
import type { Volume, World } from './mesh'

const EYE_HEIGHT = 1.65
const BODY_RADIUS = .26
const FOV = .69
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const isWalkMode = (mode: CameraMode) => mode === 'walk' || mode === 'fly' || mode === 'follow'
const forward = (keys: ReadonlySet<string>, positive: string, negative: string) =>
  Number(keys.has(positive)) - Number(keys.has(negative))

export interface CameraInput {
  mode: CameraMode
  keys: ReadonlySet<string>
  speed: number
  autoOrbit: boolean
  reducedMotion: boolean
}

export function createCamera(initialWorld: World) {
  let world = initialWorld
  let mode: CameraMode = 'orbit'
  let yaw = .62, pitch = .74
  let heading = -Math.PI / 2, lookPitch = 0, followDistance = 5
  let wantedDistance = world.distance, distance = wantedDistance
  const target = vec3.fromValues(...world.focus)
  const wanted = vec3.clone(target)
  const walker = vec3.fromValues(...world.spawn)
  const velocity = vec3.create()
  const eye = vec3.create()
  const direction = vec3.create()
  const viewTarget = vec3.create()
  const up = vec3.fromValues(0, 1, 0)
  const view = mat4.create()
  const projection = mat4.create()
  const vp = mat4.create()
  const inverse = mat4.create()

  function reset() {
    yaw = world.id === 'campus' ? .62 : .54
    pitch = .74
    vec3.set(wanted, ...world.focus)
    wantedDistance = world.distance
    vec3.set(walker, ...world.spawn)
    vec3.zero(velocity)
    heading = world.id === 'campus' ? Math.PI / 2 : Math.PI
    lookPitch = 0
  }
  reset()

  function setWorld(next: World) {
    const sameModel = world.id === next.id
    world = next
    if (sameModel) {
      vec3.set(wanted, ...world.focus)
      wantedDistance = world.distance
      return
    }
    reset()
    vec3.copy(target, wanted)
    distance = wantedDistance
  }

  function focus(thing: Volume) {
    const [x, z] = centerOf(thing.bounds)
    const [x1, z1, x2, z2] = thing.bounds
    vec3.set(wanted, x, (thing.top + thing.base) * .5, z)
    wantedDistance = Math.max(5.4, Math.max(x2 - x1, z2 - z1, thing.top - thing.base) * 2.16)
    pitch = .69
  }

  function orient(orientation: 'top' | 'horizontal') {
    pitch = orientation === 'top' ? Math.PI / 2 - .005 : .12
    if (orientation === 'top') yaw = 0
  }

  function zoom(factor: number) {
    if (mode === 'follow') followDistance = clamp(followDistance * factor, 1.8, 26)
    else wantedDistance = clamp(wantedDistance * factor, world.id === 'campus' ? 2.5 : .9, world.distance * 2.9)
  }

  function look(dx: number, dy: number) {
    heading -= dx * .0025
    lookPitch = clamp(lookPitch - dy * .0025, -1.47, 1.47)
  }

  function place(position: Position, bearing: number) {
    if (collides(world, position, BODY_RADIUS, EYE_HEIGHT - BODY_RADIUS)) return
    vec3.set(walker, ...position)
    vec3.zero(velocity)
    heading = bearing
    lookPitch = 0
  }

  function move(dx: number, dy: number, dz: number, flying: boolean) {
    // Substeps keep sprinting from tunnelling through the thin geometry around doorways.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / .14))
    const x = dx / steps, y = dy / steps, z = dz / steps
    const body = flying ? 0 : EYE_HEIGHT - BODY_RADIUS
    const radius = flying ? .14 : BODY_RADIUS
    for (let i = 0; i < steps; i++) {
      const height = clamp(walker[1] + y, world.floor + .22, world.flyLimit)
      if (flying && !collides(world, [walker[0], height, walker[2]], radius)) walker[1] = height
      if (x && !collides(world, [walker[0] + x, walker[1], walker[2]], radius, body)) walker[0] += x
      if (z && !collides(world, [walker[0], walker[1], walker[2] + z], radius, body)) walker[2] += z
    }
  }

  function update({ dt, width, height, pointer }: SceneFrame, input: CameraInput) {
    const walking = isWalkMode(input.mode)
    const flying = input.mode === 'fly'
    if (input.mode !== mode) {
      vec3.zero(velocity)
      if (walking && !flying) {
        walker[1] = world.floor + EYE_HEIGHT
        if (collides(world, [walker[0], walker[1], walker[2]], BODY_RADIUS, EYE_HEIGHT - BODY_RADIUS)) {
          vec3.set(walker, ...world.spawn)
        }
      }
      mode = input.mode
    }
    const aspect = width / height
    if (walking) {
      heading -= pointer.dragX * 1.65
      lookPitch = clamp(lookPitch + pointer.dragY * 1.1, -1.47, 1.47)
      if (pointer.wheel && mode === 'follow') zoom(Math.exp(pointer.wheel * .002))
      const pace = world.walkSpeed * input.speed * (flying ? 2.4 : 1) * (input.keys.has('Shift') ? 2.2 : 1)
      const a = forward(input.keys, 'KeyW', 'KeyS')
      const b = forward(input.keys, 'KeyD', 'KeyA')
      const c = flying ? forward(input.keys, 'KeyE', 'KeyQ') : 0
      const step = pace / Math.max(1, Math.hypot(a, b, c))
      const sx = Math.sin(heading), cz = Math.cos(heading)
      const ease = 1 - Math.exp(-dt * 19)
      velocity[0] += ((sx * a - cz * b) * step - velocity[0]) * ease
      velocity[1] += (c * step - velocity[1]) * ease
      velocity[2] += ((cz * a + sx * b) * step - velocity[2]) * ease
      if (dt && vec3.squaredLength(velocity) > 1e-5) {
        move(velocity[0] * dt, velocity[1] * dt, velocity[2] * dt, flying)
      }
      vec3.copy(eye, walker)
      vec3.set(direction, sx * Math.cos(lookPitch), Math.sin(lookPitch), cz * Math.cos(lookPitch))
      vec3.add(viewTarget, eye, direction)
      if (mode === 'follow') {
        vec3.copy(viewTarget, walker)
        const boomPitch = clamp(.27 - lookPitch, -.07, 1.14)
        vec3.set(direction, -sx * Math.cos(boomPitch), Math.sin(boomPitch), -cz * Math.cos(boomPitch))
        for (let step = .2; step <= followDistance; step += .2) {
          const x = walker[0] + direction[0] * step
          const y = walker[1] + direction[1] * step
          const z = walker[2] + direction[2] * step
          if (y < world.floor + .3 || collides(world, [x, y, z], .16)) break
          vec3.set(eye, x, y, z)
        }
        if (vec3.exactEquals(eye, viewTarget)) vec3.add(viewTarget, eye, [sx, 0, cz])
      }
    } else {
      yaw -= pointer.dragX * 2.5
      pitch = clamp(pitch + pointer.dragY * 1.7, .09, Math.PI / 2 - .005)
      if (input.autoOrbit && !pointer.down) yaw += dt * .22
      if (pointer.wheel) zoom(Math.exp(pointer.wheel * .002))
      const ease = input.reducedMotion ? 1 : 1 - Math.exp(-Math.max(dt, .016) * 9)
      vec3.lerp(target, target, wanted, ease)
      distance += (wantedDistance - distance) * ease
      const fitDistance = distance * Math.max(1, 1.16 / aspect)
      const horizontal = Math.cos(pitch) * fitDistance
      vec3.set(eye, target[0] + Math.sin(yaw) * horizontal,
        target[1] + Math.sin(pitch) * fitDistance, target[2] + Math.cos(yaw) * horizontal)
      vec3.copy(viewTarget, target)
    }
    mat4.lookAt(view, eye, viewTarget, up)
    const near = walking ? .065 : Math.max(.065, distance * .009)
    mat4.perspectiveZO(projection, FOV, aspect, near, world.id === 'campus' ? 3200 : Math.max(500, world.distance * 8))
    mat4.multiply(vp, projection, view)
    mat4.invert(inverse, vp)
    const range = walking ? (mode === 'fly' ? Math.max(3, walker[1] - world.floor) : 4) : vec3.distance(eye, target)
    const bearing = Math.atan2(viewTarget[0] - eye[0], eye[2] - viewTarget[2]) * 180 / Math.PI
    const tilt = Math.atan2(viewTarget[1] - eye[1], Math.hypot(viewTarget[0] - eye[0], viewTarget[2] - eye[2])) * 180 / Math.PI
    return { eye, vp, range, walker, bearing, pitch: tilt }
  }

  function ray(x: number, y: number) {
    const near = vec3.transformMat4(vec3.create(), [x, y, 0], inverse)
    const far = vec3.transformMat4(vec3.create(), [x, y, .99], inverse)
    const direction = vec3.normalize(far, vec3.subtract(far, far, near))
    return { origin: [near[0], near[1], near[2]] as const, direction: [direction[0], direction[1], direction[2]] as const }
  }

  return { setWorld, reset, focus, orient, zoom, look, place, update, ray }
}
