<script setup lang="ts">
import {
  Box, Building2, ChevronDown, ExternalLink, Layers3, Loader2, LocateFixed, Map as MapIcon,
  MapPin, Maximize, Minimize, Moon, Pause, Play, RotateCcw, Route, Search, Sun, TriangleAlert, X,
} from '@lucide/vue'
import { onClickOutside, onKeyStroke, useFullscreen } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'
import GpuNotice from '../components/GpuNotice.vue'
import { useGpuScene } from '../composables/useGpuScene'
import { loadAdmin, loadManifest, loadSearchIndex } from '../experiments/shenzhen/data'
import { searchEntries } from '../experiments/shenzhen/search'
import { createShenzhenScene } from '../experiments/shenzhen/scene'
import type { ExperimentEntry } from '../experiments/catalog'
import {
  CATEGORY_BIT, POI_CATEGORIES, POI_CATEGORY_LABELS, POI_CATEGORY_MASK,
} from '../experiments/shenzhen/types'
import type {
  AdminData, Manifest, MapLabel, SceneStatus, SearchEntry, Selection, ShenzhenApi, ShenzhenSettings,
} from '../experiments/shenzhen/types'

const props = defineProps<{ entry: ExperimentEntry }>()
const router = useRouter()
const { locale } = useI18n()
const stage = useTemplateRef<HTMLElement>('stage')
const surface = useTemplateRef<HTMLCanvasElement>('surface')
const searchBox = useTemplateRef<HTMLElement>('searchBox')
const searchInput = useTemplateRef<HTMLInputElement>('searchInput')
const settings = reactive<ShenzhenSettings>({
  mode3d: 1, night: 0, districts: 1, streets: 1, roads: 1, buildings: 1, pois: 1,
  water: 1, green: 1, terrain: 1, labels: 1, heat: 0, poiMask: POI_CATEGORY_MASK & ~CATEGORY_BIT.public,
})
const paused = shallowRef(false)
const labels = shallowRef<MapLabel[]>([])
const selection = shallowRef<Selection | null>(null)
const api = shallowRef<ShenzhenApi>()
const manifest = shallowRef<Manifest>()
const admin = shallowRef<AdminData>()
const dataError = shallowRef('')
const mobilePanel = shallowRef<'layers' | 'info' | null>(null)
const immersive = shallowRef(false)
const status = shallowRef<SceneStatus>({
  level: 'City', lod: 0, zoom: 11, buildings: 0, pois: 0, loadedTiles: 0, totalTiles: 0,
  loading: true, mode: '3D', detailAvailable: false,
})
const query = shallowRef('')
const searchOpen = shallowRef(false)
const searchLoading = shallowRef(false)
const searchError = shallowRef('')
const results = shallowRef<SearchEntry[]>([])
const activeResult = shallowRef(0)
const index = shallowRef<SearchEntry[]>()
const press = { x: 0, y: 0 }
const touchPoints = new Map<number, { x: number; y: number }>()
let pinchDistance = 0
const { isFullscreen, isSupported, enter, exit } = useFullscreen(stage, { autoExit: true })
const dataController = new AbortController()
let searchController: AbortController | undefined
let searchTimer = 0

const layerToggles: { key: keyof ShenzhenSettings; i18n: string; note?: string }[] = [
  { key: 'districts', i18n: 'districtBoundaries' },
  { key: 'streets', i18n: 'streetBoundaries', note: 'streetNote' },
  { key: 'roads', i18n: 'roads' },
  { key: 'buildings', i18n: 'buildings' },
  { key: 'pois', i18n: 'pois' },
  { key: 'water', i18n: 'water' },
  { key: 'green', i18n: 'green' },
  { key: 'terrain', i18n: 'terrain' },
  { key: 'labels', i18n: 'labels' },
  { key: 'heat', i18n: 'heat', note: 'heatNote' },
]
const categories = POI_CATEGORIES.map((category, bit) => ({ category, bit: 1 << bit, label: POI_CATEGORY_LABELS[category] }))

const { state, detail, fps, metrics, start, invalidate, updatePointer } = useGpuScene(
  surface,
  gpu => createShenzhenScene(gpu, settings, {
    onLabels: next => { labels.value = next },
    onSelect: next => { selection.value = next; if (next && window.innerWidth <= 1050) mobilePanel.value = 'info' },
    onStatus: next => { status.value = next },
    onApi: next => { api.value = next },
  }),
  { paused, telemetry: true },
)

watch(settings, () => invalidate(), { deep: true })
watch(query, value => {
  searchOpen.value = true
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    if (!index.value) {
      results.value = []
      return
    }
    results.value = searchEntries(index.value, value)
    activeResult.value = 0
  }, 120)
})
onClickOutside(searchBox, () => { searchOpen.value = false })
onKeyStroke('Escape', event => {
  if (event.defaultPrevented || event.repeat) return
  if (isFullscreen.value) void exit()
  else if (immersive.value) immersive.value = false
  else if (searchOpen.value) searchOpen.value = false
  else void router.push({ name: 'experiments' })
})
onKeyStroke('/', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
  event.preventDefault()
  searchInput.value?.focus()
})

