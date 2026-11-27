<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { RouterLink } from 'vue-router'

defineProps<{ page: 'technology' | 'about' }>()
</script>

<template>
  <section class="shell section-view">
    <div class="section-heading">
      <p class="eyebrow">{{ page === 'technology' ? 'Lab notes / Engine' : 'Lab notes / About' }}</p>
      <h1>{{ page === 'technology' ? 'Under the hood.' : 'Curiosity, rendered.' }}</h1>
      <p v-if="page === 'technology'">Native WebGPU, programmable WGSL shaders, and a browser that can talk directly to your graphics device.</p>
      <p v-else>WebGPU Lab is a collection of interactive studies in what a GPU can do. Take control of each scene and see how the system responds.</p>
    </div>
    <div v-if="page === 'technology'" class="notes">
      <article><p class="eyebrow">01 / Compute</p><h2>Parallel simulation</h2><p>Compute shaders keep the state of each simulation on the GPU. Only control values travel from the CPU each frame.</p></article>
      <article><p class="eyebrow">02 / Render</p><h2>Drawn in real time</h2><p>Render pipelines read that state directly, producing a new image as you interact with the scene.</p></article>
      <article><p class="eyebrow">03 / Support</p><h2>Check the device</h2><p>Use a browser with WebGPU enabled, on HTTPS or localhost. The lab checks for an adapter and device instead of assuming support from the browser name.</p></article>
      <article><p class="eyebrow">04 / Geospatial</p><h2>Real data, visible gaps</h2><p>Study 10 uses OpenStreetMap via OpenFreeMap, DataV district polygons converted from GCJ-02 to WGS84, and a real DEM. Missing building names and POI contact fields are labelled instead of invented.</p></article>
    </div>
    <RouterLink class="button button--solid" to="/experiments">Browse experiments <ArrowUpRight :size="16" /></RouterLink>
  </section>
</template>

<style scoped>
.notes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 30px; }
.notes article { display: grid; align-content: start; gap: 9px; padding: clamp(17px, 3vw, 30px); border: 1px solid var(--line); border-radius: 12px; background: linear-gradient(135deg, #171929, #111321); }
.notes h2 { font-size: 1.25rem; font-weight: 600; }
.notes p:last-child { color: var(--muted); font-size: .9rem; }
@media (max-width: 980px) { .notes { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 700px) { .notes { grid-template-columns: 1fr; } }
</style>
