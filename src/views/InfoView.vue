<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()

defineProps<{ page: 'technology' | 'about' }>()
</script>

<template>
  <section class="shell section-view">
    <div class="section-heading">
      <p class="eyebrow">{{ page === 'technology' ? t('info.technologyEyebrow') : t('info.aboutEyebrow') }}</p>
      <h1>{{ page === 'technology' ? t('info.technologyTitle') : t('info.aboutTitle') }}</h1>
      <p v-if="page === 'technology'">{{ t('info.technologyIntro') }}</p>
      <p v-else>{{ t('info.aboutIntro') }}</p>
    </div>
    <div v-if="page === 'technology'" class="notes">
      <article><p class="eyebrow">01 / {{ t('info.compute') }}</p><h2>{{ t('info.computeTitle') }}</h2><p>{{ t('info.computeText') }}</p></article>
      <article><p class="eyebrow">02 / {{ t('info.render') }}</p><h2>{{ t('info.renderTitle') }}</h2><p>{{ t('info.renderText') }}</p></article>
      <article><p class="eyebrow">03 / {{ t('info.support') }}</p><h2>{{ t('info.supportTitle') }}</h2><p>{{ t('info.supportText') }}</p></article>
      <article><p class="eyebrow">04 / {{ t('info.geo') }}</p><h2>{{ t('info.geoTitle') }}</h2><p>{{ t('info.geoText') }}</p></article>
    </div>
    <RouterLink class="button button--solid" to="/experiments">{{ t('info.browse') }} <ArrowUpRight :size="16" /></RouterLink>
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
