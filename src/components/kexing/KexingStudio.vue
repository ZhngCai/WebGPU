<script setup lang="ts">
import {
  ArrowDown, ArrowDownRight, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Box, Building2,
  ChevronRight, Compass, Crosshair, Footprints, Layers3, LocateFixed, Map as MapIcon, Maximize, Minimize,
  Minus, Moon, Orbit, Plane, Plus, RotateCcw, ScanLine, Search, Sun, UserRound,
} from '@lucide/vue'
import { useDocumentVisibility, useEventListener, useFullscreen, usePreferredReducedMotion } from '@vueuse/core'
import { computed, onMounted, onScopeDispose, shallowReactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'
import { useGpuScene } from '../../composables/useGpuScene'
import { copy } from '../../experiments/kexing/copy'
import { boundsOf, CAMPUS_SOURCE, centerOf, GOVERNMENT_SOURCE, OSM_COPYRIGHT, ringArea } from '../../experiments/kexing/data'
import type { Building, CameraMode, Campus } from '../../experiments/kexing/data'
import { evidenceCopy } from '../../experiments/kexing/evidenceCopy'
import type { PhotoOverlay } from '../../experiments/kexing/evidenceCopy'
import { campusWorld } from '../../experiments/kexing/mesh'
import type { TextureState } from '../../experiments/kexing/modelRenderer'
import { loadManifest, loadModelIndex, MAX_FLOORS, modelCache, modelWorld } from '../../experiments/kexing/models'
import type { ModelManifest, ModelReference } from '../../experiments/kexing/models'
import type { FloorPlan, Space } from '../../experiments/kexing/plan'
import { createKexingScene } from '../../experiments/kexing/scene'
import type { ViewerApi, ViewerSettings, ViewStatus } from '../../experiments/kexing/scene'
import KexingComparison from './KexingComparison.vue'
import KexingEvidence from './KexingEvidence.vue'
import KexingPlan from './KexingPlan.vue'

const props = defineProps<{ campus: Campus }>()
const { locale } = useI18n()
const router = useRouter()
const text = computed(() => locale.value === 'zh' ? copy.zh : copy.en)
const evidenceText = computed(() => locale.value === 'zh' ? evidenceCopy.zh : evidenceCopy.en)
const studio = useTemplateRef<HTMLElement>('studio')
const surface = useTemplateRef<HTMLCanvasElement>('surface')
const plan = useTemplateRef('plan')
const planar = shallowRef(false)
const floor = shallowRef<FloorPlan>()
const modelLoading = shallowRef(false)
const modelFailed = shallowRef(false)
const demoDate = shallowRef('')
const query = shallowRef('')
const componentQuery = shallowRef('')
const modelIndex = shallowRef<ModelReference[]>([])
const manifest = shallowRef<ModelManifest>()
const storeys = shallowRef<string[]>([])
const indexRequest = new AbortController()
const cache = modelCache()
const isolate = shallowRef(false)
const status = shallowRef<ViewStatus>()
const textures = shallowRef<TextureState>('none')
const photo = shallowRef<PhotoOverlay>()
const photoCompared = shallowRef(false)
const pointerLocked = shallowRef(false)
const visibility = useDocumentVisibility()
const motion = usePreferredReducedMotion()
const keys = new Set<string>()
const { isFullscreen, isSupported, toggle, exit } = useFullscreen(studio, { autoExit: true })
const campusScene = campusWorld(props.campus)
const settings = shallowReactive<ViewerSettings>({
  world: campusScene, selected: '', mode: 'orbit', keys, speed: 1, autoOrbit: false, reducedMotion: false,
  night: false, axis: 'y', cut: .5, roof: false, shell: true, structure: true, furniture: true,
  sourceMaterials: true, sourceFurniture: true, schematicFacade: true, demoLighting: true, hiddenParts: new Set<string>(),
})
const modeItems = [
  ['orbit', Orbit], ['walk', Footprints], ['follow', UserRound], ['fly', Plane], ['section', ScanLine],
] as const
const directionItems = [
  ['KeyW', 'forward', ArrowUp], ['KeyA', 'left', ArrowLeft], ['KeyS', 'back', ArrowDown], ['KeyD', 'right', ArrowRight],
] as const
const axes = ['x', 'y', 'z'] as const
let api: ViewerApi | undefined
let press = { x: 0, y: 0, id: -1 }
let modelRequest = 0
let modelController: AbortController | undefined

const { state, detail, fps, start, invalidate, updatePointer, pick } = useGpuScene(surface, gpu => createKexingScene(gpu, settings, {
  api: next => {
    api = next
    gpu.signal.addEventListener('abort', () => { if (api === next) api = undefined }, { once: true })
  },
  select: id => select(id),
  status: next => { status.value = next },
  textures: next => { textures.value = next },
}), { paused: planar })

const fallback = computed(() => state.value === 'failed' || state.value === 'unavailable')
const showPlan = computed(() => planar.value || fallback.value)
const roaming = computed(() => settings.mode === 'walk' || settings.mode === 'follow' || settings.mode === 'fly')
const isDemo = computed(() => settings.world.id === 'demo')
const isCampus = computed(() => settings.world.id === 'campus')
const isImported = computed(() => !!settings.world.import)
const importedBuilding = computed(() => props.campus.buildings.find(building => building.id === manifest.value?.buildingId))
const canPlan = computed(() => !isImported.value || !!floor.value)
const selected = computed(() => isCampus.value ? props.campus.buildings.find(building => building.id === settings.selected) : undefined)
const availableVersions = computed(() => modelIndex.value.filter(model => model.buildingId === selected.value?.id))
const room = computed(() => floor.value?.spaces.find(space => space.id === settings.selected))
const currentSpace = computed(() => floor.value?.spaces.find(space => space.id === status.value?.space))
const parts = computed(() => Array.from(new Map(settings.world.import?.chunks.flatMap(chunk =>
  chunk.parts.map(part => [part.id, part] as const))).values()))
const part = computed(() => parts.value.find(part => part.id === settings.selected))
const photoTarget = computed(() => {
  const building = importedBuilding.value ?? selected.value
  return building && { buildingId: building.id, buildingName: buildingName(building), version: manifest.value?.version,
    floorId: floor.value?.id, floorName: floor.value?.name }
})
const selectedName = computed(() => {
  if (room.value) return roomName(room.value)
  if (part.value) return part.value.type
  if (isDemo.value) return text.value.demoFloor
  if (isImported.value && importedBuilding.value) return floor.value?.name ?? buildingName(importedBuilding.value)
  return selected.value ? buildingName(selected.value) : text.value.overview
})
const snapshot = computed(() => manifest.value?.updated ?? (isDemo.value ? demoDate.value : props.campus.updated.slice(0, 10)))
const visibleLabels = computed(() => status.value?.labels.flatMap(label => {
  const building = props.campus.named.find(item => item.id === label.id)
  return building ? [{ ...label, name: buildingName(building) }] : []
}) ?? [])
const coordinates = computed(() => `${props.campus.origin[1].toFixed(5)}° N / ${props.campus.origin[0].toFixed(5)}° E`)
const hint = computed(() => showPlan.value ? text.value.planHint
  : text.value[settings.mode === 'walk' ? 'firstHint' : settings.mode === 'fly' ? 'flyHint' : settings.mode === 'follow' ? 'followHint' : 'orbitHint'])
const metres = (number: number, unit = 'm') => `${number.toLocaleString(locale.value, { maximumFractionDigits: 1 })} ${unit}`
const areaOf = (space: Space) => Math.abs(ringArea(space.boundary))
const filteredParts = computed(() => {
  const term = componentQuery.value.toLocaleLowerCase()
  return parts.value.filter(part => `${part.id} ${part.type}`.toLocaleLowerCase().includes(term)).slice(0, 60)
})
const rooms = computed(() => {
  const filters = query.value.toLocaleLowerCase().replace(/(?:m²|㎡|m2)/g, '').trim().split(/\s+/).filter(Boolean)
  return floor.value?.spaces.filter(space => {
    if (!filters.length) return true
    const localized = space.type ? [copy.en.room[space.type], copy.zh.room[space.type]] : []
    const area = areaOf(space)
    const haystack = [space.id, space.name, ...localized, area.toFixed(1), Math.round(area)].join(' ').toLocaleLowerCase()
    return filters.every(piece => haystack.includes(piece))
  }) ?? []
})

const buildingFields = computed(() => {
  const building = selected.value
  if (!building) return []
  const t = text.value
  const [lon, lat] = props.campus.unproject(centerOf(building.bounds))
  return [
    [t.area, metres(building.area, 'm²')],
    ['WGS84', `${lat.toFixed(5)}° N / ${lon.toFixed(5)}° E`],
    [t.height, building.height === undefined ? t.noReal : metres(building.height)],
    ...(building.height === undefined ? [[t.renderHeight, metres(building.top)]] : []),
    [t.levelCount, building.levels ?? t.noReal],
    [t.material, building.material === 'glass' ? t.glass : building.material ?? t.noReal],
    [t.floorDirectory, t.noReal],
    [t.texture, t.noReal],
  ]
})

function buildingName(building: Building) {
  return (locale.value === 'en' && building.nameEn) || building.name || `OSM ${building.id.split('/')[1]}`
}

function roomName(space: Space) {
  return space.name ?? (space.type ? text.value.room[space.type] : space.id)
}

const roomFields = computed(() => {
  const t = text.value
  const layout = floor.value
  const space = room.value
  if (part.value) {
    const id = part.value.id
    const boxes = settings.world.import?.chunks.flatMap(chunk =>
      chunk.parts.filter(item => item.id === id).map(item => item.bounds)) ?? []
    const extents = ([0, 2, 1] as const).map(axis =>
      Math.max(...boxes.map(bounds => bounds[1][axis])) - Math.min(...boxes.map(bounds => bounds[0][axis])))
    return [[evidenceText.value.componentId, id], [t.type, part.value.type],
      [evidenceText.value.modelBounds, `${extents.map(value => value.toFixed(2)).join(' × ')} m`]]
  }
  if (!layout) return []
  if (!space) return [
    [t.elevation, metres(layout.elevation)],
    [t.floorHeight, layout.height === undefined ? t.noReal : metres(layout.height)],
    [t.roomCount, layout.spaces.length],
  ]
  const [x, z, east, south] = boundsOf(space.boundary)
  return [
    [t.roomID, space.id],
    [t.floorDirectory, layout.id],
    ...(space.elevation === undefined ? [] : [[t.elevation, metres(space.elevation)]]),
    [t.type, space.type ? t.room[space.type] : t.noReal],
    [t.area, metres(areaOf(space), 'm²')],
    [t.dimensions, `${(east - x).toFixed(1)} × ${(south - z).toFixed(1)} × ${space.height ?? '—'} m`],
  ]
})

async function loadContent(load: (signal: AbortSignal) => Promise<() => void>) {
  modelController?.abort()
  const controller = new AbortController()
  modelController = controller
  const request = ++modelRequest
  modelLoading.value = true
  modelFailed.value = false
  try {
    const apply = await load(controller.signal)
    if (request === modelRequest && !controller.signal.aborted) apply()
  } catch {
    if (request === modelRequest && !controller.signal.aborted) modelFailed.value = true
  } finally {
    if (request === modelRequest) modelLoading.value = false
  }
}

function openDemo() {
  if (isDemo.value) return
  void loadContent(async () => {
    const demo = await import('../../experiments/kexing/demo')
    return () => {
      manifest.value = undefined
      cache.clear()
      settings.world = demo.demoWorld()
      floor.value = demo.demoFloor
      demoDate.value = demo.demoVersion
      reset()
    }
  })
}

function showRegistered(model: ModelManifest, ids: string[], signal: AbortSignal) {
  return modelWorld(model, props.campus, ids, cache, signal).then(({ world, floorPlan }) => () => {
    manifest.value = model
    storeys.value = ids
    floor.value = floorPlan
    if (!floorPlan) planar.value = false
    settings.selected = ''
    settings.world = world
    settings.hiddenParts = new Set<string>()
    settings.autoOrbit = false
    query.value = componentQuery.value = ''
    if (settings.mode !== 'section') setMode('orbit', false)
    invalidate()
  })
}

function openModel(reference: ModelReference) {
  void loadContent(async signal => {
    const model = await loadManifest(reference, props.campus, signal)
    const ids = model.exterior.length ? [] : model.floors.slice(0, 1).map(floor => floor.id)
    return showRegistered(model, ids, signal)
  })
}

function changeFloor(id?: string, add = false) {
  const model = manifest.value
  if (!model) return
  const previous = storeys.value
  const ids = !id ? [] : !add ? [id] : previous.includes(id) ? previous.filter(item => item !== id)
    : previous.length ? [...previous.slice(0, -1), id, previous.at(-1)!] : [id]
  if (add && (!ids.length || ids.length > MAX_FLOORS)) return
  void loadContent(signal => showRegistered(model, ids, signal))
}

function togglePart(id: string) {
  const next = new Set(settings.hiddenParts)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  settings.hiddenParts = next
}

function openCampus() {
  modelRequest++
  modelController?.abort()
  modelLoading.value = modelFailed.value = false
  manifest.value = undefined
  cache.clear()
  settings.world = campusScene
  floor.value = undefined
  reset()
}

function enterDemo(inside: boolean) {
  if (showPlan.value || !isDemo.value) return
  if (inside && room.value?.entry) api?.place(room.value.entry.position, room.value.entry.bearing)
  else api?.reset()
  setMode('walk')
}

function isolateFloor() {
  isolate.value = !isolate.value
  settings.roof = false
  settings.shell = !isolate.value
}

function select(id: string, fromPlan = false) {
  settings.selected = id
  if (roaming.value) setMode('orbit', false)
  const target = settings.world.volumes.find(volume => volume.id === id)
  if (target) {
    api?.focus(target)
    if (!fromPlan && showPlan.value) plan.value?.focus(target.bounds)
  }
  invalidate()
}

function releaseControl() {
  keys.clear()
  if (surface.value && document.pointerLockElement === surface.value) document.exitPointerLock()
}

function setMode(mode: CameraMode, focus = true) {
  if (state.value !== 'ready' && mode !== 'orbit') return
  if (isImported.value && mode !== 'orbit' && mode !== 'section') return
  releaseControl()
  settings.mode = mode
  if (mode !== 'section' && !isDemo.value) settings.shell = true
  settings.autoOrbit = false
  if (focus && roaming.value) surface.value?.focus({ preventScroll: true })
  invalidate()
}

function setPlan(next: boolean) {
  if (next && !canPlan.value) return
  if (next) setMode('orbit', false)
  planar.value = next
  if (!next && settings.selected) select(settings.selected)
}

function pickFromPlan(id: string) {
  if (isImported.value && !canPlan.value) openCampus()
  select(id, true)
}

function searchRoom(event: KeyboardEvent) {
  if (event.key !== 'Enter' || !rooms.value.length) return
  event.preventDefault()
  select(rooms.value[0].id)
}

function reset() {
  setMode('orbit')
  settings.selected = ''
  settings.shell = settings.structure = true
  settings.roof = false
  settings.hiddenParts = new Set<string>()
  settings.sourceMaterials = settings.sourceFurniture = true
  settings.schematicFacade = settings.demoLighting = true
  query.value = componentQuery.value = ''
  isolate.value = false
  api?.reset()
  plan.value?.reset()
  invalidate()
}

function zoom(factor: number) {
  if (showPlan.value) plan.value?.zoom(factor)
  else api?.zoom(factor)
  invalidate()
}

function orient(next: 'top' | 'horizontal') {
  if (roaming.value) setMode('orbit', false)
  api?.orient(next)
  invalidate()
}

function down(event: PointerEvent) {
  if (!surface.value || document.pointerLockElement || event.button !== 0) return
  surface.value.focus({ preventScroll: true })
  surface.value.setPointerCapture(event.pointerId)
  press = { x: event.clientX, y: event.clientY, id: event.pointerId }
  updatePointer(event, surface.value.getBoundingClientRect(), 'down')
}

function up(event: PointerEvent) {
  const canvas = surface.value
  if (!canvas || press.id !== event.pointerId) return
  press.id = -1
  const bounds = canvas.getBoundingClientRect()
  updatePointer(event, bounds, 'up')
  if (event.type !== 'pointerup' || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) return
  if (settings.mode === 'walk' && event.pointerType === 'mouse' && typeof canvas.requestPointerLock === 'function') {
    try { void Promise.resolve(canvas.requestPointerLock()).catch(() => {}) } catch { /* Drag-to-look remains available. */ }
  } else if (!roaming.value) {
    pick((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2)
  }
}

function movePointer(event: PointerEvent, phase: 'move' | 'wheel' | 'leave') {
  if (surface.value && !pointerLocked.value) updatePointer(event, surface.value.getBoundingClientRect(), phase)
}

function touchMove(event: PointerEvent, code: string) {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.setPointerCapture(event.pointerId)
  keys.add(code)
}

function movementKey(event: KeyboardEvent, pressed: boolean) {
  const code = event.code.startsWith('Shift') ? 'Shift' : event.code
  if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Shift'].includes(code)) return
  if (!pressed) {
    keys.delete(code)
    return
  }
  if (!roaming.value || document.activeElement !== surface.value && !pointerLocked.value) return
  event.preventDefault()
  keys.add(code)
}

useEventListener('keydown', event => {
  if (event.key !== 'Escape') {
    movementKey(event, true)
    return
  }
  if (event.defaultPrevented || event.repeat) return
  if (roaming.value) {
    setMode('orbit', false)
    surface.value?.focus({ preventScroll: true })
  } else if (isFullscreen.value) void exit()
  else if (!(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) {
    void router.push({ name: 'experiments' })
  }
})
useEventListener('keyup', event => movementKey(event, false))
useEventListener('blur', releaseControl)
useEventListener(document, 'pointerlockchange', () => {
  const next = !!surface.value && document.pointerLockElement === surface.value
  if (!next && pointerLocked.value && settings.mode === 'walk') setMode('orbit', false)
  pointerLocked.value = next
})
useEventListener(document, 'mousemove', event => {
  if (pointerLocked.value) api?.look(event.movementX, event.movementY)
})
watch(visibility, value => { if (value !== 'visible') releaseControl() })
watch(motion, value => { settings.reducedMotion = value === 'reduce' }, { immediate: true })
watch(settings, invalidate)
watch(() => settings.world, world => {
  status.value = undefined
  api?.setWorld(world)
}, { flush: 'sync' })
watch(fallback, value => { if (value) setMode('orbit', false) })
onMounted(async () => {
  try {
    modelIndex.value = await loadModelIndex(indexRequest.signal)
  } catch {
    // The optional catalog must not prevent the public campus from opening.
  }
})
onScopeDispose(() => {
  modelRequest++
  indexRequest.abort()
  modelController?.abort()
  releaseControl()
})
</script>

<template>
  <section ref="studio" class="studio" :aria-label="text.subtitle">
    <header class="masthead">
      <div>
        <RouterLink class="back mono" :to="{ name: 'experiments' }"><ArrowLeft :size="14" /> {{ $t('common.back') }}</RouterLink>
        <p class="kicker mono"><span></span> STUDY 11 / {{ text.city }}</p>
        <h1>{{ text.brand }}<span>.</span></h1>
        <p class="subtitle">{{ text.subtitle }}</p>
      </div>
      <div v-if="!isDemo" class="datum mono" aria-hidden="true">
        <span><Crosshair :size="13" /> SITE DATUM / EPSG:4326</span>
        <strong>{{ coordinates }}</strong>
      </div>
    </header>

    <div class="workbench">
      <header class="toolbar">
        <div class="breadcrumb">
          <span class="site-icon"><Building2 :size="19" /></span>
          <span>{{ isDemo ? text.demo : isImported ? text.buildingModel : text.campus }}</span>
          <template v-if="importedBuilding"><ChevronRight :size="14" /><strong>{{ buildingName(importedBuilding) }}</strong></template>
          <template v-if="floor"><ChevronRight :size="14" /><strong>{{ floor.name ?? floor.id }}</strong></template>
          <template v-if="selected || room || isDemo && roaming">
            <ChevronRight :size="14" /><strong>{{ isDemo && roaming ? currentSpace ? roomName(currentSpace) : text.outside : selectedName }}</strong>
          </template>
        </div>
        <div class="toolbar-actions">
          <nav class="dataset-tabs mono" :aria-label="text.datasets">
            <button type="button" :aria-pressed="isCampus" @click="openCampus"><MapIcon :size="14" />{{ text.campus }}</button>
            <button type="button" :aria-pressed="isDemo" :disabled="modelLoading" @click="openDemo"><Layers3 :size="14" />{{ text.demo }}</button>
          </nav>
          <span v-if="isCampus" class="badge map-badge">{{ text.osm }}</span>
          <span class="badge grade-badge">{{ manifest ? `${manifest.accuracy} · ${manifest.version}` : isDemo ? text.demonstration : text.schematic }}</span>
          <button v-if="isSupported" class="icon" type="button" :aria-label="isFullscreen ? text.exitFullscreen : text.fullscreen"
            :title="isFullscreen ? text.exitFullscreen : text.fullscreen" @click="toggle">
            <Minimize v-if="isFullscreen" :size="17" /><Maximize v-else :size="17" />
          </button>
        </div>
      </header>

      <div class="workspace">
        <aside class="rail" :aria-label="text.navigator">
          <p class="panel-kicker mono">01 / {{ text.navigator }}</p>
          <div class="rail-title">
            <h2>{{ isDemo ? text.demo : manifest ? text.floors : text.campusTree }}</h2>
            <span class="mono">{{ String(isDemo ? floor?.spaces.length ?? 0 : manifest ? manifest.floors.length : campus.named.length).padStart(2, '0') }}</span>
          </div>
          <template v-if="!isCampus">
            <button v-if="isDemo" type="button" class="tree-row demo-floor" :aria-pressed="!room" @click="reset">
              <Layers3 :size="16" /><span>{{ text.demoFloor }}</span>
            </button>
            <nav v-else-if="manifest" class="tree storeys" :aria-label="text.floors">
              <button v-if="manifest.exterior.length" type="button" class="tree-row" :aria-pressed="!storeys.length"
                :disabled="modelLoading" @click="changeFloor()"><Box :size="15" />{{ text.exteriorModel }}</button>
              <div v-for="item in manifest.floors" :key="item.id" class="storey">
                <button type="button" class="tree-row" :aria-pressed="floor?.id === item.id" :disabled="modelLoading"
                  :title="text.singleFloor" @click="changeFloor(item.id)">
                  <Layers3 :size="15" /><span>{{ item.name ?? item.id }}</span>
                </button>
                <input v-if="manifest.floors.length > 1" type="checkbox" :checked="storeys.includes(item.id)"
                  :aria-label="`${text.alsoShowFloor}: ${item.name ?? item.id}`"
                  :disabled="modelLoading || storeys.length === MAX_FLOORS && !storeys.includes(item.id) || storeys.length === 1 && storeys.includes(item.id)"
                  @click.prevent="changeFloor(item.id, true)" />
              </div>
            </nav>
            <label v-if="floor?.spaces.length" class="room-search"><Search :size="14" /><input v-model.trim="query" type="search"
              :placeholder="text.demoSearch" :aria-label="text.demoSearch" @keydown="searchRoom" /></label>
            <nav class="tree room-tree" :aria-label="text.roomCount">
              <button v-for="space in rooms" :key="space.id" class="tree-row branch" type="button"
                :aria-pressed="space.id === settings.selected" @click="select(space.id)">
                <span><small class="mono">{{ space.id }}</small>{{ roomName(space) }}</span><ArrowUpRight :size="13" />
              </button>
            </nav>
            <p v-if="floor && !rooms.length" class="empty-rooms" role="status">{{ floor.spaces.length ? text.noRooms : text.noRoomOutline }}</p>
            <div class="rail-note">
              <Layers3 :size="16" /><div v-if="isDemo"><strong>{{ text.demoLabel }}</strong><p>{{ text.demoTravel }}</p></div>
              <p v-else>{{ text.noConnections }}</p>
            </div>
          </template>
          <nav v-else class="tree" :aria-label="text.campusTree">
            <button type="button" class="tree-row root-row" :aria-pressed="!selected" @click="reset">
              <MapIcon :size="17" /><span>{{ text.brand }}</span><ChevronRight :size="13" />
            </button>
            <button v-for="building in campus.named" :key="building.id" class="tree-row branch" type="button"
              :aria-pressed="building.id === settings.selected" @click="select(building.id)">
              <Building2 :size="15" /><span>{{ buildingName(building) }}</span><ArrowUpRight :size="13" class="tree-arrow" />
            </button>
          </nav>
          <div v-if="isCampus && !availableVersions.length" class="rail-note">
            <Layers3 :size="16" /><div><strong>{{ text.pending }}</strong><p>{{ text.floorDirectory }} · {{ text.noReal }}</p></div>
          </div>
        </aside>

        <div class="viewer">
          <div class="stage">
            <canvas v-show="!showPlan" ref="surface" class="surface" :data-gpu-state="state" :data-mode="settings.mode"
              :aria-label="text.model" :aria-describedby="roaming ? 'kexing-hint' : undefined" tabindex="0"
              @pointerdown="down" @pointerup="up" @pointercancel="up" @pointermove="movePointer($event, 'move')"
              @wheel.prevent="surface && !pointerLocked && updatePointer($event, surface.getBoundingClientRect(), 'wheel')"
              @pointerleave="movePointer($event, 'leave')" @blur="keys.clear()"
            ></canvas>
            <KexingPlan v-if="showPlan" ref="plan" :campus="campus" :floor="floor" :selected="settings.selected" :night="settings.night"
              @select="pickFromPlan" />
            <img v-if="photo && !showPlan" class="photo-overlay" data-testid="kexing-photo-overlay" :src="photo.url" alt="" aria-hidden="true"
              :style="{ opacity: photo.opacity, transform: `translate(${photo.x}%, ${photo.y}%) scale(${photo.scale})` }" />
            <div v-if="isCampus && !showPlan && settings.mode === 'orbit' && !settings.autoOrbit" class="model-labels" aria-hidden="true">
              <span v-for="label in visibleLabels" :key="label.id" :style="{ left: `${label.x}%`, top: `${label.y}%` }"
                :class="{ active: label.id === settings.selected }">{{ label.name }}</span>
            </div>
            <div class="stage-head">
              <div class="view-id mono" :class="{ 'demo-id': isDemo }"><span></span> {{ isDemo ? 'DEMO / D00' : isImported && (!showPlan || canPlan) ? 'KX / MODEL' : showPlan ? 'KX / PLAN 01' : 'KX / SITE 01' }}</div>
              <nav class="view-toggle" :aria-label="text.view">
                <button type="button" :aria-pressed="showPlan" :disabled="!canPlan" :title="canPlan ? undefined : text.noMappedPlan" @click="setPlan(true)">{{ text.plan }}</button>
                <button type="button" :aria-pressed="!showPlan" :disabled="fallback" @click="setPlan(false)">{{ text.model }}</button>
              </nav>
            </div>
            <div v-if="modelLoading || !showPlan && state === 'starting'" class="stage-loading mono" role="status">{{ modelLoading ? text.modelLoad : text.initiating }}</div>
            <div v-if="fallback" class="fallback" role="status">
              <span :title="detail">{{ !canPlan ? text.missingPlan : text.fallback }}</span><button type="button" @click="start">{{ text.retry }}</button>
            </div>
            <div v-if="modelFailed" class="fallback model-error" role="status">{{ text.modelFailed }}</div>
            <div class="scene-nav">
              <div class="north mono" aria-hidden="true">
                <span>N</span><Compass :size="23" :style="{ rotate: showPlan ? '0deg' : `${-(status?.bearing ?? 0)}deg` }" />
              </div>
              <nav class="nav-stack" :aria-label="text.navigate">
                <button class="icon" type="button" :aria-label="text.zoomIn" :title="text.zoomIn" :disabled="roaming && settings.mode !== 'follow'" @click="zoom(.73)"><Plus :size="17" /></button>
                <button class="icon" type="button" :aria-label="text.zoomOut" :title="text.zoomOut" :disabled="roaming && settings.mode !== 'follow'" @click="zoom(1.37)"><Minus :size="17" /></button>
                <button class="icon" type="button" :aria-label="text.focus" :title="text.focus" :disabled="!settings.selected" @click="select(settings.selected)"><LocateFixed :size="17" /></button>
                <button class="icon" type="button" :aria-label="text.top" :title="text.top" :disabled="showPlan || state !== 'ready'" @click="orient('top')"><ArrowDownToLine :size="17" /></button>
                <button class="icon" type="button" :aria-label="text.horizontal" :title="text.horizontal" :disabled="showPlan || state !== 'ready'" @click="orient('horizontal')"><ArrowDownRight :size="17" /></button>
              </nav>
            </div>
            <div v-if="roaming && !showPlan" class="touch-pad">
              <button v-for="[code, label, icon] in directionItems" :key="code" class="icon" type="button"
                :aria-label="text[label]" @pointerdown.prevent="touchMove($event, code)"
                @pointerup="keys.delete(code)" @lostpointercapture="keys.delete(code)" @pointercancel="keys.delete(code)">
                <component :is="icon" :size="16" />
              </button>
              <template v-if="settings.mode === 'fly'">
                <button class="icon" type="button" :aria-label="text.up" @pointerdown.prevent="touchMove($event, 'KeyE')" @lostpointercapture="keys.delete('KeyE')"><ArrowUp :size="16" /></button>
                <button class="icon" type="button" :aria-label="text.down" @pointerdown.prevent="touchMove($event, 'KeyQ')" @lostpointercapture="keys.delete('KeyQ')"><ArrowDown :size="16" /></button>
              </template>
            </div>
            <div class="stage-footer mono">
              <span><span class="live-dot" :class="{ idle: state !== 'ready' || showPlan }"></span> {{ showPlan ? 'SVG / 2D' : text.renderer }}</span>
              <span v-if="state === 'ready' && !showPlan" data-testid="kexing-lod">
                {{ isImported ? `${evidenceText.chunks} ${settings.world.import?.chunks.length}` : `LOD ${status?.lod ?? 0}` }}
                <span v-if="fps">/ {{ fps }} FPS</span>
              </span>
            </div>
          </div>
          <div class="controls">
            <nav class="modes" :aria-label="text.tools">
              <button v-for="[mode, icon] in modeItems" :key="mode" type="button" :aria-pressed="settings.mode === mode"
                :disabled="showPlan || state !== 'ready' || isImported && mode !== 'orbit' && mode !== 'section'"
                @click="setMode(mode)"><component :is="icon" :size="16" />{{ text[mode] }}</button>
            </nav>
            <div class="actions">
              <button class="icon" type="button" :aria-pressed="settings.autoOrbit" :aria-label="text.around" :title="text.around"
                :disabled="showPlan || roaming || state !== 'ready'" @click="settings.autoOrbit = !settings.autoOrbit"><Orbit :size="17" /></button>
              <button v-if="isDemo" class="icon" type="button" :aria-pressed="isolate" :aria-label="text.expand" :title="text.expand"
                :disabled="showPlan || roaming || state !== 'ready'" @click="isolateFloor"><Layers3 :size="17" /></button>
              <button class="icon" type="button" :aria-label="settings.night ? text.day : text.night" :title="settings.night ? text.day : text.night" @click="settings.night = !settings.night">
                <Sun v-if="settings.night" :size="17" /><Moon v-else :size="17" />
              </button>
              <button class="icon" type="button" :aria-label="text.reset" :title="text.reset" @click="reset"><RotateCcw :size="17" /></button>
            </div>
          </div>
          <div v-if="settings.mode === 'section' && !showPlan" class="extra-controls">
            <label>{{ text.axes }} <select v-model="settings.axis"><option v-for="axis in axes" :key="axis" :value="axis">{{ axis.toUpperCase() }}</option></select></label>
            <label>{{ text.position }} <input v-model.number="settings.cut" type="range" min="0" max="1" step=".005" /></label>
            <label v-if="!isImported"><input v-model="settings.shell" type="checkbox" /> {{ text.shell }}</label>
            <template v-if="isDemo">
              <label><input v-model="settings.roof" type="checkbox" /> {{ text.roof }}</label>
              <label><input v-model="settings.structure" type="checkbox" /> {{ text.structure }}</label>
              <label><input v-model="settings.furniture" type="checkbox" /> {{ text.furniture }}</label>
            </template>
            <p v-else-if="isCampus">{{ text.sectionNote }}</p>
          </div>
          <div v-else-if="roaming && !showPlan" class="extra-controls">
            <label>{{ text.speed }} <input v-model.number="settings.speed" type="range" min=".5" max="2.5" step=".1" /> {{ settings.speed.toFixed(1) }}×</label>
            <output v-if="status" class="mono" data-testid="kexing-position">{{ status.position.map(value => value.toFixed(2)).join(' / ') }} m</output>
          </div>
          <div v-if="!showPlan" class="extra-controls" role="group" :aria-label="evidenceText.modelLayers">
            <template v-if="isImported">
              <label><input v-model="settings.sourceMaterials" type="checkbox" /> {{ evidenceText.sourceMaterials }}</label>
              <label v-if="parts.some(item => item.type.startsWith('IfcFurniture'))">
                <input v-model="settings.sourceFurniture" type="checkbox" /> {{ evidenceText.sourceFurniture }}
              </label>
              <span v-if="textures !== 'none'" role="status">{{ evidenceText.shades[textures] }}</span>
            </template>
            <label v-else-if="isDemo"><input v-model="settings.demoLighting" type="checkbox" /> {{ evidenceText.simulatedLighting }}</label>
            <label v-else><input v-model="settings.schematicFacade" type="checkbox" /> {{ evidenceText.simulatedFacade }}</label>
          </div>
          <p id="kexing-hint" class="viewer-hint">{{ hint }}</p>
        </div>

        <aside class="inspector" :aria-label="text.inspector">
          <p class="panel-kicker mono">02 / {{ text.inspector }}</p>
          <div class="object-heading"><span><Box :size="19" /></span><h2>{{ selectedName }}</h2></div>
          <dl class="records" v-if="!isCampus">
            <div v-for="[label, value] in roomFields" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
            <div><dt>{{ text.source }}</dt><dd>
              <a v-if="manifest?.source.url" :href="manifest.source.url" target="_blank" rel="noopener noreferrer">{{ manifest.source.name }}</a>
              <template v-else>{{ manifest?.source.name ?? text.demoSource }}</template>
            </dd></div>
            <div v-if="manifest"><dt>{{ text.version }}</dt><dd>{{ manifest.version }}</dd></div>
            <div v-if="manifest"><dt>{{ text.modelGrade }}</dt><dd>{{ manifest.accuracy }}</dd></div>
            <div><dt>{{ text.update }}</dt><dd class="mono">{{ snapshot }}</dd></div>
          </dl>
          <dl class="records" v-else-if="selected">
            <div v-for="[label, value] in buildingFields" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
          </dl>
          <dl class="records" v-else>
            <div><dt>{{ text.location }}</dt><dd>{{ text.address }}</dd></div>
            <div><dt>{{ text.operatorTotal }}</dt><dd class="mono">14</dd></div>
            <div><dt>{{ text.mappedCount }}</dt><dd class="mono">{{ campus.named.length }}</dd></div>
            <div><dt>{{ text.update }}</dt><dd class="mono">{{ snapshot }}</dd></div>
          </dl>
          <p class="truth-note">{{ isDemo ? text.demoNote : isImported ? text.noConnections : selected ? availableVersions.length ? text.noFacade : text.noInterior : text.coverage }}</p>
          <div v-if="availableVersions.length" class="demo-actions versions">
            <strong>{{ text.versions }}</strong>
            <button v-for="reference in availableVersions" :key="reference.version" type="button" :disabled="modelLoading" @click="openModel(reference)">
              <Box :size="14" />{{ reference.version }}
            </button>
          </div>
          <div v-if="isDemo" class="demo-actions">
            <button type="button" :disabled="showPlan || state !== 'ready'" @click="enterDemo(false)"><Footprints :size="15" />{{ text.enterDemo }}</button>
            <button v-if="room?.entry" type="button" :disabled="showPlan || state !== 'ready'" @click="enterDemo(true)"><LocateFixed :size="15" />{{ text.enter }}</button>
          </div>
          <details v-else-if="isImported && parts.length" class="sources part-list">
            <summary>{{ text.parts }} · {{ parts.length }}</summary>
            <label class="room-search"><Search :size="14" /><input v-model.trim="componentQuery" type="search"
              :placeholder="text.componentFilter" :aria-label="text.componentFilter" /></label>
            <div v-for="item in filteredParts" :key="item.id" class="part-row">
              <label :title="item.id">
                <input type="checkbox" :checked="!settings.hiddenParts.has(item.id)" @change="togglePart(item.id)" />
                <span>{{ item.type }}<small class="mono">{{ item.id }}</small></span>
              </label>
              <button type="button" :aria-pressed="settings.selected === item.id" :aria-label="`${evidenceText.inspect}: ${item.id}`"
                @click="select(item.id)"><Crosshair :size="15" /></button>
            </div>
            <p class="materials-note">{{ evidenceText.materialsNote }}</p>
          </details>
          <details v-else-if="isCampus" class="sources">
            <summary>{{ text.source }}</summary>
            <div class="sources-inner">
              <a :href="`https://www.openstreetmap.org/${selected?.id ?? campus.boundary.id}`" target="_blank" rel="noopener noreferrer">
                {{ selected ? text.mappedSource : text.boundarySource }} <ArrowUpRight :size="13" />
              </a>
              <a :href="CAMPUS_SOURCE" target="_blank" rel="noopener noreferrer">{{ text.official }} <ArrowUpRight :size="13" /></a>
              <a :href="GOVERNMENT_SOURCE" target="_blank" rel="noopener noreferrer">{{ text.government }} <ArrowUpRight :size="13" /></a>
              <p>{{ text.boundaryNote }}</p>
              <p>{{ text.noFacade }}</p>
              <p>{{ text.gradeA }}</p>
              <p>{{ text.gradeB }}</p>
              <p>{{ text.gradeC }}</p>
              <p>{{ text.gradeD }}</p>
            </div>
          </details>
        </aside>
      </div>

      <footer class="workbench-foot mono">
        <span><i></i> {{ isDemo ? text.demonstration : text.scale }}</span>
        <span>{{ text.update }} / {{ snapshot }}</span>
        <a v-if="isCampus || isImported" :href="OSM_COPYRIGHT" target="_blank" rel="noopener noreferrer">{{ text.attribution }} <ArrowUpRight :size="13" /></a>
        <span v-else>{{ text.demoSource }}</span>
      </footer>
    </div>
    <KexingEvidence :model="manifest" :scope="room?.id ?? part?.id ?? floor?.id" :selection="selectedName"
      :demo="isDemo" :snapshot="snapshot" :photo-compared="photoCompared" />
    <KexingComparison :target="photoTarget" :viewer="status" :can-overlay="state === 'ready' && !showPlan && !roaming"
      @overlay="photo = $event" @compared="photoCompared = $event" />
  </section>
</template>

<style scoped>
.studio {
  --kx-bg: #111917;
  --kx-panel: #151f1c;
  --kx-line: #34443b;
  --kx-text: #f0f2e5;
  --kx-muted: #a6b5a7;
  --kx-accent: #d3e699;
  --kx-warn: #f0c88f;
  min-height: calc(100svh - var(--header-size));
  padding: 22px clamp(14px, 3.2vw, 51px) 34px;
  color: var(--kx-text);
  background: radial-gradient(ellipse at 84% 0%, #303d2a, transparent 55%), linear-gradient(160deg, #172320, var(--kx-bg) 64%);
}
.studio:fullscreen { overflow: auto; }
.masthead, .workbench { max-width: 1680px; margin-inline: auto; }
.masthead { display: flex; justify-content: space-between; gap: 22px; align-items: flex-end; margin-bottom: 22px; }
.back { display: inline-flex; gap: 8px; align-items: center; margin-bottom: 18px; color: var(--kx-muted); font-size: .68rem; }
.back:hover { color: var(--kx-accent); }
.kicker { display: flex; gap: 10px; align-items: center; color: var(--kx-accent); font-size: .67rem; letter-spacing: .16em; }
.kicker span { width: 20px; height: 1px; background: currentColor; }
.masthead h1 { margin-block: 4px 2px; font-size: clamp(2.1rem, 4.4vw, 4.75rem); line-height: 1.02; letter-spacing: -.074em; }
.masthead h1 span { color: var(--kx-accent); }
.subtitle { color: var(--kx-muted); font-size: clamp(.84rem, 1.25vw, 1.06rem); }
.datum { display: grid; gap: 5px; padding: 4px 0 2px 15px; border-inline-start: 1px solid var(--kx-line); color: var(--kx-muted); font-size: .68rem; }
.datum span { display: flex; gap: 7px; align-items: center; letter-spacing: .08em; }
.datum strong { color: var(--kx-accent); font-weight: 500; white-space: nowrap; }
.workbench { border: 1px solid var(--kx-line); border-radius: 12px; overflow: hidden; background: var(--kx-bg); box-shadow: 0 20px 60px #0509056e; }
.toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 54px; padding: 7px 12px; border-bottom: 1px solid var(--kx-line); background: #1c2721; }
.breadcrumb, .toolbar-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: .82rem; }
.breadcrumb { color: var(--kx-muted); }
.breadcrumb strong { color: var(--kx-text); }
.site-icon { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid #52664a; border-radius: 7px; color: var(--kx-accent); background: #2b3929; }
.badge { border: 1px solid; padding: 3px 7px; border-radius: 3px; font-size: .68rem; }
.map-badge { color: var(--kx-accent); border-color: #536446; background: #2b3828; }
.grade-badge { color: var(--kx-warn); border-color: #5e5540; background: #322d23; }
.dataset-tabs { display: flex; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid var(--kx-line); border-radius: 6px; }
.dataset-tabs button, .demo-actions button { display: flex; align-items: center; gap: 6px; padding: 5px 7px; color: var(--kx-muted); border: 1px solid transparent; border-radius: 4px; background: none; font-size: .73rem; }
.dataset-tabs button[aria-pressed='true'], .dataset-tabs button:not(:disabled):hover, .demo-actions button:not(:disabled):hover { color: var(--kx-accent); background: #354435; border-color: #50674a; }
.workspace { display: grid; grid-template-columns: minmax(170px, 218px) minmax(0, 1fr) minmax(204px, 266px); grid-template-areas: 'rail viewer info'; }
.rail, .inspector { padding: 16px; min-width: 0; background: linear-gradient(158deg, #1b2620, var(--kx-panel) 72%); }
.rail { grid-area: rail; border-inline-end: 1px solid var(--kx-line); }
.inspector { grid-area: info; border-inline-start: 1px solid var(--kx-line); }
.panel-kicker { margin-bottom: 8px; color: var(--kx-accent); font-size: .64rem; letter-spacing: .11em; text-transform: uppercase; }
.rail-title { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-bottom: 14px; }
.rail-title h2, .object-heading h2 { font-size: 1.15rem; letter-spacing: -.035em; }
.rail-title > span { padding: 2px 4px; color: var(--kx-muted); font-size: .68rem; }
.tree { display: grid; gap: 3px; }
.tree-row { display: flex; gap: 8px; align-items: center; min-width: 0; min-height: 37px; padding: 6px 8px; text-align: start; color: var(--kx-muted); border: 1px solid transparent; border-radius: 6px; background: none; font-size: .8rem; }
.tree-row svg { flex: none; }
.tree-row > span { flex: 1; }
.tree-row:where(:hover, [aria-pressed='true']) { color: var(--kx-accent); border-color: #51614c; background: #334331; }
.root-row { font-weight: 650; }
.branch { margin-inline-start: 12px; border-inline-start-color: #3a4b40; }
.tree-arrow { opacity: .6; }
.demo-floor { width: 100%; }
.storey { display: flex; align-items: center; gap: 4px; }
.storey .tree-row { flex: 1; overflow-wrap: anywhere; }
.storey input, .part-row input { accent-color: var(--kx-accent); }
.room-search { display: flex; align-items: center; gap: 6px; margin-block: 8px; padding-inline: 6px; color: var(--kx-muted); border: 1px solid var(--kx-line); border-radius: 5px; background: var(--kx-bg); }
.room-search:focus-within { border-color: var(--kx-accent); }
.room-search input { width: 100%; min-width: 0; padding: 6px 0; color: var(--kx-text); border: 0; outline: none; background: transparent; font-size: .71rem; }
.room-search svg { flex: none; }
.room-tree .branch { margin-inline-start: 0; }
.room-tree small { display: block; color: var(--kx-accent); font-size: .63rem; }
.empty-rooms { color: var(--kx-muted); font-size: .74rem; }
.rail-note { display: flex; gap: 8px; margin-top: 18px; padding: 12px 8px; border-top: 1px solid var(--kx-line); color: var(--kx-muted); font-size: .71rem; }
.rail-note svg { flex: none; color: var(--kx-warn); }
.rail-note strong { font-size: .75rem; color: var(--kx-warn); }
.rail-note p { margin-top: 4px; }
.viewer { grid-area: viewer; min-width: 0; }
.stage { position: relative; height: clamp(400px, 56svh, 730px); overflow: hidden; isolation: isolate; background: #1c2a23; }
.photo-overlay { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.surface { width: 100%; height: 100%; cursor: grab; touch-action: none; }
.surface:active { cursor: grabbing; }
.surface:focus-visible { outline-offset: -3px; }
.surface:is([data-mode='walk'], [data-mode='fly']) { cursor: crosshair; }
.model-labels { position: absolute; inset: 0; pointer-events: none; }
.model-labels span { position: absolute; transform: translate(-50%, -100%); padding: 1px 4px; border-bottom: 1px solid #adc595; border-radius: 3px 3px 0 0; color: #edf4d3; background: #1d2f25db; font-size: .65rem; white-space: nowrap; }
.model-labels span.active { color: #162718; background: var(--kx-accent); }
.stage-head, .stage-footer { position: absolute; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; inset-inline: 12px; pointer-events: none; }
.stage-head { inset-block-start: 12px; }
.stage-footer { inset-block-end: 10px; color: #d5e2d3; font-size: .66rem; }
.stage-footer > span, .view-id { padding: 5px 7px; border: 1px solid #70877768; border-radius: 4px; background: #17241ee8; }
.view-id { display: inline-flex; gap: 7px; align-items: center; color: var(--kx-accent); font-size: .64rem; letter-spacing: .1em; }
.view-id > span:first-child, .live-dot, .workbench-foot i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--kx-accent); }
.live-dot { margin-inline-end: 4px; box-shadow: 0 0 8px #d3e6998c; }
.live-dot.idle { background: var(--kx-muted); box-shadow: none; }
.demo-id { color: var(--kx-warn); }
.demo-id > span:first-child { background: var(--kx-warn); }
.view-toggle, .nav-stack { display: flex; border: 1px solid #657c69; border-radius: 6px; background: #19281fee; pointer-events: auto; }
.view-toggle button { border: 0; padding: 6px 8px; color: var(--kx-muted); background: none; font-size: .77rem; }
.view-toggle button[aria-pressed='true'] { color: #192519; background: var(--kx-accent); }
.view-toggle button:disabled { opacity: .65; }
.scene-nav { position: absolute; display: grid; gap: 12px; inset: auto 12px 47px auto; }
.north { display: grid; justify-items: center; gap: 1px; padding: 4px; color: var(--kx-accent); text-shadow: 0 1px 2px black; font-size: .67rem; }
.nav-stack { display: grid; padding: 2px; }
.icon { display: inline-grid; place-items: center; flex: none; width: 33px; height: 33px; padding: 0; color: var(--kx-muted); border: 1px solid transparent; border-radius: 5px; background: transparent; }
.icon:not(:disabled):hover, .icon[aria-pressed='true'] { color: var(--kx-accent); border-color: #536647; background: #344633; }
.icon:disabled { opacity: .44; }
.stage-loading { position: absolute; inset: 44% 12% auto; padding: 12px; text-align: center; color: var(--kx-accent); font-size: .8rem; }
.fallback { position: absolute; inset: 54px 12px auto; display: flex; justify-content: space-between; gap: 5px; padding: 5px 8px; font-size: .73rem; color: var(--kx-warn); border: 1px solid #7c6348; border-radius: 6px; background: #2c281e; }
.fallback button { padding: 0 3px; color: var(--kx-text); border: 0; background: none; text-decoration: underline; }
.model-error { inset-block-start: 96px; }
.controls { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--kx-line); background: #1e2923; }
.modes, .actions { display: flex; flex-wrap: wrap; gap: 2px; }
.modes button { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 5px 7px; color: var(--kx-muted); border: 1px solid transparent; border-radius: 5px; background: none; font-size: .75rem; }
.modes button:not(:disabled):hover, .modes button[aria-pressed='true'] { color: var(--kx-accent); border-color: #556647; background: #354534; }
.modes button:disabled { opacity: .52; }
.extra-controls { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; padding: 7px 10px; border-top: 1px solid var(--kx-line); font-size: .76rem; }
.extra-controls label { display: flex; gap: 5px; align-items: center; }
.extra-controls select { color: var(--kx-text); border: 1px solid var(--kx-line); background: var(--kx-panel); }
.extra-controls input { max-width: 105px; accent-color: var(--kx-accent); }
.extra-controls p { color: var(--kx-warn); }
.viewer-hint { padding: 8px 12px; color: var(--kx-muted); border-top: 1px solid var(--kx-line); font-size: .72rem; }
.touch-pad { display: none; position: absolute; inset: auto auto 44px 12px; gap: 4px; }
.touch-pad button { border-color: #687e69; background: #1b2c22ef; touch-action: none; }
.object-heading { display: flex; gap: 8px; align-items: center; }
.object-heading > span { display: inline-grid; place-items: center; flex: none; width: 31px; aspect-ratio: 1; border: 1px solid #586a4d; border-radius: 6px; color: var(--kx-accent); background: #2c3b2b; }
.records { margin-block: 12px; }
.records > div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .94fr); gap: 7px; padding-block: 7px; border-bottom: 1px solid var(--kx-line); font-size: .72rem; }
.records dt { color: var(--kx-muted); }
.records dd { margin: 0; text-align: end; overflow-wrap: anywhere; }
.truth-note { padding: 9px; border-inline-start: 2px solid #a9814d; background: #302a20; color: #ebc997; font-size: .72rem; }
.demo-actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
.demo-actions button { color: var(--kx-accent); border-color: #496247; background: #26372a; }
.demo-actions button:disabled { opacity: .55; }
.versions strong { flex-basis: 100%; color: var(--kx-muted); font-size: .75rem; }
.part-list { max-height: 280px; overflow-y: auto; }
.part-row { display: flex; justify-content: space-between; align-items: start; gap: 3px; padding-block: 3px; border-bottom: 1px solid var(--kx-line); }
.part-row label { display: flex; align-items: start; gap: 5px; }
.part-row button { color: var(--kx-accent); padding: 4px; }
.part-row small { display: block; color: var(--kx-muted); font-size: .62rem; overflow-wrap: anywhere; }
.materials-note { margin-top: 7px; color: var(--kx-muted); }
.sources { margin-top: 13px; font-size: .73rem; }
.sources summary { color: var(--kx-text); cursor: pointer; }
.sources-inner { display: grid; gap: 5px; margin-top: 7px; color: var(--kx-muted); }
.sources a, .workbench-foot a { display: inline-flex; align-items: center; gap: 4px; width: fit-content; color: var(--kx-accent); }
.sources a:hover, .workbench-foot a:hover { text-decoration: underline; }
.workbench-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 7px 10px; padding: 8px 12px; color: var(--kx-muted); border-top: 1px solid var(--kx-line); font-size: .66rem; }
.workbench-foot i { margin-inline-end: 4px; }

@media (max-width: 1050px) {
  .workspace { grid-template-columns: minmax(160px, 1fr) minmax(0, 3fr); grid-template-areas: 'rail viewer' 'info info'; }
  .inspector { border-inline-start: 0; border-top: 1px solid var(--kx-line); }
}
@media (max-width: 670px) {
  .studio { padding-top: 16px; }
  .masthead { margin-bottom: 15px; }
  .datum { display: none; }
  .toolbar { flex-wrap: wrap; }
  .workspace { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'viewer' 'rail' 'info'; }
  .rail { border-inline-end: 0; border-top: 1px solid var(--kx-line); }
  .stage { height: clamp(340px, 54svh, 560px); }
  .tree { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .root-row { grid-column: 1 / -1; }
  .branch { margin-inline-start: 4px; }
  .modes button { gap: 4px; padding-inline: 4px; }
}
@media (pointer: coarse) { .touch-pad { display: flex; flex-wrap: wrap; max-width: 60%; } }
</style>
