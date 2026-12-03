<script setup lang="ts">
import { ArrowUpRight, ClipboardCheck, Database } from '@lucide/vue'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import evidence from '../../experiments/kexing/evidence.json'
import { evidenceCopy } from '../../experiments/kexing/evidenceCopy'
import { countKeys, loadQuality, metricKeys, scanMetrics } from '../../experiments/kexing/models'
import type { ModelManifest, QualityReport } from '../../experiments/kexing/models'

const props = defineProps<{
  model?: ModelManifest
  scope?: string
  selection: string
  demo: boolean
  snapshot: string
  photoCompared: boolean
}>()
const { locale } = useI18n()
const language = computed(() => locale.value === 'zh' ? 'zh' : 'en')
const text = computed(() => evidenceCopy[language.value])
const expanded = shallowRef(false)
const audit = useTemplateRef<HTMLDetailsElement>('audit')
const showQuality = shallowRef(false)
const report = shallowRef<QualityReport>()
const loadState = shallowRef<'idle' | 'loading' | 'failed'>('idle')
const wholeBuilding = shallowRef(false)
const scopeId = computed(() => wholeBuilding.value ? 'building' : props.scope ?? 'building')
const quality = computed(() => report.value?.scopes[scopeId.value])
const rows = computed(() => report.value?.measurements.filter(item => item.scope === scopeId.value) ?? [])
const scan = computed(() => report.value?.scan?.scope === scopeId.value ? report.value.scan : undefined)
const stateLabel = (state: string) => Object.hasOwn(text.value.status, state) ?
  text.value.status[state as keyof typeof text.value.status] : state
const display = (value: number | null | undefined) => value == null ? '—' :
  value.toLocaleString(locale.value, { maximumSignificantDigits: 7 })

watch([() => props.model, showQuality, expanded], async ([model, qualityTab, open], _, onCleanup) => {
  if (!model || report.value?.version !== model.version || report.value.buildingId !== model.buildingId ||
      report.value.sourceSha256 !== model.source.sha256) report.value = undefined
  if (!model || !qualityTab || !open || report.value) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  loadState.value = 'loading'
  try {
    const result = await loadQuality(model, controller.signal)
    if (!controller.signal.aborted) {
      report.value = result
      loadState.value = 'idle'
    }
  } catch {
    if (!controller.signal.aborted) loadState.value = 'failed'
  }
})

</script>

<template>
  <details ref="audit" :open="expanded || undefined" class="audit" @toggle="expanded = audit?.open ?? false">
    <summary>
      <span class="audit-icon"><ClipboardCheck :size="21" /></span>
      <span><strong>{{ text.title }}</strong><small>{{ text.description }}</small></span>
      <span class="audit-stamp mono">03 / {{ evidence.reviewed }}</span>
    </summary>
    <div class="audit-body">
      <nav class="audit-tabs" :aria-label="text.title">
        <button type="button" :aria-pressed="!showQuality" @click="showQuality = false"><Database :size="15" />{{ text.inventory }}</button>
        <button type="button" :aria-pressed="showQuality" @click="showQuality = true"><ClipboardCheck :size="15" />{{ text.quality }}</button>
      </nav>
      <section v-if="!showQuality" :aria-label="text.inventory">
        <ul class="source-grid">
          <li v-for="source in evidence.sources" :key="source.id" class="source-card" :data-state="source.state">
            <span class="source-state mono">{{ stateLabel(source.state) }}</span>
            <h3><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title[language] }} <ArrowUpRight :size="13" /></a></h3>
            <p>{{ source.note[language] }}</p>
            <small class="mono">{{ source.format }} / {{ source.license ?? text.noLicence }}</small>
          </li>
        </ul>
        <div class="needed">
          <strong>{{ text.missing }}</strong>
          <ul><li v-for="item in evidence.missing" :key="item.en">{{ item[language] }}</li></ul>
        </div>
      </section>
      <section v-else :aria-label="text.quality" class="quality">
        <div class="quality-head">
          <div><p class="source-state mono">{{ text.scope }} / {{ model?.version ?? snapshot }}</p><h3>{{ wholeBuilding && model ? text.building : selection }}</h3></div>
          <span class="quality-state">{{ model ? text.kind[model.source.kind] : demo ? text.demo : text.mapped }}</span>
        </div>
        <label v-if="model && scope" class="building-review"><input v-model="wholeBuilding" type="checkbox" /> {{ text.building }}</label>
        <p>{{ text.qualityExplain }}</p>
        <p v-if="!model && !demo">{{ text.noModel }}</p>
        <p v-else-if="model && loadState === 'failed'" role="status">{{ text.badReport }}</p>
        <dl class="quality-grid">
          <div v-for="key in countKeys" :key="key"><dt>{{ text[key] }}</dt><dd>{{ display(quality?.counts[key]) }}</dd></div>
          <div><dt>{{ text.photoStatus }}</dt><dd>{{ photoCompared ? text.manualPhoto : text.unverified }}</dd></div>
        </dl>
        <dl v-if="quality && Object.keys(quality.metrics).length" class="quality-grid">
          <template v-for="key in metricKeys" :key="key">
            <div v-if="quality.metrics[key] !== undefined"><dt>{{ text[key] }}</dt><dd>{{ display(quality.metrics[key]) }}{{ key === 'storeyCount' ? '' : ' m' }}</dd></div>
          </template>
        </dl>
        <details v-if="model && report" class="coordinate-note">
          <summary>{{ text.coordinates }} · {{ text.licence }}</summary>
          <p><a :href="model.source.url" target="_blank" rel="noopener noreferrer">{{ model.source.name }}</a> ·
            <a :href="model.source.licenseUrl" target="_blank" rel="noopener noreferrer">{{ model.source.license }}</a> · {{ model.updated }}</p>
          <p>{{ text.sourceUnit }}: {{ report.coordinates.sourceToMetre }} · {{ report.coordinates.sourceAxes }} → {{ report.coordinates.renderAxes }}</p>
          <p>{{ text.registration }}: {{ model.sourceOrigin.join(', ') }} m / {{ model.yaw }}° / {{ model.datum }} m · WGS84 {{ model.anchor.join(', ') }}</p>
          <p>{{ text.buildingCount }}: {{ display(report.buildingCount) }} · {{ text.sourceMaterialsCount }}: {{ display(report.sourceMaterialCount) }} ·
            {{ text.sourceTextureFiles }}: {{ display(report.sourceTextureCount) }} · {{ text.textureFiles }}: {{ display(report.renderTextureCount) }}</p>
        </details>
        <h4>{{ text.comparison }}</h4>
        <p v-if="!rows.length">{{ text.unverified }} · {{ text.unsure }}</p>
        <ul v-else class="source-grid">
          <li v-for="row in rows" :key="row.metric" class="source-card">
            <strong>{{ text[row.metric] }}</strong>
            <p>{{ text.modelValue }} {{ display(row.model) }}{{ row.model !== null && row.unit !== 'count' ? ' m' : '' }} /
              {{ text.observed }} {{ display(row.value) }}{{ row.unit === 'count' ? '' : ` ${row.unit}` }}</p>
            <p v-if="row.status === 'compared'">{{ text.error }}: {{ display(row.absoluteError) }}{{ row.unit === 'count' ? '' : ' m' }} /
              {{ row.relativeError === null ? '—' : `${display(row.relativeError * 100)}%` }}</p>
            <p v-else>{{ text.unverified }}<span v-if="row.reference === 'reference-only'"> · {{ text.reference }}</span></p>
            <small><a v-if="row.url" :href="row.url" target="_blank" rel="noopener noreferrer">{{ row.source }}</a><template v-else>{{ row.source }}</template>
              · {{ row.date }} · {{ row.method }}</small>
          </li>
        </ul>
        <template v-if="scan">
          <h4>{{ text.scan }}</h4>
          <p>{{ scan.source }} · {{ scan.date }} · {{ scan.license }} · {{ scan.method }}</p>
          <p>{{ text.scanNote }}</p>
          <dl class="quality-grid">
            <div><dt>{{ text.scanSamples }}</dt><dd>{{ display(scan.points) }} / {{ display(scan.checkPoints) }}</dd></div>
            <div v-for="key in scanMetrics" :key="key"><dt>{{ text[key] }}</dt><dd>{{ display(scan[key]) }} m</dd></div>
          </dl>
        </template>
      </section>
    </div>
  </details>