const activeDistrict = computed(() => selection.value?.kind === 'district' ? selection.value.title : '')
const zhFieldLabels: Record<string, string> = {
  'Administrative code': '行政区划代码', 'Area (OSM/DataV polygon)': '面积（OSM/DataV 多边形）',
  'Mapped buildings': '已测绘建筑', 'Named POIs': '有名称 POI', 'Named road segments': '有名称道路段',
  'Centre (WGS84)': '中心点（WGS84）', District: '行政区', 'Coordinates (WGS84)': '坐标（WGS84）',
  Phone: '电话', 'Opening hours': '营业时间', 'Street address': '街道地址', 'Road class': '道路等级',
  'Length of mapped segment': '已映射路段长度', 'Rendered height': '渲染高度', 'Minimum height': '最小高度',
  'Footprint area': '建筑基底面积', 'Height source': '高度来源', 'Material source': '材质来源',
  'Building name': '建筑名称', Tile: '瓦片', Type: '类型', 'Place class': '地点类别', Rank: '等级',
}
const zhValues: Record<string, string> = {
  'Not provided by the vector-tile source': '矢量瓦片来源未提供',
  'Not present in the vector-tile building schema': '矢量瓦片建筑 schema 未提供',
  'Not inside a bundled district polygon': '不在内置行政区多边形内',
}
const zhKinds: Record<string, string> = { district: '行政区', building: '建筑', road: '道路', poi: 'POI', place: '地点', zone: '功能区' }
const fieldLabel = (label: string) => locale.value === 'zh' ? (zhFieldLabels[label] ?? label) : label
const fieldValue = (value: string) => locale.value === 'zh' ? (zhValues[value] ?? value) : value
const selectionTitle = computed(() => {
  if (!selection.value) return ''
  if (locale.value !== 'zh') return selection.value.title
  if (selection.value.kind === 'building') return 'OSM 建筑轮廓'
  if (selection.value.kind === 'road' && selection.value.title === 'Unnamed OSM road') return '未命名 OSM 道路'
  return selection.value.title
})
const formattedDate = computed(() => manifest.value ? new Date(manifest.value.generated).toLocaleDateString('en-CA') : '—')
const runtime = computed(() => {
  const seconds = Math.floor(metrics.value?.time ?? 0)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
})
const resolution = computed(() => metrics.value ? `${metrics.value.width} × ${metrics.value.height}` : '—')
const coverage = computed(() => manifest.value ? Object.entries(manifest.value.coverage) : [])

onMounted(async () => {
  try {
    const [nextManifest, nextAdmin] = await Promise.all([loadManifest(dataController.signal), loadAdmin(dataController.signal)])
    manifest.value = nextManifest
    admin.value = nextAdmin
  } catch (error) {
    if (!dataController.signal.aborted) dataError.value = error instanceof Error ? error.message : String(error)
  }
})
onBeforeUnmount(() => {
  dataController.abort()
  searchController?.abort()
  window.clearTimeout(searchTimer)
})

async function ensureIndex() {
  if (index.value || searchLoading.value) return
  searchLoading.value = true
  searchError.value = ''
  searchController = new AbortController()
  try {
    const data = await loadSearchIndex(searchController.signal)
    index.value = data.entries
    results.value = query.value ? searchEntries(index.value, query.value) : []
  } catch (error) {
    if (!searchController.signal.aborted) searchError.value = error instanceof Error ? error.message : String(error)
  } finally {
    searchLoading.value = false
  }
}

function openSearch() {
  searchOpen.value = true
  void ensureIndex()
}

function chooseResult(entry: SearchEntry) {
  searchOpen.value = false
  query.value = entry.name
  api.value?.focus(entry)
  invalidate()
}

function onSearchKey(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeResult.value = Math.min(results.value.length - 1, activeResult.value + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeResult.value = Math.max(0, activeResult.value - 1)
  } else if (event.key === 'Enter' && results.value[activeResult.value]) {
    event.preventDefault()
    chooseResult(results.value[activeResult.value])
  }
}

function setMode(mode: '2D' | '3D') {
  settings.mode3d = mode === '3D' ? 1 : 0
  api.value?.setMode(mode)
  invalidate()
}

function toggleNight() {
  settings.night = settings.night ? 0 : 1
  invalidate()
}

function togglePause() {
  paused.value = !paused.value
  invalidate()
}

function resetView() {
  api.value?.resetView()
  invalidate()
}

async function toggleFullscreen() {
  if (immersive.value) {
    immersive.value = false
    return
  }
  if (isFullscreen.value) {
    await exit().catch(() => {})
    return
  }
  if (isSupported.value) {
    try {
      await enter()
      return
    } catch {
      immersive.value = true
      return
    }
  }
  immersive.value = true
}

function focusDistrict(name: string) {
  api.value?.focusDistrict(name)
  invalidate()
}

