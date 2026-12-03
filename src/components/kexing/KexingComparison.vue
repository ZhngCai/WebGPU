<script setup lang="ts">
import { Camera, Download } from '@lucide/vue'
import { useObjectUrl } from '@vueuse/core'
import { computed, reactive, shallowRef, useTemplateRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { evidenceCopy } from '../../experiments/kexing/evidenceCopy'
import type { PhotoOverlay, PhotoTarget } from '../../experiments/kexing/evidenceCopy'
import type { ViewStatus } from '../../experiments/kexing/scene'

const props = defineProps<{ target?: PhotoTarget; viewer?: ViewStatus; canOverlay: boolean }>()
const emit = defineEmits<{ overlay: [value?: PhotoOverlay]; compared: [value: boolean] }>()
const { locale } = useI18n()
const text = computed(() => locale.value === 'zh' ? evidenceCopy.zh : evidenceCopy.en)
const input = useTemplateRef<HTMLInputElement>('imageFile')
const selected = shallowRef<PhotoTarget>()
const file = shallowRef<File>()
const url = useObjectUrl(file)
const loaded = shallowRef(false)
const error = shallowRef(false)
const consent = shallowRef(false)
const overlay = shallowRef(false)
const pose = shallowRef<Pick<ViewStatus, 'camera' | 'bearing' | 'pitch'>>()
const meta = reactive({ type: 'exterior', date: '', place: '', notes: '' })
const align = reactive({ opacity: .55, scale: 1, x: 0, y: 0 })
const controls = [
  ['opacity', 'opacity', 0, 1, .01], ['scale', 'zoom', .3, 2.6, .01],
  ['x', 'x', -70, 70, .5], ['y', 'y', -70, 70, .5],
] as const
const matches = computed(() => !!selected.value && selected.value.buildingId === props.target?.buildingId &&
  selected.value.version === props.target?.version && selected.value.floorId === props.target?.floorId)
const active = computed(() => matches.value && props.canOverlay && consent.value && loaded.value)

watchEffect(() => {
  emit('overlay', active.value && overlay.value && url.value ? { url: url.value, ...align } : undefined)
  emit('compared', matches.value && loaded.value && consent.value && !!meta.notes.trim())
})

function clearPhoto() {
  file.value = selected.value = pose.value = undefined
  loaded.value = overlay.value = error.value = false
  if (input.value) input.value.value = ''
  Object.assign(meta, { type: 'exterior', date: '', place: '', notes: '' })
  Object.assign(align, { opacity: .55, scale: 1, x: 0, y: 0 })
}

function chooseFile() {
  const selectedFile = input.value?.files?.[0]
  if (!selectedFile) return
  clearPhoto()
  if (!props.target || !consent.value) return
  if (selectedFile.size > 25 * 1024 ** 2 || !['image/jpeg', 'image/png', 'image/webp'].includes(selectedFile.type)) {
    error.value = true
    return
  }
  selected.value = { ...props.target }
  file.value = selectedFile
}

function attachPose() {
  if (!active.value || !props.viewer) return
  const { camera, bearing, pitch } = props.viewer
  pose.value = { camera, bearing, pitch }
}

function exportNote() {
  if (!selected.value || !loaded.value || !consent.value) return
  const data = { schema: 1, mode: 'manual-visual-only', target: selected.value, ...meta, alignment: { ...align },
    viewerPose: pose.value, axes: 'local metres, X east / Y up / Z south', recordedAt: new Date().toISOString() }
  const link = document.createElement('a')
  const download = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  link.href = download
  link.download = 'kexing-visual-comparison.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(download), 1000)
}
</script>

<template>
  <details class="compare">
    <summary><Camera :size="21" /><span><strong>{{ text.photoTitle }}</strong><small>{{ text.photoIntro }}</small></span></summary>
    <div class="compare-body">
      <p v-if="!target">{{ text.photoMissing }}</p>
      <label><input v-model="consent" type="checkbox" @change="!consent && clearPhoto()" /> {{ text.photoConsent }}</label>
      <label>{{ text.photoFile }} <input ref="imageFile" type="file" accept="image/jpeg,image/png,image/webp"
        :disabled="!target || !consent" @change="chooseFile" /></label>
      <p v-if="error" role="status" class="warning">{{ text.photoError }}</p>
      <div v-if="url && selected && consent" class="comparison-grid">
        <figure>
          <img :src="url" :alt="text.photoTitle" @load="loaded = true" @error="clearPhoto(); error = true" />
          <figcaption>{{ selected.buildingName }}<template v-if="selected.floorId"> / {{ selected.floorName ?? selected.floorId }}</template>
            <template v-if="selected.version"> · {{ selected.version }}</template></figcaption>
        </figure>
        <div class="compare-form">
          <label>{{ text.photoType }}
            <select v-model="meta.type"><option v-for="(label, key) in text.photoTypes" :key="key" :value="key">{{ label }}</option></select>
          </label>
          <p v-if="meta.type === 'panorama'">{{ text.photoPanorama }}</p>
          <label>{{ text.photoDate }} <input v-model="meta.date" type="date" /></label>
          <label>{{ text.photoPlace }} <input v-model.trim="meta.place" maxlength="300" type="text" /></label>
          <label>{{ text.photoNotes }} <textarea v-model.trim="meta.notes" maxlength="3000" rows="3"></textarea></label>
          <label><input v-model="overlay" type="checkbox" :disabled="!active" /> {{ text.photoOverlay }}</label>
          <p v-if="!active">{{ text.photoNoOverlay }}</p>
          <template v-else-if="overlay">
            <p>{{ text.visualOnly }}</p>
            <label v-for="[key, label, min, max, step] in controls" :key="key" class="photo-control">
              {{ text[label] }} <input v-model.number="align[key]" type="range" :min="min" :max="max" :step="step" />
              <output class="mono">{{ align[key] }}</output>
            </label>
          </template>
          <div class="photo-actions">
            <button type="button" :disabled="!active" @click="attachPose">{{ text.pose }}</button>
            <button type="button" :disabled="!loaded" @click="exportNote"><Download :size="14" />{{ text.export }}</button>
            <button type="button" @click="clearPhoto">{{ text.clear }}</button>
          </div>
          <p v-if="pose" role="status">{{ text.recorded }}</p>
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.compare { margin: 10px auto 0; max-width: 1680px; background: var(--kx-panel); border: 1px solid var(--kx-line); border-radius: 12px; }
.compare > summary { display: flex; align-items: center; gap: 12px; padding: 14px 16px; cursor: pointer; }
.compare > summary svg { color: var(--kx-accent); }
.compare strong, .compare small { display: block; }
.compare-body { display: grid; gap: 9px; border-top: 1px solid var(--kx-line); padding: 15px clamp(12px, 2vw, 20px); }
.compare small, .compare p, .compare figcaption { color: var(--kx-muted); font-size: .8rem; }
.compare p.warning { color: var(--kx-warn); }
.comparison-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 14px; }
.compare figure { margin: 0; padding: 9px; display: grid; gap: 7px; border: 1px solid var(--kx-line); background: var(--kx-bg); border-radius: 7px; }
.compare img { display: block; width: 100%; max-height: 340px; object-fit: contain; }
.compare label { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-width: 0; font-size: .84rem; }
.compare-form { display: grid; gap: 8px; }
.compare input, .compare textarea, .compare select { accent-color: var(--kx-accent); max-width: 100%; }
.compare input[type="text"], .compare textarea, .compare select, .compare input[type="date"] {
  border: 1px solid var(--kx-line); background: var(--kx-bg); color: inherit; padding: 5px 7px; border-radius: 5px;
}
.compare textarea { width: 100%; }
.photo-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.photo-actions button { display: inline-flex; gap: 4px; align-items: center; border: 1px solid var(--kx-line); padding: 6px 8px; border-radius: 6px; font-size: .78rem; }
.photo-actions button:disabled { opacity: .5; }
@media (max-width: 720px) { .comparison-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
