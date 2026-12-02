<script setup lang="ts">
import { ArrowLeft, ArrowUpRight, Bookmark, FolderOpen, LocateFixed, Maximize, Minimize, Mouse, Shuffle } from '@lucide/vue'
import { onKeyStroke, StorageSerializers, useFullscreen, useLocalStorage, useScrollLock } from '@vueuse/core'
import { computed, reactive, shallowRef, toRaw, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'
import ControlPanel from '../components/ControlPanel.vue'
import GpuNotice from '../components/GpuNotice.vue'
import { useGpuScene } from '../composables/useGpuScene'
import type { ExperimentEntry, Settings } from '../experiments/catalog'

const props = defineProps<{ entry: Extract<ExperimentEntry, { load: unknown }> }>()
const { t, te } = useI18n()
const router = useRouter()
const stage = useTemplateRef<HTMLElement>('stage')
const surface = useTemplateRef<HTMLCanvasElement>('surface')
const fullscreenButton = useTemplateRef<HTMLButtonElement>('fullscreen')
const defaults = Object.fromEntries(props.entry.controls.map(control => [control.id, control.initial]))
const entryText = (field: 'title' | 'category' | 'description' | 'gesture' | 'actionLabel') => {
  const key = field === 'actionLabel' ? `entries.${props.entry.id}.action` : `entries.${props.entry.id}.${field}`
  return te(key) ? t(key) : props.entry[field]
}
const title = computed(() => entryText('title'))
const category = computed(() => entryText('category'))
const description = computed(() => entryText('description'))
const gesture = computed(() => entryText('gesture'))
const actionLabel = computed(() => entryText('actionLabel'))
const values = reactive({ ...defaults })
const config = props.entry.configuration
const configMessage = shallowRef('')
const saved = config && useLocalStorage<Settings | null>(config.key, null, {
  serializer: StorageSerializers.object,
  writeDefaults: false,
  flush: 'sync',
  onError: () => { configMessage.value = 'Browser storage is unavailable.' },
})
const presetIndex = computed(() => props.entry.presets?.findIndex(preset =>
  Object.entries(preset.values).every(([id, value]) => values[id] === value),
) ?? -1)
const paused = shallowRef(false)
const expanded = shallowRef(false)
const scrollLocked = useScrollLock(document.body)
const { isFullscreen, isSupported, enter, exit } = useFullscreen(stage, { autoExit: true })
const { state, fps, readout, info, metrics, suspended, detail, start, updatePointer, invalidate, reset, resetView, pick, action } = useGpuScene(
  surface,
  async gpu => {
    const { default: create } = await props.entry.load()
    gpu.signal.throwIfAborted()
    return create(gpu, toRaw(values))
  },
  { paused, telemetry: props.entry.advanced },
)
const stageStatus = computed(() => {
  if (state.value !== 'ready') return { starting: 'Starting', unavailable: 'Unavailable', failed: 'Failed' }[state.value]
  return paused.value ? 'Paused' : suspended.value ? 'Standby' : 'Live'
})
const runTime = computed(() => {
  const seconds = Math.floor(metrics.value?.time ?? 0)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
})
const countFormat = new Intl.NumberFormat('en')

watch(values, invalidate)
watch(expanded, locked => { scrollLocked.value = locked })
const press = { x: 0, y: 0 }

function resetScene() {
  Object.assign(values, defaults)
  configMessage.value = ''
  reset()
}

function updateSetting(id: string, value: number) {
  values[id] = value
  props.entry.update?.(values, id)
}

function selectPreset(event: Event) {
  if (!(event.target instanceof HTMLSelectElement)) return
  const preset = props.entry.presets?.[Number(event.target.value)]
  if (preset) Object.assign(values, defaults, preset.values)
}

function sceneAction() {
  if (!config) {
    action()
    return
  }
  config.generate(values)
  configMessage.value = ''
}

function randomize() {
  config?.randomize(values)
  configMessage.value = ''
}

function saveConfiguration() {
  if (!saved) return
  configMessage.value = 'Configuration saved on this device.'
  saved.value = { ...values }
}

function loadConfiguration() {
  if (!saved?.value) return
  for (const control of props.entry.controls) {
    const value = saved.value[control.id]
    if (!Number.isFinite(value)) continue
    const min = control.kind === 'range' ? control.min : 0
    const max = control.kind === 'range' ? control.max : control.kind === 'select' ? control.options.length - 1 : 1
    if (value < min || value > max || (control.kind !== 'range' && !Number.isInteger(value))) continue
    const step = control.kind === 'range' ? control.step : 1
    values[control.id] = Number((min + Math.round((value - min) / step) * step).toFixed(control.kind === 'range' ? control.decimals ?? 0 : 0))
  }
  configMessage.value = 'Saved configuration loaded.'
}

async function toggleFullscreen() {
  if (expanded.value) {
    expanded.value = false
  } else if (isFullscreen.value) {
    await exit().catch(() => {})
  } else if (isSupported.value) {
    try {
      await enter()
    } catch {
      expanded.value = true
    }
  } else {
    expanded.value = true
  }
}

onKeyStroke('Escape', event => {
  if (event.defaultPrevented || event.repeat) return
  if (expanded.value || isFullscreen.value) {
    void toggleFullscreen()
  } else {
    void router.push({ name: 'experiments' })
  }
})

onKeyStroke('Tab', event => {
  if (expanded.value && state.value === 'ready') {
    event.preventDefault()
    fullscreenButton.value?.focus()
  }
})

function pointer(event: PointerEvent, phase: 'move' | 'down' | 'up' | 'leave') {
  if (!event.isPrimary || !surface.value || (phase === 'down' && event.button !== 0)) return
  if (phase === 'down') {
    press.x = event.clientX
    press.y = event.clientY
    surface.value.setPointerCapture(event.pointerId)
  }
  updatePointer(event, surface.value.getBoundingClientRect(), phase)
}

function inspect(event: MouseEvent) {
  if (!props.entry.inspectable || !surface.value || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) return
  const bounds = surface.value.getBoundingClientRect()
  pick((event.clientX - bounds.x) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.y) / bounds.height * 2)
}