function setLayer(key: keyof ShenzhenSettings, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  settings[key] = event.target.checked ? 1 : 0
  invalidate()
}

function toggleCategory(bit: number) {
  settings.poiMask ^= bit
  invalidate()
}

function allCategories() {
  settings.poiMask = POI_CATEGORY_MASK
  invalidate()
}

function noCategories() {
  settings.poiMask = 0
  invalidate()
}

function pointer(event: PointerEvent, phase: 'move' | 'down' | 'up' | 'leave') {
  if (!surface.value) return
  if (event.pointerType === 'touch') {
    if (phase === 'down') touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (phase === 'move' && touchPoints.has(event.pointerId)) touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (phase === 'up' || phase === 'leave') touchPoints.delete(event.pointerId)
    if (touchPoints.size >= 2) {
      const [a, b] = [...touchPoints.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinchDistance && distance > 0) api.value?.zoomBy(pinchDistance / distance)
      pinchDistance = distance
      event.preventDefault()
      invalidate()
      return
    }
    if (touchPoints.size < 2) pinchDistance = 0
  }
  if (!event.isPrimary || (phase === 'down' && event.button !== 0 && event.button !== 2)) return
  if (phase === 'down') {
    press.x = event.clientX
    press.y = event.clientY
    surface.value.setPointerCapture(event.pointerId)
  }
  updatePointer(event, surface.value.getBoundingClientRect(), phase)
}

function zoomTo(event: MouseEvent) {
  if (!surface.value) return
  const bounds = surface.value.getBoundingClientRect()
  api.value?.zoomAt(.52, (event.clientX - bounds.x) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.y) / bounds.height * 2)
  invalidate()
}

function zoomButton(factor: number) {
  api.value?.zoomBy(factor)
  invalidate()
}

function focusSelection() {
  api.value?.focusSelection()
  invalidate()
}

function inspect(event: MouseEvent) {
  if (!surface.value || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) return
  const bounds = surface.value.getBoundingClientRect()
  api.value?.selectAt((event.clientX - bounds.x) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.y) / bounds.height * 2)
  invalidate()
}

function zoom(event: WheelEvent) {
  if (!surface.value) return
  event.preventDefault()
  updatePointer(event, surface.value.getBoundingClientRect(), 'wheel')
}

function labelClick(label: MapLabel) {
  api.value?.selectLabel(label)
  invalidate()
}

function osmLink() {
  const coords = selection.value?.coordinates
  return coords ? `https://www.openstreetmap.org/?mlat=${coords[1]}&mlon=${coords[0]}#map=17/${coords[1]}/${coords[0]}` : ''
}
</script>

