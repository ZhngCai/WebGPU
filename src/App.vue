<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { RouterView } from 'vue-router'
import SiteHeader from './components/SiteHeader.vue'

const main = useTemplateRef<HTMLElement>('main')
</script>

<template>
  <a class="skip-link" href="#main">Skip to content</a>
  <SiteHeader />
  <main id="main" ref="main" tabindex="-1">
    <RouterView v-slot="{ Component, route }">
      <Transition name="route" mode="out-in" @after-enter="main?.focus({ preventScroll: true })">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>
</template>