function zoom(event: WheelEvent) {
  if (!props.entry.orbit || !surface.value || event.ctrlKey || state.value !== 'ready') return
  event.preventDefault()
  updatePointer(event, surface.value.getBoundingClientRect(), 'wheel')
}
</script>

<template>
  <section class="shell experiment-view" :class="{ advanced: entry.advanced }" :style="{ '--scene-accent': entry.accent }">
    <RouterLink class="back-link mono" :to="{ name: 'experiments' }"><ArrowLeft :size="14" /> {{ t('common.back') }}</RouterLink>
    <div class="scene-heading">
      <p class="eyebrow">{{ t('common.study') }} {{ entry.number }} / {{ category }}</p>
      <h1>{{ title }}</h1>
      <p>{{ description }}</p>
    </div>

    <div class="workbench">
      <div ref="stage" class="stage" :class="{ expanded }">
        <canvas
          ref="surface"
          :data-gpu-state="state"
          :class="{ orbit: entry.orbit }"
          :aria-label="`${title} interactive WebGPU scene`"
          @pointermove="pointer($event, 'move')"
          @pointerdown="pointer($event, 'down')"
          @pointerup="pointer($event, 'up')"
          @pointerleave="pointer($event, 'leave')"
          @pointercancel="pointer($event, 'leave')"
          @lostpointercapture="pointer($event, 'leave')"
          @wheel="zoom"
          @click="inspect"
        ></canvas>
        <div class="stage-top">
          <div v-if="state === 'ready'" class="telemetry mono">
            <span class="stage-live"><i></i> {{ paused ? 'PAUSED' : 'LIVE' }}</span>
            <span v-if="!entry.advanced && !paused && fps">{{ fps }} FPS</span>
            <span v-if="readout" class="scene-readout">{{ readout }}</span>
          </div>
          <button
            ref="fullscreen"
            class="button fullscreen"
            type="button"
            :disabled="state !== 'ready'"
            :aria-label="expanded || isFullscreen ? t('common.exitFullscreen') : t('common.fullscreen')"
            @click="toggleFullscreen"
          >
            <Minimize v-if="expanded || isFullscreen" :size="17" /><Maximize v-else :size="17" />
          </button>
        </div>
        <div v-if="state !== 'ready'" class="stage-notice">
          <GpuNotice :state="state" :detail="detail" @retry="start" />
        </div>
        <div v-else class="stage-caption mono"><Mouse :size="14" /> {{ gesture }}</div>
      </div>
      <ControlPanel
        :controls="entry.controls"
        :entry-id="entry.id"
        :values="values"
        :disabled="state !== 'ready'"
        :paused="paused"
        :action-label="actionLabel"
        :scrollable="entry.advanced"
        @update="updateSetting"
        @pause="paused = !paused"
        @reset="resetScene"
        @action="sceneAction"
      >
        <template v-if="entry.presets" #presets>
          <label class="preset-control">
            <span>{{ t('common.preset') }}</span>
            <select :value="presetIndex" @change="selectPreset">
              <option :value="-1" disabled>{{ t('common.custom') }}</option>
              <option v-for="(preset, index) in entry.presets" :key="preset.name" :value="index">{{ preset.name }}</option>
            </select>
          </label>
        </template>
        <template v-if="entry.advanced" #actions>
          <template v-if="config">
            <button type="button" class="button" @click="randomize"><Shuffle :size="15" /> Randomize</button>
            <button type="button" class="button" @click="saveConfiguration"><Bookmark :size="15" /> Save</button>
            <button type="button" class="button" :disabled="!saved" @click="loadConfiguration"><FolderOpen :size="15" /> Load saved</button>
          </template>
          <button v-if="entry.orbit" type="button" class="button" :class="{ 'full-action': !config }" @click="resetView"><LocateFixed :size="15" /> {{ t('common.resetView') }}</button>
          <p v-if="configMessage" class="configuration-status full-action" role="status">{{ configMessage }}</p>
        </template>
      </ControlPanel>
    </div>
    <dl v-if="entry.advanced" class="scene-metrics mono" aria-label="GPU telemetry">
      <div><dt>Render status</dt><dd class="metric-state" :data-status="stageStatus"><i aria-hidden="true"></i>{{ stageStatus }}</dd></div>
      <div><dt>Frame rate</dt><dd>{{ stageStatus === 'Live' && fps ? `${fps} FPS` : '—' }}</dd></div>
      <div><dt>GPU resolution</dt><dd>{{ state === 'ready' && metrics ? `${metrics.width} × ${metrics.height}` : '—' }}</dd></div>
      <div><dt>{{ metrics?.population?.label ?? 'Instances' }}</dt><dd>{{ state === 'ready' && metrics?.population ? countFormat.format(metrics.population.count) : '—' }}</dd></div>
      <div><dt>Run time</dt><dd>{{ runTime }}</dd></div>
    </dl>
    <section v-if="state === 'ready' && info" class="scene-info" aria-labelledby="scene-info-title">
      <div>
        <p class="eyebrow">Structure file</p>
        <h2 id="scene-info-title">{{ info.title }}</h2>
        <p class="mono info-facts">{{ info.formula }} · {{ info.atoms }} atoms · {{ info.bonds }} bonds</p>
        <p>{{ info.description }}</p>
        <a :href="info.source" target="_blank" rel="noopener noreferrer">Source coordinates <ArrowUpRight :size="13" /></a>
      </div>
      <div class="inspection">
        <p class="eyebrow">Selection</p>
        <p role="status">{{ info.selection || 'Click an atom or bond to inspect it.' }}</p>
      </div>
    </section>
    <p v-if="entry.note" class="experiment-note">{{ entry.note }}</p>
    <footer class="scene-footer mono">
      <span><i></i> NATIVE WEBGPU / WGSL</span>
      <span><kbd>ESC</kbd> {{ t('common.back') }}</span>
    </footer>
  </section>
