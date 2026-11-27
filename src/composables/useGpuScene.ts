import {
  useDevicePixelRatio,
  useDocumentVisibility,
  useIntersectionObserver,
  usePreferredReducedMotion,
  useResizeObserver,
} from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import type { Ref, ShallowRef } from 'vue'
import { GPUUnavailable, openWebGPU, withValidation } from '../gpu/WebGPUContext'
import type { WebGPUContext } from '../gpu/WebGPUContext'
import { createFrame } from '../gpu/scene'
import type { GpuScene, SceneFactory, SceneInfo, ScenePopulation } from '../gpu/scene'

export function useGpuScene(
  canvas: Readonly<ShallowRef<HTMLCanvasElement | null>>,
  create: SceneFactory,
  options: { decorative?: boolean; telemetry?: boolean; paused?: Readonly<Ref<boolean>> } = {},
) {
  const state = shallowRef<'starting' | 'ready' | 'unavailable' | 'failed'>('starting')
  const detail = shallowRef('')
  const fps = shallowRef(0)
  const readout = shallowRef('')
  const info = shallowRef<SceneInfo>()
  const metrics = shallowRef<{ width: number; height: number; time: number; population?: ScenePopulation }>()
  const visible = shallowRef(true)
  const visibility = useDocumentVisibility()
  const suspended = computed(() => !visible.value || visibility.value !== 'visible')
  const { pixelRatio } = useDevicePixelRatio()
  const motion = usePreferredReducedMotion()
  const paused = () => options.paused?.value || (options.decorative && motion.value === 'reduce')
  const current = shallowRef<{ gpu: WebGPUContext; scene: GpuScene }>()
  let controller = new AbortController()
  let frame = createFrame()
  let raf = 0
  let previous = 0
  let runtime = 0
  let sampleTime = 0
  let sampleFrames = 0
  let dirty = true
  let refreshReadout = true
  let pending = 0
  let gpuLatency = 0
  let scale = 1
  let nextQualitySample = 0

  function suspend() {
    cancelAnimationFrame(raf)
    raf = previous = sampleTime = sampleFrames = 0
    nextQualitySample = performance.now() + 2200
  }

  function stop() {
    suspend()
    controller.abort()
    current.value = undefined
    pending = 0
  }

  function fail(error: unknown) {
    stop()
    detail.value = error instanceof Error ? error.message : String(error)
    state.value = error instanceof GPUUnavailable ? 'unavailable' : 'failed'
  }

  function schedule() {
    if (!raf && pending < 2 && current.value && visibility.value === 'visible' && visible.value && (!paused() || dirty)) {
      raf = requestAnimationFrame(render)
    }
  }

  function requestFrame() {
    dirty = true
    schedule()
  }

  function invalidate() {
    refreshReadout = true
    requestFrame()
  }

  function resize() {
    const surface = canvas.value
    if (!surface || !current.value) return
    const cssWidth = Math.max(1, surface.clientWidth)
    const cssHeight = Math.max(1, surface.clientHeight)
    const { device, isFallback } = current.value.gpu
    const pixelBudget = options.decorative ? 1500000 : 2304000
    const unit = Math.min(
      pixelRatio.value, isFallback ? 1.15 : 1.75,
      device.limits.maxTextureDimension2D / Math.max(cssWidth, cssHeight),
      Math.sqrt(pixelBudget / (cssWidth * cssHeight)),
    ) * scale
    const width = Math.max(1, Math.floor(cssWidth * unit))
    const height = Math.max(1, Math.floor(cssHeight * unit))
    if (surface.width !== width) surface.width = width
    if (surface.height !== height) surface.height = height
    frame.width = width
    frame.height = height
    invalidate()
  }

  async function start() {
    const surface = canvas.value
    if (!surface) return
    stop()
    controller = new AbortController()
    const { signal } = controller
    frame = createFrame()
    state.value = 'starting'
    detail.value = ''
    fps.value = 0
    readout.value = ''
    info.value = undefined
    metrics.value = undefined
    runtime = 0
    scale = 1
    gpuLatency = 0
    refreshReadout = true
    try {
      const gpu = await openWebGPU(surface, signal, Boolean(options.decorative))
      if (signal.aborted) return
      void gpu.device.lost.then(info => {
        if (!signal.aborted) fail(new Error(info.message || 'The WebGPU device was lost.'))
      })
      gpu.device.addEventListener('uncapturederror', event => {
        if (!signal.aborted) {
          event.preventDefault()
          fail(new Error(event.error.message))
        }
      }, { signal })
      const scene = await withValidation(gpu.device, () => {
        signal.throwIfAborted()
        return create(gpu)
      })
      if (signal.aborted) return
      current.value = { gpu, scene }
      resize()
    } catch (error) {
      if (!signal.aborted) fail(error)
    }
  }

  function render(now: number) {
    raf = 0
    const session = current.value
    if (!session || pending >= 2 || !visible.value || visibility.value !== 'visible') return
    const elapsed = previous ? (now - previous) / 1000 : 0
    const frozen = paused()
    previous = now
    frame.dt = frozen ? 0 : Math.min(elapsed, .05)
    frame.time += frame.dt
    if (!frozen && elapsed > 0) {
      runtime += elapsed
      sampleTime += elapsed
      sampleFrames++
      if (sampleTime >= .75) {
        frame.fps = Math.round(sampleFrames / sampleTime)
        fps.value = frame.fps
        sampleTime = sampleFrames = 0
        refreshReadout = true
        if (now >= nextQualitySample) {
          nextQualitySample = now + 2200
          const next = frame.fps < 43 && gpuLatency > 20 ? Math.max(.60, scale - .12)
            : frame.fps >= 54 && gpuLatency < 13 ? Math.min(1, scale + .08) : scale
          if (next !== scale) {
            scale = next
            resize()
          }
        }
      }
    }

    try {
      const { gpu, scene } = session
      const encoder = gpu.device.createCommandEncoder()
      scene.frame(encoder, gpu.context.getCurrentTexture().createView(), frame)
      gpu.device.queue.submit([encoder.finish()])
      if (refreshReadout) {
        readout.value = scene.readout?.() ?? ''
        info.value = scene.info?.()
        if (options.telemetry) {
          const population = scene.population?.()
          metrics.value = { width: population?.resolution?.[0] ?? frame.width, height: population?.resolution?.[1] ?? frame.height, time: runtime, population }
        }
        refreshReadout = false
      }

      // Bound queued frames so slow GPUs do not accumulate work behind the user's input.
      const submitted = performance.now()
      pending++
      void gpu.device.queue.onSubmittedWorkDone().then(() => {
        if (current.value !== session) return
        pending--
        gpuLatency += (performance.now() - submitted - gpuLatency) * .12
        state.value = 'ready'
        schedule()
      }, error => {
        if (current.value === session) fail(error)
      })
    } catch (error) {
      fail(error)
      return
    }
    const pointer = frame.pointer
    pointer.dragX = pointer.dragY = pointer.wheel = 0
    pointer.pressed = false
    dirty = false
    schedule()
  }

  function updatePointer(event: PointerEvent | WheelEvent, bounds: DOMRect, phase: 'move' | 'down' | 'up' | 'leave' | 'wheel') {
    const pointer = frame.pointer
    if (phase === 'leave') {
      pointer.active = pointer.down = false
      pointer.button = -1
    } else if (bounds.width > 0 && bounds.height > 0) {
      const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) * 2 / bounds.width - 1))
      const y = Math.max(-1, Math.min(1, 1 - (event.clientY - bounds.top) * 2 / bounds.height))
      if (phase === 'move' && pointer.down) {
        pointer.dragX += x - pointer.x
        pointer.dragY += y - pointer.y
      }
      pointer.x = x
      pointer.y = y
      pointer.active = true
      if (phase === 'down') {
        pointer.down = pointer.pressed = true
        pointer.button = 'button' in event ? event.button : 0
      }
      if (phase === 'up') {
        pointer.down = false
        pointer.button = -1
      }
      if ('deltaY' in event) pointer.wheel += Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 120)
    }
    if (!options.decorative || !paused()) requestFrame()
  }

  function reset() {
    frame.time = 0
    runtime = 0
    current.value?.scene.reset?.()
    invalidate()
  }

  function action() {
    current.value?.scene.action?.()
    invalidate()
  }

  function resetView() {
    current.value?.scene.resetView?.()
    invalidate()
  }

  function pick(x: number, y: number) {
    current.value?.scene.pick?.(x, y)
    invalidate()
  }

  useResizeObserver(canvas, resize)
  watch(pixelRatio, resize)
  useIntersectionObserver(canvas, ([entry]) => { visible.value = entry?.isIntersecting ?? false })
  watch([visibility, visible, paused], () => {
    suspend()
    if (!visible.value || visibility.value !== 'visible') {
      const pointer = frame.pointer
      pointer.active = pointer.down = pointer.pressed = false
      pointer.dragX = pointer.dragY = pointer.wheel = 0
      pointer.button = -1
    }
    invalidate()
  })
  onMounted(start)
  onBeforeUnmount(stop)

  return { state, detail, fps, readout, info, metrics, suspended, start, invalidate, reset, resetView, pick, action, updatePointer }
}
