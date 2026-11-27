<script setup lang="ts">
import { Pause, Play, RotateCcw, Sparkles } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import type { Control, Settings } from '../experiments/catalog'

const props = defineProps<{
  controls: Control[]
  values: Settings
  paused: boolean
  disabled: boolean
  actionLabel?: string
  scrollable?: boolean
  entryId?: string
}>()
const emit = defineEmits<{
  update: [id: string, value: number]
  reset: []
  pause: []
  action: []
}>()

const { t, te } = useI18n()
const countFormat = new Intl.NumberFormat('en')

function label(control: Control) {
  const key = `entries.${props.entryId}.controls.${control.id}`
  return props.entryId && te(key) ? t(key) : control.label
}

function hint(control: Control) {
  const key = `entries.${props.entryId}.hints.${control.id}`
  return props.entryId && te(key) ? t(key) : control.kind === 'toggle' ? control.hint : undefined
}

function optionLabel(control: Extract<Control, { kind: 'select' }>, index: number) {
  const key = `entries.${props.entryId}.options.${control.id}.${index}`
  return props.entryId && te(key) ? t(key) : control.options[index]
}

function displayValue(control: Extract<Control, { kind: 'range' }>, value: number) {
  return (control.decimals === undefined ? countFormat.format(value) : value.toFixed(control.decimals)) + (control.suffix ?? '')
}

function change(event: Event, id: string) {
  const element = event.target
  if (element instanceof HTMLInputElement) {
    emit('update', id, element.type === 'checkbox' ? Number(element.checked) : element.valueAsNumber)
  } else if (element instanceof HTMLSelectElement) {
    emit('update', id, Number(element.value))
  }
}
</script>

<template>
  <aside class="control-panel" :class="{ 'control-panel--scroll': scrollable }" aria-labelledby="controls-title">
    <div class="panel-heading">
      <p class="eyebrow">{{ t('common.interfaceLive') }}</p>
      <h2 id="controls-title">{{ t('common.sceneControls') }}</h2>
    </div>
    <fieldset :disabled="disabled">
      <legend class="sr-only">{{ t('common.parameters') }}</legend>
      <div class="panel-body">
        <div class="control-list">
          <slot name="presets" />
          <div v-for="control in controls" :key="control.id" class="control" :class="{ inactive: control.available?.(values) === false }">
            <label :for="`input-${control.id}`" :class="{ 'toggle-label': control.kind === 'toggle' }">
              <span>{{ label(control) }}</span>
              <output v-if="control.kind === 'range'" class="mono" :for="`input-${control.id}`" aria-hidden="true">
                {{ displayValue(control, values[control.id]) }}
              </output>
              <input
                v-else-if="control.kind === 'toggle'"
                :id="`input-${control.id}`"
                type="checkbox"
                role="switch"
                :checked="Boolean(values[control.id])"
                :disabled="control.available?.(values) === false"
                :aria-describedby="hint(control) ? `hint-${control.id}` : undefined"
                @change="change($event, control.id)"
              />
            </label>
            <input
              v-if="control.kind === 'range'"
              :id="`input-${control.id}`"
              type="range"
              :min="control.min"
              :max="control.max"
              :step="control.step"
              :value="values[control.id]"
              :disabled="control.available?.(values) === false"
              :aria-valuetext="displayValue(control, values[control.id])"
              :style="{ '--fill': `${(values[control.id] - control.min) / (control.max - control.min) * 100}%` }"
              @input="change($event, control.id)"
            />
            <select
              v-else-if="control.kind === 'select'"
              :id="`input-${control.id}`"
              :value="values[control.id]"
              :disabled="control.available?.(values) === false"
              @change="change($event, control.id)"
            >
              <option v-for="(option, index) in control.options" :key="option" :value="index" :disabled="control.optionAvailable?.(index, values) === false">
                {{ optionLabel(control, index) }}
              </option>
            </select>
            <p v-else-if="hint(control)" :id="`hint-${control.id}`" class="hint">{{ hint(control) }}</p>
          </div>
        </div>
        <div class="panel-actions">
          <button type="button" class="button" @click="emit('pause')">
            <Play v-if="paused" :size="15" /><Pause v-else :size="15" /> {{ paused ? t('common.resume') : t('common.pause') }}
          </button>
          <button type="button" class="button" @click="emit('reset')"><RotateCcw :size="15" /> {{ t('common.reset') }}</button>
          <button v-if="actionLabel" type="button" class="button scene-action" @click="emit('action')">
            <Sparkles :size="15" /> {{ actionLabel }}
          </button>
          <slot name="actions" />
        </div>
      </div>
    </fieldset>
  </aside>