</template>

<style scoped>
.experiment-view { padding-block: clamp(23px, 3.8vh, 42px) 24px; }
.back-link { display: inline-flex; align-items: center; gap: 7px; color: var(--dim); font-size: .72rem; }
.back-link:hover { color: var(--ice); }
.scene-heading { display: grid; gap: 5px; margin: 15px 0 22px; }
.scene-heading .eyebrow { color: var(--scene-accent); }
.scene-heading h1 { font-size: clamp(2rem, 5vw, 4.15rem); font-weight: 600; line-height: 1.02; letter-spacing: -.07em; }
.scene-heading > p:last-child { color: var(--muted); font-size: .93rem; }
.workbench { display: grid; grid-template-columns: minmax(0, 1fr) minmax(245px, 295px); gap: 15px; align-items: stretch; }
.advanced { --workbench-height: clamp(480px, 62svh, 720px); }
.advanced .workbench { align-items: start; }
.advanced .stage { height: var(--workbench-height); }
.advanced .stage:fullscreen, .advanced .stage.expanded { height: 100%; }
.preset-control { display: grid; gap: 5px; font-size: .85rem; }
.preset-control select { min-width: 0; min-height: 40px; padding: 5px 10px; border: 1px solid #3a405e; background: #121628; border-radius: 6px; }
.full-action { grid-column: 1 / -1; }
.configuration-status { color: var(--muted); font-size: .7rem; }
.experiment-note { margin-top: 12px; color: var(--muted); font-size: .81rem; }
.scene-metrics { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 1px; margin: 12px 0 0; overflow: hidden; border: 1px solid var(--line); border-radius: 8px; background: var(--line); }
.scene-metrics div { display: grid; align-content: center; gap: 3px; padding: 8px 12px; background: #111422; }
.scene-metrics dt { color: var(--dim); font-size: .63rem; text-transform: uppercase; letter-spacing: .06em; }
.scene-metrics dd { margin: 0; color: var(--text); font-size: .82rem; }
.metric-state { display: flex; align-items: center; gap: 6px; }
.metric-state i { width: 5px; height: 5px; border-radius: 50%; background: var(--dim); }
.metric-state[data-status='Live'] i { background: #8ee9c5; }
.metric-state[data-status='Paused'] i { background: #f8d88e; }
.metric-state[data-status='Failed'] i, .metric-state[data-status='Unavailable'] i { background: #ff9d9c; }
.scene-info { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 15px 30px; margin-top: 15px; padding: 17px 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
.scene-info h2 { font-size: 1.2rem; }
.scene-info p:not(.eyebrow) { color: var(--muted); font-size: .85rem; }
.scene-info a { color: var(--ice); }
.scene-info a { display: inline-flex; align-items: center; gap: 4px; font-size: .79rem; }
.info-facts { margin-block: 3px 6px; }
.inspection { align-self: center; min-width: min(240px, 100%); }

.stage {
  position: relative;
  isolation: isolate;
  display: grid;
  min-width: 0;
  min-height: clamp(390px, 56vh, 670px);
  overflow: hidden;
  border: 1px solid #333954;
  border-radius: 12px;
  background:
    linear-gradient(#a4aaf519 1px, transparent 1px) center / 54px 54px,
    linear-gradient(90deg, #a4aaf519 1px, transparent 1px) center / 54px 54px,
    radial-gradient(ellipse at 50% 70%, #22263f, #101322 67%);
}
.stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; scale: .98; touch-action: none; cursor: crosshair; transition: opacity .3s, scale .38s cubic-bezier(.16, 1, .3, 1); }
.stage canvas[data-gpu-state='ready'] { opacity: 1; scale: 1; pointer-events: auto; }
.stage canvas.orbit { cursor: grab; }
.stage canvas.orbit:active { cursor: grabbing; }
.stage-top { display: flex; position: absolute; inset: 12px 13px auto; align-items: flex-start; justify-content: space-between; pointer-events: none; gap: 8px; }
.telemetry { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-height: 36px; padding: 7px 9px; border: 1px solid #424865; border-radius: 6px; background: #0c0f1cec; color: #c4cbe8; font-size: .67rem; }
.stage-live { display: inline-flex; align-items: center; gap: 6px; color: #b0ebdf; }
.stage-live i, .scene-footer i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.scene-readout { border-left: 1px solid #515774; padding-left: 8px; }
.fullscreen { min-width: 42px; min-height: 42px; margin-left: auto; padding: 8px; background: #121629e8; pointer-events: auto; }
.stage-notice { place-self: center; z-index: 1; margin: 54px 15px; }
.stage-caption { position: absolute; inset: auto auto 13px 13px; display: flex; align-items: center; gap: 7px; padding: 5px 8px; border: 1px solid #363a54; border-radius: 5px; background: #0c0f1ce8; pointer-events: none; color: #ccd1e9; font-size: .68rem; }
.stage:fullscreen, .stage.expanded { border: 0; border-radius: 0; }
.stage.expanded { position: fixed; inset: 0; z-index: 5; }
.stage:fullscreen .stage-top, .stage.expanded .stage-top { inset: 18px 18px auto; }
.scene-footer { display: flex; justify-content: space-between; gap: 10px; align-items: center; margin-top: 14px; color: var(--dim); font-size: .69rem; }
.scene-footer span { display: flex; align-items: center; gap: 7px; }
.scene-footer i { color: var(--scene-accent); }
kbd { padding: 1px 4px; border: 1px solid #434965; border-radius: 4px; font: inherit; color: var(--muted); }

@media (max-width: 760px) {
  .workbench { grid-template-columns: 1fr; }
  .stage { min-height: clamp(295px, 52svh, 495px); }
  .advanced { --workbench-height: clamp(295px, 52svh, 495px); }
}
@media (max-width: 520px) {
  .scene-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .scene-metrics div:last-child { grid-column: 1 / -1; }
}
</style>
