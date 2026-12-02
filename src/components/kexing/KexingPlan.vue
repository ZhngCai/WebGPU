<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { copy } from '../../experiments/kexing/copy'
import { boundsOf, centerOf } from '../../experiments/kexing/data'
import type { Bounds, Building, Campus, Point } from '../../experiments/kexing/data'
import { wallPoint } from '../../experiments/kexing/plan'
import type { FloorPlan, Wall } from '../../experiments/kexing/plan'

const props = defineProps<{ campus: Campus; floor?: FloorPlan; selected: string; night: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()
const { locale } = useI18n()
const text = computed(() => locale.value === 'zh' ? copy.zh : copy.en)
const svg = useTemplateRef<SVGSVGElement>('drawing')
const extent = computed(() => {
  const bounds = props.floor?.bounds
  if (!bounds) return props.campus.bounds
  const [x1, z1, x2, z2] = bounds
  const pad = Math.max(x2 - x1, z2 - z1) * .12
  return [x1 - pad, z1 - pad, x2 + pad, z2 + pad] as const
})
const view = shallowRef(extent.value)
const gridStep = computed(() => props.floor ? 1 : 20)
const pointers = new Map<number, Point>()
let moved = false

const viewBox = computed(() => {
  const [x, z, right, bottom] = view.value
  return [x, z, right - x, bottom - z].join(' ')
})

function label(building: Building) {
  return (locale.value === 'en' && building.nameEn) || building.name || building.id
}

const points = (ring: readonly Point[]) => ring.map(point => point.join(',')).join(' ')

function reset() {
  view.value = extent.value
}

function focus(bounds: Bounds) {
  const [minX, minZ, maxX, maxZ] = bounds
  const pad = Math.max(props.floor ? .75 : 3, (maxX - minX) * .45, (maxZ - minZ) * .45)
  view.value = [minX - pad, minZ - pad, maxX + pad, maxZ + pad]
}

function zoom(factor: number, anchor = centerOf(view.value)) {
  const [minX, minZ, maxX, maxZ] = view.value
  const fullWidth = extent.value[2] - extent.value[0]
  const width = maxX - minX
  const scale = Math.min(fullWidth * 1.7, Math.max(fullWidth * .035, width * factor)) / width
  view.value = [
    anchor[0] + (minX - anchor[0]) * scale, anchor[1] + (minZ - anchor[1]) * scale,
    anchor[0] + (maxX - anchor[0]) * scale, anchor[1] + (maxZ - anchor[1]) * scale,
  ]
}

function worldPoint(x: number, y: number) {
  const matrix = svg.value?.getScreenCTM()
  if (!matrix) return centerOf(view.value)
  const point = new DOMPoint(x, y).matrixTransform(matrix.inverse())
  return [point.x, point.y] as const
}

function down(event: PointerEvent) {
  if (event.button !== 0) return
  if (pointers.size === 0) moved = false
  pointers.set(event.pointerId, [event.clientX, event.clientY])
}

function move(event: PointerEvent) {
  const previous = pointers.get(event.pointerId)
  if (!previous || !svg.value) return
  const { clientX, clientY, pointerId } = event
  if (!moved && pointers.size === 1 && Math.hypot(clientX - previous[0], clientY - previous[1]) < 4) return
  moved = true
  if (!svg.value.hasPointerCapture(pointerId)) svg.value.setPointerCapture(pointerId)
  if (pointers.size > 1) {
    const other = [...pointers.entries()].find(([id]) => id !== pointerId)?.[1]
    if (other) {
      const distance = Math.hypot(clientX - other[0], clientY - other[1])
      if (distance > 5) zoom(Math.hypot(previous[0] - other[0], previous[1] - other[1]) / distance,
        worldPoint((clientX + other[0]) / 2, (clientY + other[1]) / 2))
    }
  } else {
    const [x, z] = worldPoint(clientX, clientY)
    const [oldX, oldZ] = worldPoint(...previous)
    const [minX, minZ, maxX, maxZ] = view.value
    view.value = [minX + oldX - x, minZ + oldZ - z, maxX + oldX - x, maxZ + oldZ - z]
  }
  pointers.set(pointerId, [clientX, clientY])
}

function choose(id: string, event: MouseEvent) {
  if (!moved || event.detail === 0) emit('select', id)
}

function wallLines(wall: Wall) {
  const pairs: { from: number; to: number; type: string }[] = []
  let start = wall.from
  for (const opening of wall.openings ?? []) {
    if (opening.from > start) pairs.push({ from: start, to: opening.from, type: 'wall' })
    pairs.push(opening)
    start = opening.to
  }
  if (start < wall.to) pairs.push({ from: start, to: wall.to, type: 'wall' })
  return pairs
}

watch(extent, reset)
defineExpose({ zoom, focus, reset })
</script>

<template>
  <svg
    ref="drawing" class="plan" :class="{ night }" :viewBox="viewBox" role="group" :aria-label="text.plan" data-testid="kexing-plan"
    @pointerdown="down" @pointermove="move" @pointerup="pointers.delete($event.pointerId)"
    @pointercancel="pointers.delete($event.pointerId)" @pointerleave="!svg?.hasPointerCapture($event.pointerId) && pointers.delete($event.pointerId)"
    @wheel.prevent="zoom(Math.exp(Math.sign($event.deltaY) * Math.min(Math.abs($event.deltaY), 120) * .003), worldPoint($event.clientX, $event.clientY))"
  >
    <defs>
      <pattern id="kexing-plan-grid" :width="gridStep" :height="gridStep" patternUnits="userSpaceOnUse">
        <path :d="`M ${gridStep} 0 H 0 V ${gridStep}`" fill="none" stroke="currentColor" :stroke-width="gridStep * .012" />
      </pattern>
    </defs>
    <rect :x="view[0]" :y="view[1]" :width="view[2] - view[0]" :height="view[3] - view[1]" fill="url(#kexing-plan-grid)" />
    <template v-if="floor">
      <g v-for="space in floor.spaces" :key="space.id">
        <polygon
          :points="points(space.boundary)" class="shape room" :class="{ selected: space.id === selected }" role="button" tabindex="0"
          :aria-label="`${space.id} ${space.name ?? (space.type ? text.room[space.type] : '')}`" :aria-pressed="space.id === selected"
          @click="choose(space.id, $event)" @keydown.enter.prevent="emit('select', space.id)" @keydown.space.prevent="emit('select', space.id)"
        />
        <text :x="centerOf(boundsOf(space.boundary))[0]" :y="centerOf(boundsOf(space.boundary))[1]" class="map-text room-label">{{ space.id }}</text>
      </g>
      <g v-for="wall in floor.walls" :key="wall.id" class="floor-wall">
        <polyline v-for="line in wallLines(wall)" :key="line.from" :points="points([wallPoint(wall, line.from), wallPoint(wall, line.to)])"
          :class="`line-${line.type}`" :stroke-width="wall.thickness" />
      </g>
      <polygon v-for="feature in floor.features" :key="feature.id" :points="points(feature.boundary)"
        :class="`plan-${feature.type}`" class="plan-feature" />
    </template>
    <template v-else>
      <polygon :points="points(campus.boundary.points)" class="boundary" />
      <template v-for="feature in campus.ground" :key="feature.kind === 'road' ? `${feature.id}/${feature.segment}` : feature.id">
        <polyline v-if="feature.kind === 'road'" :points="points(feature.points)" class="road" :stroke-width="feature.width" />
        <polygon v-else :points="points(feature.points)" :class="feature.kind" />
      </template>
      <g v-for="building in campus.buildings" :key="building.id">
        <polygon
          :points="points(building.points)" class="shape" :class="{ named: building.campus, selected: building.id === selected }"
          role="button" :tabindex="building.campus ? 0 : -1" :aria-label="label(building)" :aria-pressed="building.id === selected"
          @click="choose(building.id, $event)" @keydown.enter.prevent="emit('select', building.id)" @keydown.space.prevent="emit('select', building.id)"
        />
        <text v-if="building.campus" :x="centerOf(building.bounds)[0]" :y="centerOf(building.bounds)[1]" class="map-text">{{ label(building) }}</text>
      </g>
    </template>
  </svg>
</template>

<style scoped>
.plan { display: block; width: 100%; height: 100%; background: #1c2924; color: #638071; touch-action: none; cursor: grab; user-select: none; }
.plan.night { background: #121e29; color: #3e6173; }
.plan:active { cursor: grabbing; }
.boundary { fill: #c8dd9610; stroke: #b0c580; stroke-width: 1; stroke-dasharray: 4 3; }
.road { fill: none; stroke: #53615a; stroke-linecap: round; }
.green { fill: #365f46; }
.water { fill: #439095; }
.parking { fill: #647268; }
.shape { fill: #3c5048; stroke: #8a9c86; stroke-width: 1; vector-effect: non-scaling-stroke; cursor: pointer; }
.shape.named { fill: #637b55; stroke: #adbd91; }
.shape:is(:focus-visible, :hover, .selected) { fill: #9fae68; stroke: #f0f9d2; stroke-width: 2; outline: none; }
.map-text { font: 600 7px var(--mono); fill: #edf5d3; paint-order: stroke; stroke: #203127; stroke-width: 1.9; text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
.room { fill: #526150; stroke: #738c71; }
.room-label { font-size: .48px; stroke-width: .10; }
.floor-wall { fill: none; pointer-events: none; }
.line-wall { stroke: #b7c8ad; }
.line-door { stroke: #ddc592; stroke-dasharray: .14 .12; opacity: .8; }
.line-window { stroke: #78bdca; }
.plan-feature { fill: #9eac96; opacity: .85; pointer-events: none; }
.plan-door { fill: #d4ae70; }
.plan-window { fill: #78bdca; }
.plan-stair, .plan-lift { fill: #9d916d; }
</style>