</template>

<style scoped>
.control-panel { min-width: 0; padding: 21px; border: 1px solid var(--line); border-radius: 12px; background: linear-gradient(155deg, #1b1e32c4, #111320f5); backdrop-filter: blur(12px); }
.panel-heading { padding-bottom: 15px; border-bottom: 1px solid var(--line); }
.panel-heading h2 { font-size: 1.29rem; letter-spacing: -.04em; }
.panel-heading p { font-size: .64rem; }
fieldset { display: grid; gap: 15px; min-width: 0; padding: 17px 0 0; margin: 0; border: 0; }
fieldset:disabled { opacity: .55; }
.panel-body { display: grid; gap: 15px; }
.control-list { display: grid; gap: 15px; min-height: 0; }
.control { display: grid; gap: 5px; }
.control.inactive { opacity: .55; }
.control label { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: .85rem; font-weight: 500; }
.control output { font-size: .73rem; color: var(--ice); }
.control select { width: 100%; min-height: 40px; padding: 5px 10px; border: 1px solid #3a405e; background: #121628; border-radius: 6px; font-size: .85rem; }
.control select:not(:disabled) { cursor: pointer; }
input[type='range'] { --range-color: var(--scene-accent, var(--ice)); width: 100%; height: 23px; margin: 0; appearance: none; background: transparent; }
input[type='range']:not(:disabled) { cursor: pointer; }
input[type='range']::-webkit-slider-runnable-track { height: 4px; border-radius: 6px; background: linear-gradient(90deg, var(--range-color) var(--fill), #414863 var(--fill)); }
input[type='range']::-webkit-slider-thumb { width: 13px; height: 13px; margin-top: -4.5px; appearance: none; border: 1px solid #ffffff77; border-radius: 50%; background: var(--range-color); }
input[type='range']::-moz-range-track { height: 4px; border-radius: 6px; background: #414863; }
input[type='range']::-moz-range-progress { height: 4px; border-radius: 6px; background: var(--range-color); }
input[type='range']::-moz-range-thumb { width: 11px; height: 11px; border: 1px solid #ffffff77; border-radius: 50%; background: var(--range-color); }
input[role='switch'] { appearance: none; flex: 0 0 auto; position: relative; width: 35px; height: 20px; margin: 3px 0; border: 1px solid #555c80; border-radius: 20px; background: #13172a; }
input[role='switch']::after { content: ''; position: absolute; top: 3px; left: 3px; width: 12px; height: 12px; border-radius: 50%; background: #aab3d4; transition: translate .18s; }
input[role='switch']:checked { border-color: #91bfef; background: #314e72; }
input[role='switch']:checked::after { translate: 15px; background: #def2ff; }
.toggle-label { min-height: 30px; }
.toggle-label:has(:enabled) { cursor: pointer; }
.hint { color: var(--dim); font-size: .74rem; line-height: 1.4; }
.panel-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding-top: 13px; border-top: 1px solid var(--line); }
.panel-actions .button { width: 100%; padding-inline: 8px; gap: 7px; }
.scene-action { grid-column: 1 / -1; }
@media (min-width: 761px) {
  .control-panel--scroll { display: grid; grid-template-rows: auto minmax(0, 1fr); height: var(--workbench-height); }
  .control-panel--scroll fieldset { display: block; position: relative; min-height: 0; padding: 0; }
  .control-panel--scroll .panel-body { position: absolute; inset: 15px 0 0; grid-template-rows: minmax(0, 1fr) auto; }
  .control-panel--scroll .control-list { overflow-y: auto; scrollbar-width: thin; padding: 4px 5px; margin-inline: -5px; align-content: start; }
}
</style>
