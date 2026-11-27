<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { ExperimentEntry } from '../experiments/catalog'

const props = defineProps<{ entry: ExperimentEntry }>()
const { t, te } = useI18n()
const title = computed(() => te(`entries.${props.entry.id}.title`) ? t(`entries.${props.entry.id}.title`) : props.entry.title)
const category = computed(() => te(`entries.${props.entry.id}.category`) ? t(`entries.${props.entry.id}.category`) : props.entry.category)
const description = computed(() => te(`entries.${props.entry.id}.description`) ? t(`entries.${props.entry.id}.description`) : props.entry.description)
</script>

<template>
  <RouterLink class="experiment-card" :to="{ name: entry.id }" :style="{ '--card-accent': entry.accent }">
    <div class="card-figure" aria-hidden="true">
      <span class="card-number mono">{{ entry.number }} / STUDY</span>
      <component :is="entry.icon" :size="72" :stroke-width="1" class="figure-icon" />
      <span class="figure-cross"></span>
    </div>
    <div class="card-body">
      <div class="card-eyebrow eyebrow"><span class="category-dot"></span> {{ category }}</div>
      <h2>{{ title }}</h2>
      <p>{{ description }}</p>
      <span class="card-link">{{ $t('common.openExperiment') }} <ArrowUpRight :size="17" /></span>
    </div>
  </RouterLink>
</template>

<style scoped>
.experiment-card {
  display: grid;
  grid-template-rows: auto 1fr;
  overflow: hidden;
  border: 1px solid #30344c;
  border-radius: 12px;
  background: #121523cf;
  transition: transform .25s ease, border-color .25s, box-shadow .25s;
}
.card-figure {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 144px;
  isolation: isolate;
  border-bottom: 1px solid var(--line);
  color: var(--card-accent);
  background:
    linear-gradient(#868ec015 1px, transparent 1px) center / 24px 24px,
    linear-gradient(90deg, #868ec015 1px, transparent 1px) center / 24px 24px,
    radial-gradient(ellipse, color-mix(in srgb, var(--card-accent) 17%, #101222), #0d101e 78%);
}
.card-figure::before { content: ''; position: absolute; width: 110px; aspect-ratio: 1; border: 1px dashed color-mix(in srgb, var(--card-accent) 36%, transparent); border-radius: 50%; }
.card-number { position: absolute; inset: 13px auto auto 15px; font-size: .65rem; letter-spacing: .09em; }
.figure-icon { filter: drop-shadow(0 0 11px color-mix(in srgb, var(--card-accent) 44%, transparent)); }
.figure-cross { position: absolute; inset: auto 15px 13px auto; width: 11px; height: 11px; opacity: .6; background: linear-gradient(currentColor, currentColor) center / 1px 11px no-repeat, linear-gradient(currentColor, currentColor) center / 11px 1px no-repeat; }
.card-body { display: grid; grid-template-rows: auto auto 1fr auto; gap: 9px; padding: 21px; }
.card-eyebrow { display: flex; align-items: center; gap: 8px; color: var(--card-accent); font-size: .64rem; }
.category-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.card-body h2 { font-size: clamp(1.22rem, 2.2vw, 1.52rem); line-height: 1.15; letter-spacing: -.04em; }
.card-body p { color: var(--muted); font-size: .9rem; }
.card-link { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; color: var(--text); font-size: .82rem; font-weight: 600; }
.card-link svg { color: var(--card-accent); }

@media (hover: hover) {
  .experiment-card:hover { transform: perspective(800px) translateY(-5px) rotateX(3deg) rotateY(-2deg); border-color: color-mix(in srgb, var(--card-accent) 55%, #30344c); box-shadow: 0 9px 38px color-mix(in srgb, var(--card-accent) 12%, transparent); }
}
</style>
