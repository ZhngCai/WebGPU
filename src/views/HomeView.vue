<script setup lang="ts">
import { ArrowDown, ArrowRight, ArrowUpRight, Crosshair, Mouse } from '@lucide/vue'
import { useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import ExperimentCard from '../components/ExperimentCard.vue'
import GpuNotice from '../components/GpuNotice.vue'
import { useGpuScene } from '../composables/useGpuScene'
import { advancedStudies, experimentRange } from '../experiments/catalog'
import { createParticles } from '../experiments/particles/particleScene'

const surface = useTemplateRef<HTMLCanvasElement>('surface')
const { state, detail, start, updatePointer } = useGpuScene(surface, createParticles, { decorative: true })
</script>

<template>
  <div>
    <section class="hero">
      <div class="hero-grid shell">
        <div class="hero-copy">
          <p class="eyebrow tag"><span></span> {{ $t('home.tagline') }}</p>
          <h1>EXPLORE<br />THE POWER<br /><em>OF GPU.</em></h1>
          <p class="hero-intro">Real-time Graphics <span>/</span> GPU Computing <span>/</span><br /> {{ $t('home.intro') }}</p>
          <div class="hero-actions">
            <RouterLink class="button button--solid launch" to="/experiments">
              {{ $t('home.enter') }} <ArrowUpRight :size="17" />
            </RouterLink>
            <RouterLink class="text-link" to="/technology">{{ $t('home.behind') }} <ArrowRight :size="15" /></RouterLink>
          </div>
        </div>

        <div
          class="viewport"
          @pointermove="surface && updatePointer($event, surface.getBoundingClientRect(), 'move')"
          @pointerleave="surface && updatePointer($event, surface.getBoundingClientRect(), 'leave')"
        >
          <div class="viewport-grid"></div>
          <canvas ref="surface" aria-hidden="true" :data-gpu-state="state"></canvas>
          <div class="view-header mono" aria-hidden="true">
            <span class="view-index"><Crosshair :size="13" /> {{ $t('home.fieldStudy') }}</span>
            <span v-if="state === 'ready'" class="live"><i></i> {{ $t('home.live') }}</span>
          </div>
          <span class="axis axis--x"></span><span class="axis axis--y"></span>
          <div v-if="state !== 'ready'" class="hero-notice">
            <GpuNotice :state="state" :detail="detail" @retry="start" />
          </div>
          <div class="view-footer mono">
            <span>{{ $t('home.fig') }}</span>
            <span v-if="state === 'ready'" class="mouse-hint"><Mouse :size="13" /> {{ $t('home.move') }}</span>
          </div>
        </div>
      </div>
      <div class="hero-foot shell mono">
        <span><span class="foot-index">00 /</span> {{ $t('home.lab') }}</span>
        <RouterLink to="/experiments">{{ experimentRange }} {{ $t('home.index') }} <ArrowDown :size="14" /></RouterLink>
        <span>{{ $t('home.realtime') }} <i></i></span>
      </div>
    </section>
    <section class="shell advanced-studies" aria-labelledby="advanced-title">
      <header class="advanced-title">
        <div>
          <p class="eyebrow">{{ $t('home.advancedEyebrow') }}</p>
          <h2 id="advanced-title">{{ $t('home.advancedTitle') }}</h2>
        </div>
        <RouterLink class="text-link" :to="{ name: 'experiments' }">{{ $t('home.viewAll') }} <ArrowUpRight :size="16" /></RouterLink>
      </header>
      <div class="advanced-grid">
        <ExperimentCard v-for="entry in advancedStudies" :key="entry.id" :entry="entry" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  align-content: center;
  min-height: calc(100svh - var(--header-size));
  padding-top: clamp(35px, 6vh, 84px);
  background: radial-gradient(ellipse at 82% 34%, #17152c, transparent 61%), linear-gradient(145deg, #0d0f1c, var(--bg) 52%);
}

.hero-grid { display: grid; grid-template-columns: 1fr 1.14fr; gap: clamp(14px, 2.3vw, 38px); align-items: center; }
.advanced-studies { padding-block: clamp(42px, 6vw, 92px); }
.advanced-title { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 14px 24px; margin-bottom: 22px; }
.advanced-title h2 { font-size: clamp(1.95rem, 4.4vw, 4.2rem); letter-spacing: -.065em; line-height: 1.1; }
.advanced-title .text-link { padding-bottom: 4px; }
.advanced-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 1240px) { .advanced-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 880px) { .advanced-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .advanced-grid { grid-template-columns: 1fr; } }
.hero-copy { z-index: 1; animation: arrive .65s ease-out both; }
.tag { display: flex; align-items: center; gap: 13px; margin-bottom: clamp(20px, 4vh, 38px); }
.tag span { width: 21px; height: 1px; background: #869cf7; }
h1 { font-size: clamp(2.5rem, 7.1vw, 7.65rem); font-weight: 700; letter-spacing: -.085em; line-height: .91; white-space: nowrap; }
h1 em { font-style: normal; color: #c4c9fe; background: linear-gradient(100deg, #e2e4ff 3%, #adb5f6 68%, #a7d8fb); background-clip: text; -webkit-text-fill-color: transparent; }
.hero-intro { margin-top: clamp(19px, 3.6vh, 34px); font-size: clamp(1rem, 1.35vw, 1.22rem); line-height: 1.6; color: var(--muted); }
.hero-intro span { margin-inline: 3px; color: #939af0; }
.hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 13px 23px; margin-top: clamp(19px, 4.1vh, 37px); }
.launch { min-height: 50px; padding-inline: 18px; gap: 22px; }
.text-link { display: inline-flex; gap: 7px; align-items: center; padding-block: 10px; color: var(--muted); font-size: .84rem; }
.text-link:hover { color: var(--text); }

.viewport {
  display: grid;
  position: relative;
  isolation: isolate;
  width: 100%;
  aspect-ratio: 1.15;
  min-height: 365px;
  min-width: 0;
  overflow: hidden;
  border: 1px solid #323552;
  border-radius: 13px;
  background: radial-gradient(ellipse at 44% 52%, #25244b8a, transparent 67%), #0b0d19;
  box-shadow: 0 30px 95px #05050f8a;
  animation: arrive .7s .07s ease-out both;
}

.viewport-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: linear-gradient(#a9a8ff12 1px, transparent 1px), linear-gradient(90deg, #a9a8ff12 1px, transparent 1px);
  background-position: center;
  background-size: 39px 39px;
  mask-image: radial-gradient(ellipse, #000 10%, #0007 87%);
}

.viewport canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.axis { position: absolute; opacity: .55; pointer-events: none; }
.axis--x { inset: 50% 8% auto; height: 1px; background: repeating-linear-gradient(90deg, #9b9ed185 0 3px, transparent 3px 7px); }
.axis--y { inset: 12% auto 12% 50%; width: 1px; background: repeating-linear-gradient(#9b9ed185 0 3px, transparent 3px 7px); }
.view-header, .view-footer { position: absolute; inset: 16px 18px auto; display: flex; justify-content: space-between; align-items: center; gap: 8px; pointer-events: none; color: var(--dim); font-size: clamp(.55rem, 1.05vw, .68rem); letter-spacing: .035em; }
.view-header span, .mouse-hint, .hero-foot a { display: inline-flex; align-items: center; gap: 7px; }
.view-index { color: var(--ice); }
.view-header .live { gap: 7px; padding: 4px 7px; border: 1px solid #52828955; border-radius: 4px; background: #0a2024aa; color: #b0ebdf; }
.live i { width: 5px; height: 5px; background: #87e4d2; box-shadow: 0 0 8px #7ee8d0aa; border-radius: 50%; }
.view-footer { inset: auto 18px 16px; }
.view-footer strong { color: #b9c0df; font-weight: 500; }
.hero-notice { z-index: 1; display: grid; place-items: center; margin: 44px 17px; }

.hero-foot { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 7px; margin-top: clamp(30px, 6vh, 73px); padding-block: 18px; border-top: 1px solid var(--line); color: var(--dim); font-size: .67rem; letter-spacing: .08em; }
.hero-foot > span:last-child { text-align: right; }
.hero-foot a:hover, .foot-index { color: var(--ice); }
.hero-foot i { display: inline-block; width: 3px; height: 3px; border-radius: 50%; vertical-align: middle; background: currentColor; margin-inline: 4px; }

@keyframes arrive { from { opacity: 0; transform: translateY(10px); } }

@media (max-width: 800px) {
  .hero-grid { grid-template-columns: minmax(0, 1fr); gap: 32px; }
  h1 { font-size: clamp(2.9rem, 12vw, 6.7rem); }
  .hero-intro br { display: none; }
  .viewport { min-height: 290px; aspect-ratio: 1.47; }
}

@media (max-width: 440px) {
  .hero-foot { grid-template-columns: 1fr auto; }
  .hero-foot > span:last-child { display: none; }
  .view-header { inset-inline: 10px; }
  .view-footer { inset-inline: 10px; }
  .mouse-hint { display: none; }
}
</style>