<template>
  <section class="twin" :style="{ '--twin-accent': entry.accent }">
    <header class="twin-toolbar">
      <RouterLink class="twin-brand" :to="{ name: 'experiments' }">
        <span class="brand-mark"><Building2 :size="17" /></span>
        <span><strong>{{ $t('shenzhen.brand') }}</strong><small class="mono">{{ $t('shenzhen.subtitle') }}</small></span>
      </RouterLink>
      <div ref="searchBox" class="twin-search" :class="{ open: searchOpen }">
        <Search :size="15" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="query"
          type="search"
          :placeholder="$t('shenzhen.search')"
          :aria-label="$t('shenzhen.searchAria')"
          autocomplete="off"
          @focus="openSearch"
          @keydown="onSearchKey"
        />
        <kbd class="mono">/</kbd>
        <div v-if="searchOpen" class="search-pop" role="listbox" aria-label="Search suggestions">
          <p v-if="searchLoading" class="search-state"><Loader2 :size="14" class="spin" /> {{ $t('shenzhen.loadingIndex') }}</p>
          <p v-else-if="searchError" class="search-state error"><TriangleAlert :size="14" /> {{ searchError }}</p>
          <p v-else-if="query && !results.length" class="search-state">{{ $t('shenzhen.noResults') }}</p>
          <p v-else-if="!query" class="search-state">{{ $t('shenzhen.examples') }}</p>
          <button
            v-for="(result, i) in results"
            :key="`${result.type}-${result.name}-${result.x}-${result.z}`"
            type="button"
            class="search-result"
            :class="{ active: i === activeResult }"
            role="option"
            :aria-selected="i === activeResult"
            @mouseenter="activeResult = i"
            @click="chooseResult(result)"
          >
            <span class="result-icon"><MapPin v-if="result.type === 'poi'" :size="13" /><Route v-else-if="result.type === 'road'" :size="13" /><MapIcon v-else :size="13" /></span>
            <span class="result-copy"><strong>{{ result.name }}</strong><small>{{ result.en || result.category }}<template v-if="result.district"> · {{ result.district }}</template></small></span>
            <span class="result-type mono">{{ $t(`shenzhen.searchResultTypes.${result.type}`) }}</span>
          </button>
        </div>
      </div>
      <div class="twin-actions">
        <div class="segmented" role="group" aria-label="Map dimension">
          <button type="button" :class="{ active: settings.mode3d === 0 }" @click="setMode('2D')">2D</button>
          <button type="button" :class="{ active: settings.mode3d === 1 }" @click="setMode('3D')">3D</button>
        </div>
        <button type="button" class="icon-button" :aria-label="settings.night ? $t('shenzhen.day') : $t('shenzhen.night')" @click="toggleNight">
          <Sun v-if="settings.night" :size="17" /><Moon v-else :size="17" />
        </button>
        <button type="button" class="icon-button" :aria-label="paused ? $t('shenzhen.resume') : $t('shenzhen.pause')" @click="togglePause">
          <Play v-if="paused" :size="17" /><Pause v-else :size="17" />
        </button>
        <button type="button" class="icon-button" :aria-label="$t('shenzhen.zoomIn')" @click="zoomButton(.65)"><Plus :size="17" /></button>
        <button type="button" class="icon-button" :aria-label="$t('shenzhen.zoomOut')" @click="zoomButton(1.55)"><Minus :size="17" /></button>
        <button type="button" class="icon-button" :disabled="!selection" :aria-label="$t('shenzhen.focusSelected')" @click="focusSelection"><LocateFixed :size="17" /></button>
        <button type="button" class="icon-button" :aria-label="$t('shenzhen.reset')" @click="resetView"><RotateCcw :size="17" /></button>
        <button type="button" class="icon-button" :aria-label="isFullscreen || immersive ? $t('shenzhen.exitFullscreen') : $t('shenzhen.fullscreen')" @click="toggleFullscreen">
          <Minimize v-if="isFullscreen || immersive" :size="17" /><Maximize v-else :size="17" />
        </button>
      </div>
    </header>

    <div class="twin-body">
      <aside class="twin-panel layers-panel" :class="{ open: mobilePanel === 'layers' }">
        <div class="panel-heading">
          <div><p class="eyebrow">{{ $t('shenzhen.adminAreas') }}</p><h2>{{ $t('shenzhen.districts') }}</h2></div>
          <button type="button" class="panel-close" :aria-label="$t('shenzhen.closeLayers')" @click="mobilePanel = null"><X :size="16" /></button>
        </div>
        <p v-if="dataError" class="data-error"><TriangleAlert :size="14" /> {{ dataError }}</p>
        <div class="district-list">
          <button
            v-for="district in admin?.districts"
            :key="district.adcode"
            type="button"
            class="district-row"
            :class="{ active: activeDistrict === district.name }"
            @click="focusDistrict(district.name)"
          >
            <span class="district-name">{{ district.name }}<small>{{ district.nameEn }}</small></span>
            <span class="district-meta mono">{{ district.areaKm2?.toFixed(0) ?? '—' }} km²</span>
          </button>
          <button
            v-for="zone in admin?.functionalZones"
            :key="zone.name"
            type="button"
            class="district-row zone-row"
            :class="{ active: activeDistrict === zone.name }"
            @click="focusDistrict(zone.name)"
          >
            <span class="district-name">{{ zone.name }}<small>{{ zone.nameEn }} · {{ $t('shenzhen.functionalZone') }}</small></span>
            <span class="district-meta mono">{{ zone.areaKm2 ? `${zone.areaKm2.toFixed(0)} km²` : 'no polygon' }}</span>
          </button>
        </div>
        <div class="panel-section">
          <div class="section-title"><Layers3 :size="14" /><span>{{ $t('shenzhen.layers') }}</span></div>
          <label v-for="layer in layerToggles" :key="layer.key" class="layer-row" :class="{ disabled: layer.key === 'streets' && !status.detailAvailable }">
            <span>{{ $t(`shenzhen.${layer.i18n}`) }}<small v-if="layer.note">{{ $t(`shenzhen.${layer.note}`) }}</small></span>
            <input type="checkbox" role="switch" :checked="Boolean(settings[layer.key])" @change="setLayer(layer.key, $event)" />
          </label>
        </div>
        <div class="panel-section">
          <div class="section-title"><MapPin :size="14" /><span>{{ $t('shenzhen.poiCategories') }}</span><button type="button" class="text-action" @click="allCategories">{{ $t('shenzhen.all') }}</button><button type="button" class="text-action" @click="noCategories">{{ $t('shenzhen.none') }}</button></div>
          <label v-for="item in categories" :key="item.category" class="layer-row compact">
            <span>{{ $t(`shenzhen.${item.category}`) }}</span>
            <input type="checkbox" role="switch" :checked="(settings.poiMask & item.bit) !== 0" @change="toggleCategory(item.bit)" />
          </label>
        </div>
      </aside>

      <div ref="stage" class="twin-stage" :class="{ immersive }">
        <canvas
          ref="surface"
          :data-gpu-state="state"
          :aria-label="$t('shenzhen.brand')"
          @pointermove="pointer($event, 'move')"
          @pointerdown="pointer($event, 'down')"
          @pointerup="pointer($event, 'up')"
          @pointerleave="pointer($event, 'leave')"
          @pointercancel="pointer($event, 'leave')"
          @lostpointercapture="pointer($event, 'leave')"
          @wheel="zoom"
          @click="inspect"
          @dblclick="zoomTo"
          @contextmenu.prevent
        ></canvas>
        <div class="label-layer" aria-hidden="true">
          <button
            v-for="label in labels"
            :key="label.id"
            type="button"
            class="map-label"
            :class="label.kind"
            :style="{ left: `${label.x}px`, top: `${label.y}px` }"
            @click.stop="labelClick(label)"
          >
            <span class="label-dot"></span>{{ label.title }}<small>{{ label.category }}</small>
          </button>
        </div>
        <div class="stage-hud mono">
          <span><i></i>{{ status.mode }} / {{ status.level }}</span>
          <span>LOD {{ status.lod }}</span>
          <span>Z {{ status.zoom.toFixed(1) }}</span>
          <span v-if="status.loading" class="loading"><Loader2 :size="12" class="spin" /> {{ $t('shenzhen.loadingTiles') }}</span>
          <span v-else-if="status.level === 'City'">{{ $t('shenzhen.city') }}</span>
          <span v-else>{{ status.loadedTiles }} / {{ status.totalTiles }} {{ $t('shenzhen.tiles') }}</span>
        </div>
        <div v-if="state !== 'ready'" class="stage-notice">
          <GpuNotice :state="state" :detail="detail" @retry="start" />
        </div>
        <div class="stage-caption mono"><MapPin :size="13" /> {{ $t('shenzhen.mapHint') }}</div>
        <div class="stage-status">
          <span class="mono">{{ status.level }} · LOD {{ status.lod }}</span>
          <span class="mono">Z {{ status.zoom.toFixed(1) }}</span>
          <span class="mono">{{ status.buildings.toLocaleString('en') }} {{ $t('shenzhen.buildingsCount') }}</span>
          <span class="mono">{{ status.pois.toLocaleString('en') }} {{ $t('shenzhen.poisCount') }}</span>
          <span class="mono">{{ fps || '—' }} FPS</span>
          <span class="mono">{{ resolution }}</span>
          <span class="mono">{{ runtime }}</span>
          <span class="mono">{{ formattedDate }}</span>
        </div>
      </div>

      <aside class="twin-panel info-panel" :class="{ open: mobilePanel === 'info' }">
        <div class="panel-heading">
          <div><p class="eyebrow">{{ $t('shenzhen.inspector') }}</p><h2>{{ selection ? $t('shenzhen.selectedObject') : $t('shenzhen.cityOverview') }}</h2></div>
          <button type="button" class="panel-close" :aria-label="$t('shenzhen.closeInspector')" @click="mobilePanel = null"><X :size="16" /></button>
        </div>
        <template v-if="selection">
          <div class="selection-title">
            <p class="eyebrow">{{ locale === 'zh' ? (zhKinds[selection.kind] ?? selection.kind) : selection.kind }}</p>
            <h3>{{ selectionTitle }}</h3>
            <p>{{ selection.subtitle }}</p>
          </div>
          <dl class="selection-fields">
            <div v-for="field in selection.fields" :key="field.label"><dt>{{ fieldLabel(field.label) }}</dt><dd>{{ fieldValue(field.value) }}</dd></div>
          </dl>
          <p class="selection-source"><span>Source</span>{{ selection.source }}</p>
          <p v-if="selection.note" class="selection-note">{{ selection.note }}</p>
          <a v-if="selection.coordinates" class="osm-link" :href="osmLink()" target="_blank" rel="noopener noreferrer">{{ $t('shenzhen.openOsm') }} <ExternalLink :size="13" /></a>
        </template>
        <template v-else>
          <div class="overview-copy">
            <p>{{ $t('shenzhen.overviewText') }}</p>
            <dl class="overview-stats">
              <div><dt>{{ $t('shenzhen.districtsCount') }}</dt><dd>9</dd></div>
              <div><dt>{{ $t('shenzhen.mappedBuildings') }}</dt><dd>{{ (manifest?.counts.buildings ?? 0).toLocaleString('en') }}</dd></div>
              <div><dt>{{ $t('shenzhen.namedPois') }}</dt><dd>{{ (manifest?.counts.pois ?? 0).toLocaleString('en') }}</dd></div>
              <div><dt>{{ $t('shenzhen.namedRoads') }}</dt><dd>{{ (manifest?.counts.roads ?? 0).toLocaleString('en') }}</dd></div>
            </dl>
            <p class="instruction">{{ $t('shenzhen.instruction') }}</p>
          </div>
        </template>
        <details class="coverage-box">
          <summary><span>{{ $t('shenzhen.coverage') }}</span><ChevronDown :size="15" /></summary>
          <div class="coverage-list">
            <p v-for="[key, note] in coverage" :key="key"><strong>{{ key }}</strong>{{ note }}</p>
            <p v-if="!coverage.length">{{ $t('shenzhen.loadingNotes') }}</p>
          </div>
        </details>
        <div class="source-list">
          <p class="eyebrow">{{ $t('shenzhen.sources') }}</p>
          <a v-for="source in manifest?.sources" :key="source.name" :href="source.url" target="_blank" rel="noopener noreferrer">
            <span>{{ source.name }}<small>{{ source.license }}</small></span><ExternalLink :size="12" />
          </a>
          <p v-if="manifest" class="source-date mono">{{ $t('shenzhen.built') }} {{ formattedDate }} · WGS84 / EPSG:4326</p>
        </div>
      </aside>
    </div>

    <nav class="mobile-tabs" :aria-label="$t('shenzhen.mobilePanels')">
      <button type="button" :class="{ active: mobilePanel === 'layers' }" @click="mobilePanel = mobilePanel === 'layers' ? null : 'layers'"><Layers3 :size="15" /> {{ $t('shenzhen.layersTab') }}</button>
      <button type="button" :class="{ active: mobilePanel === 'info' }" @click="mobilePanel = mobilePanel === 'info' ? null : 'info'"><MapPin :size="15" /> {{ $t('shenzhen.inspectorTab') }}</button>
    </nav>
  </section>
