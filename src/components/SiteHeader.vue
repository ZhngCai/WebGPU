<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute } from 'vue-router'
import { setLocale } from '../i18n'

const route = useRoute()
const { t, locale } = useI18n()
const links = computed(() => [
  { label: t('nav.home'), to: '/' },
  { label: t('nav.experiments'), to: '/experiments' },
  { label: t('nav.technology'), to: '/technology' },
  { label: t('nav.about'), to: '/about' },
])
</script>

<template>
  <header class="site-header">
    <div class="site-bar shell">
      <RouterLink class="wordmark" to="/" :aria-label="`WebGPU Lab ${t('nav.home')}`">
        <svg viewBox="0 0 36 36" width="36" height="36" fill="none" aria-hidden="true">
          <rect x=".5" y=".5" width="35" height="35" rx="9" stroke="currentColor" stroke-opacity=".35" />
          <ellipse cx="18" cy="18" rx="11" ry="5.6" stroke="currentColor" transform="rotate(-40 18 18)" />
          <ellipse cx="18" cy="18" rx="11" ry="5.6" stroke="currentColor" stroke-opacity=".55" transform="rotate(40 18 18)" />
          <circle cx="18" cy="18" r="2" fill="currentColor" />
        </svg>
        <span>WEBGPU <span class="wordmark-lab">LAB</span></span>
      </RouterLink>
      <nav :aria-label="t('nav.primary')">
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          :class="{ selected: route.path === link.to || route.path.startsWith(`${link.to}/`) }"
        >
          {{ link.label }}
        </RouterLink>
      </nav>
      <div class="header-actions">
        <div class="locale-switch mono" role="group" :aria-label="t('nav.language')">
          <button type="button" :class="{ active: locale === 'en' }" @click="setLocale('en')">EN</button>
          <button type="button" :class="{ active: locale === 'zh' }" @click="setLocale('zh')">中文</button>
        </div>
        <RouterLink class="header-spec mono" to="/technology" :aria-label="t('nav.spec')">
          WEBGPU / WGSL <ArrowUpRight :size="13" />
        </RouterLink>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: relative;
  z-index: 1;
  border-bottom: 1px solid var(--line);
  background: #0b0d17;
}

.site-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: var(--header-size);
  gap: 24px;
}

.wordmark, .header-spec, nav, .header-actions { display: flex; align-items: center; }
.header-actions { justify-self: end; gap: 12px; }
.locale-switch { display: flex; padding: 2px; border: 1px solid #343b55; border-radius: 5px; background: #111522; }
.locale-switch button { padding: 4px 6px; border: 0; border-radius: 3px; color: #8991b2; background: transparent; font-size: .61rem; }
.locale-switch button.active { color: #0b0d17; background: #b7d9ff; }
.wordmark { width: fit-content; gap: 10px; font-size: .96rem; font-weight: 700; letter-spacing: -.03em; white-space: nowrap; }
.wordmark svg, .wordmark-lab { color: var(--ice); }
nav { gap: clamp(20px, 3vw, 44px); }
nav a { display: grid; place-items: center; position: relative; min-height: var(--header-size); font-size: .84rem; color: var(--muted); }
nav a:hover, nav .selected { color: var(--text); }
nav .selected::after { content: ''; position: absolute; inset: auto 24% 0; height: 2px; background: var(--ice); }
.header-spec { gap: 7px; color: var(--muted); font-size: .68rem; white-space: nowrap; }
.header-spec:hover { color: var(--ice); }

@media (max-width: 730px) {
  .site-bar { grid-template-columns: auto 1fr; gap: 16px; }
  .header-spec { display: none; }
  .header-actions { gap: 0; }
  nav { justify-content: flex-end; gap: clamp(10px, 3vw, 22px); }
}

@media (max-width: 480px) {
  .site-bar { grid-template-columns: 1fr; gap: 0; padding-top: 11px; }
  .wordmark svg { width: 29px; height: 29px; }
  nav { justify-content: space-between; }
  nav a { min-height: 42px; }
}
</style>
