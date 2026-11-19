<script setup lang="ts">
import ExperimentCard from '../components/ExperimentCard.vue'
import { experimentRange, experiments } from '../experiments/catalog'
</script>

<template>
  <section class="shell section-view catalog">
    <div class="section-heading">
      <p class="eyebrow">{{ experimentRange }} / Experiment index</p>
      <h1>Experiments.</h1>
      <p>Hands-on studies in simulation, materials, light, and procedural worlds.</p>
    </div>
    <div class="catalog-strip mono">
      <span>{{ String(experiments.length).padStart(2, '0') }} STUDIES</span>
      <span>NATIVE WEBGPU / WGSL</span>
    </div>
    <div class="catalog-grid">
      <ExperimentCard v-for="entry in experiments" :key="entry.id" :entry="entry" />
    </div>
  </section>
</template>

<style scoped>
.catalog-strip { display: flex; justify-content: space-between; padding-block: 10px; margin-bottom: 12px; border-top: 1px solid var(--line); color: var(--dim); font-size: .68rem; letter-spacing: .08em; }
.catalog-strip span:first-child { color: var(--ice); }
.catalog-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
@media (max-width: 960px) { .catalog-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .catalog-grid { grid-template-columns: 1fr; } }
</style>