</template>

<style scoped>
.twin { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 10px; width: min(calc(100% - 28px), 1660px); height: calc(100svh - var(--header-size)); min-height: 650px; margin-inline: auto; padding-block: 10px 14px; }
.twin-toolbar { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 7px 10px; border: 1px solid #2b3850; border-radius: 10px; background: linear-gradient(120deg, #111827f2, #0b1220f2); box-shadow: 0 8px 32px #0008; }
.twin-brand { display: flex; align-items: center; gap: 9px; min-width: 228px; }
.brand-mark { display: grid; place-items: center; width: 33px; height: 33px; border: 1px solid #5ad4e5aa; border-radius: 7px; color: #9af4ff; background: #0e2a34; box-shadow: inset 0 0 18px #2fd7e52b; }
.twin-brand strong { display: block; font: 600 .74rem/1.2 var(--mono); letter-spacing: .1em; color: #dffbff; }
.twin-brand small { display: block; margin-top: 3px; color: #7f99b0; font-size: .58rem; letter-spacing: .06em; }
.twin-search { display: flex; position: relative; align-items: center; gap: 8px; flex: 1; min-width: 170px; max-width: 560px; height: 38px; padding-inline: 10px; border: 1px solid #35455f; border-radius: 7px; background: #0a111de8; color: #8fb4c4; }
.twin-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: #eafcff; font-size: .82rem; }
.twin-search input::placeholder { color: #6d8298; }
.twin-search kbd { padding: 1px 5px; border: 1px solid #3a4b65; border-radius: 4px; color: #7994a9; font-size: .65rem; }
.search-pop { position: absolute; z-index: 8; inset: 44px 0 auto; max-height: min(420px, 55vh); overflow: auto; padding: 6px; border: 1px solid #3d5871; border-radius: 8px; background: #0b1422fa; box-shadow: 0 18px 46px #000b; }
.search-state { display: flex; align-items: center; gap: 7px; padding: 12px 10px; color: #91a9bd; font-size: .76rem; }
.search-state.error { color: #ffaaa4; }
.search-result { display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px; border: 0; border-radius: 6px; color: #eaf7ff; background: transparent; text-align: left; }
.search-result.active, .search-result:hover { background: #173144; }
.result-icon { display: grid; place-items: center; flex: 0 0 auto; width: 25px; height: 25px; border: 1px solid #3c6173; border-radius: 5px; color: #85e9f2; }
.result-copy { display: grid; gap: 1px; min-width: 0; }
.result-copy strong { overflow: hidden; font-size: .82rem; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.result-copy small { overflow: hidden; color: #8fa8ba; font-size: .68rem; text-overflow: ellipsis; white-space: nowrap; }
.result-type { margin-left: auto; color: #6e93a8; font-size: .58rem; text-transform: uppercase; }
.twin-actions { display: flex; align-items: center; gap: 5px; margin-left: auto; }
.segmented { display: flex; padding: 2px; border: 1px solid #35455f; border-radius: 6px; background: #0a111d; }
.segmented button { min-width: 32px; padding: 5px 7px; border: 0; border-radius: 4px; color: #8da5b8; background: transparent; font: 600 .7rem var(--mono); }
.segmented button.active { color: #06232a; background: #8feaf1; }
.icon-button { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid #35455f; border-radius: 6px; color: #c5e6ee; background: #101c2a; }
.icon-button:hover { border-color: #66cbd8; color: #fff; }
.twin-body { display: grid; grid-template-columns: 238px minmax(0, 1fr) 300px; gap: 10px; min-height: 0; }
.twin-panel { min-height: 0; overflow: auto; border: 1px solid #29384e; border-radius: 10px; background: linear-gradient(150deg, #101a28e8, #0a111cf2); scrollbar-width: thin; }
.layers-panel, .info-panel { padding: 14px; }
.panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding-bottom: 11px; border-bottom: 1px solid #26364a; }
.panel-heading h2 { margin-top: 3px; color: #e7fbff; font-size: .98rem; letter-spacing: -.02em; }
.panel-heading .eyebrow { color: #79e8ef; font-size: .59rem; }
.panel-close { display: none; padding: 3px; border: 0; color: #8fa9ba; background: transparent; }
.data-error { display: flex; gap: 5px; margin-top: 10px; color: #ffb1aa; font-size: .73rem; }
.district-list { display: grid; gap: 2px; margin-block: 10px; }
.district-row { display: flex; align-items: center; justify-content: space-between; gap: 5px; width: 100%; padding: 7px 6px; border: 1px solid transparent; border-radius: 5px; color: #d4e9ef; background: transparent; text-align: left; }
.district-row:hover, .district-row.active { border-color: #3f7182; background: #15303d; }
.district-name { display: grid; gap: 1px; font-size: .79rem; }
.district-name small { color: #7e9aab; font-size: .61rem; }
.district-meta { color: #7d9aab; font-size: .57rem; white-space: nowrap; }
.zone-row { border-style: dashed; }
.panel-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid #26364a; }
.section-title { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: #a6dce6; font: 500 .64rem var(--mono); letter-spacing: .06em; text-transform: uppercase; }
.section-title svg { color: #71d7e4; }
.text-action { margin-left: auto; padding: 0 3px; border: 0; color: #77c8d5; background: transparent; font-size: .61rem; }
.text-action + .text-action { margin-left: 0; }
.layer-row { display: flex; align-items: center; justify-content: space-between; gap: 7px; min-height: 29px; color: #c6dce5; font-size: .74rem; }
.layer-row > span { display: grid; gap: 1px; }
.layer-row small { color: #7691a4; font-size: .58rem; }
.layer-row.compact { min-height: 25px; color: #a9c2ce; font-size: .7rem; }
.layer-row input { flex: 0 0 auto; }
.twin-stage { position: relative; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate; border: 1px solid #345269; border-radius: 10px; background: radial-gradient(ellipse at 50% 70%, #163342, #07101a 70%); }
.twin-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; touch-action: none; cursor: grab; transition: opacity .3s; }
.twin-stage canvas[data-gpu-state='ready'] { opacity: 1; pointer-events: auto; }
.twin-stage canvas:active { cursor: grabbing; }
.twin-stage.immersive { position: fixed; z-index: 20; inset: 0; border: 0; border-radius: 0; }
.twin-stage:fullscreen { width: 100vw; height: 100vh; border: 0; border-radius: 0; }
.twin-stage.immersive canvas { cursor: grab; }
.stage-hud { position: absolute; z-index: 2; inset: 10px auto auto 10px; display: flex; flex-wrap: wrap; gap: 5px 9px; max-width: calc(100% - 20px); padding: 6px 8px; border: 1px solid #35566a; border-radius: 5px; color: #bcecf2; background: #07131de8; font-size: .61rem; pointer-events: none; }
.stage-hud span { display: flex; align-items: center; gap: 5px; }
.stage-hud i { width: 5px; height: 5px; border-radius: 50%; background: #76f2dc; box-shadow: 0 0 8px #76f2dc; }
.stage-hud .loading { color: #f4d38c; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.stage-notice { position: absolute; z-index: 4; inset: 50% auto auto 50%; translate: -50% -50%; }
.stage-caption { position: absolute; z-index: 2; inset: auto auto 45px 10px; display: flex; align-items: center; gap: 5px; padding: 4px 6px; border: 1px solid #2e4a5a; border-radius: 4px; color: #a4c8d3; background: #07131dd9; font-size: .61rem; pointer-events: none; }
.stage-status { position: absolute; z-index: 2; inset: auto 0 0; display: flex; flex-wrap: wrap; gap: 5px 12px; padding: 8px 10px; border-top: 1px solid #284454; color: #8fb8c4; background: #07121be8; font-size: .58rem; pointer-events: none; }
.stage-status span:first-child { color: #8ff2eb; }
.label-layer { position: absolute; z-index: 3; inset: 0; overflow: hidden; pointer-events: none; }
.map-label { position: absolute; display: flex; align-items: center; gap: 4px; max-width: 220px; padding: 2px 5px; border: 0; border-radius: 3px; color: #e8fbff; background: #06121bd9; box-shadow: 0 1px 6px #0009; font: 500 .67rem/1.3 var(--mono); text-shadow: 0 1px 2px #000; pointer-events: auto; translate: -50% -50%; white-space: nowrap; }
.map-label small { overflow: hidden; color: #8db4c2; font-size: .55rem; text-overflow: ellipsis; }
.map-label.district { color: #b9fbff; background: #06262ed9; font-size: .76rem; letter-spacing: .04em; }
.map-label.place { color: #d9f5ff; background: #0b1d2bd9; }
.map-label.poi { color: #c9f3f6; background: #071c25d9; }
.map-label.road { color: #d3e9ed; background: #0a1720d9; }
.label-dot { width: 4px; height: 4px; border-radius: 50%; background: var(--twin-accent); }
.selection-title h3 { margin: 2px 0 4px; color: #f0fdff; font-size: 1.14rem; letter-spacing: -.03em; }
.selection-title > p:last-child { color: #8fb6c4; font-size: .74rem; }
.selection-title .eyebrow { color: var(--twin-accent); font-size: .58rem; }
.selection-fields { display: grid; gap: 7px; margin: 13px 0; }
.selection-fields div { display: grid; gap: 1px; padding-bottom: 6px; border-bottom: 1px solid #203344; }
.selection-fields dt { color: #7898aa; font: .57rem var(--mono); text-transform: uppercase; letter-spacing: .04em; }
.selection-fields dd { margin: 0; color: #d2e9ef; font-size: .74rem; overflow-wrap: anywhere; }
.selection-source { display: grid; gap: 2px; color: #9bbdca; font-size: .67rem; }
.selection-source span { color: #6f91a4; font: .56rem var(--mono); text-transform: uppercase; }
.selection-note { margin-top: 8px; padding: 7px; border-left: 2px solid #d9a45c; color: #c6a77f; background: #2a2016; font-size: .67rem; line-height: 1.45; }
.osm-link { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; color: #77e4ed; font-size: .67rem; }
.overview-copy { display: grid; gap: 10px; margin-top: 12px; color: #9bb9c6; font-size: .74rem; line-height: 1.55; }
.overview-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 3px 0; }
.overview-stats div { padding: 7px; border: 1px solid #253d4d; border-radius: 5px; background: #0b1b26; }
.overview-stats dt { color: #7091a3; font: .55rem var(--mono); text-transform: uppercase; }
.overview-stats dd { margin: 2px 0 0; color: #d8f9ff; font: 500 .9rem var(--mono); }
.instruction { color: #7196a7; font-size: .68rem; }
.coverage-box { margin-top: 14px; border-top: 1px solid #26364a; padding-top: 10px; }
.coverage-box summary { display: flex; align-items: center; justify-content: space-between; cursor: pointer; color: #a6dbe4; font: 500 .65rem var(--mono); list-style: none; text-transform: uppercase; }
.coverage-box summary::-webkit-details-marker { display: none; }
.coverage-box[open] summary svg { rotate: 180deg; }
.coverage-list { display: grid; gap: 7px; margin-top: 8px; }
.coverage-list p { display: grid; gap: 2px; color: #89a7b5; font-size: .65rem; line-height: 1.45; }
.coverage-list strong { color: #c2dbe4; font: .58rem var(--mono); }
.source-list { display: grid; gap: 6px; margin-top: 14px; padding-top: 11px; border-top: 1px solid #26364a; }
.source-list a { display: flex; align-items: center; justify-content: space-between; gap: 5px; color: #b6d8e0; font-size: .68rem; }
.source-list a span { display: grid; gap: 1px; }
.source-list a small { color: #6f91a2; font-size: .56rem; }
.source-date { color: #648292; font-size: .56rem; }
.mobile-tabs { display: none; }
@media (max-width: 1240px) {
  .twin-body { grid-template-columns: 220px minmax(0, 1fr) 272px; }
  .twin-brand { min-width: 200px; }
  .twin-brand small { display: none; }
}
@media (max-width: 1050px) {
  .twin { width: calc(100% - 20px); height: auto; min-height: calc(100svh - var(--header-size)); }
  .twin-toolbar { flex-wrap: wrap; }
  .twin-search { order: 3; flex-basis: 100%; max-width: none; }
  .twin-body { display: block; }
  .twin-stage { min-height: min(66svh, 620px); }
  .twin-panel { display: none; position: fixed; z-index: 15; inset: 78px 10px 64px; max-height: none; box-shadow: 0 20px 70px #000c; }
  .twin-panel.open { display: block; }
  .panel-close { display: grid; place-items: center; }
  .mobile-tabs { display: flex; position: fixed; z-index: 16; inset: auto 10px 10px; justify-content: center; gap: 6px; padding: 5px; border: 1px solid #334b60; border-radius: 8px; background: #08131ee8; }
  .mobile-tabs button { display: flex; align-items: center; gap: 6px; padding: 8px 14px; border: 1px solid transparent; border-radius: 5px; color: #a9ccd6; background: transparent; font-size: .72rem; }
  .mobile-tabs button.active { border-color: #4a93a2; color: #dffcff; background: #15313d; }
  .stage-status { font-size: .55rem; }
  .stage-caption { display: none; }
}
@media (max-width: 560px) {
  .twin { width: calc(100% - 12px); }
  .twin-actions { gap: 3px; }
  .icon-button { width: 32px; height: 32px; }
  .twin-brand strong { font-size: .64rem; }
  .twin-brand { min-width: 0; flex: 1; }
  .twin-stage { min-height: 60svh; }
  .stage-hud { font-size: .55rem; }
  .stage-status { gap: 4px 7px; padding: 6px; }
}
</style>