</template>

<style scoped>
.audit { margin: 18px auto 0; max-width: 1680px; background: var(--kx-panel); border: 1px solid var(--kx-line); border-radius: 12px; }
.audit > summary { display: flex; gap: 12px; align-items: center; padding: 14px 16px; cursor: pointer; }
.audit-icon { color: var(--kx-accent); }
.audit strong, .audit small { display: block; }
.audit small, .quality p, .source-card p { color: var(--kx-muted); font-size: .8rem; }
.audit-stamp { margin-inline-start: auto; white-space: nowrap; color: var(--kx-muted); font-size: .68rem; }
.audit-body { border-top: 1px solid var(--kx-line); padding: 15px clamp(12px, 2vw, 20px) 20px; }
.audit-tabs { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 14px; }
.audit-tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border: 1px solid var(--kx-line); border-radius: 7px; }
.audit-tabs button[aria-pressed="true"] { background: var(--kx-accent); color: var(--kx-bg); border-color: var(--kx-accent); }
.source-grid, .quality-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.source-card, .quality-grid > div { padding: 11px 12px; border: 1px solid var(--kx-line); background: var(--kx-bg); border-radius: 7px; }
.source-state { color: var(--kx-accent); font-size: .7rem; }
.source-card[data-state="manual"] .source-state, .quality-state { color: var(--kx-warn); }
.source-card h3, .quality h3 { margin: 3px 0 5px; font-size: .96rem; }
.source-card p, .coordinate-note p { margin-bottom: 5px; }
.source-card a, .coordinate-note a { color: var(--kx-accent); }
.source-card a:hover, .coordinate-note a:hover { text-decoration: underline; }
.needed { margin-top: 13px; color: var(--kx-muted); font-size: .8rem; }
.needed ul { padding-inline-start: 17px; margin: 4px 0 0; }
.quality-head { display: flex; justify-content: space-between; align-items: start; gap: 10px; }
.quality-state { padding: 5px 9px; border: 1px solid var(--kx-line); border-radius: 5px; font-size: .72rem; }
.quality-grid { margin-block: 10px; }
.quality-grid dt { color: var(--kx-muted); font-size: .75rem; }
.quality-grid dd { margin: 4px 0 0; font-size: .9rem; }
.quality h4 { margin: 12px 0 4px; }
.building-review { display: inline-flex; gap: 6px; align-items: center; color: var(--kx-accent); font-size: .8rem; }
.coordinate-note summary { cursor: pointer; color: var(--kx-accent); font-size: .8rem; }
@media (max-width: 560px) { .audit-stamp { display: none; } }
</style>
