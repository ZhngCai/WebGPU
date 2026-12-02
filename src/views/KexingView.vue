<script setup lang="ts">
import { onMounted, onScopeDispose, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import KexingStudio from '../components/kexing/KexingStudio.vue'
import { copy } from '../experiments/kexing/copy'
import { loadCampus } from '../experiments/kexing/data'
import type { Campus } from '../experiments/kexing/data'

const { locale } = useI18n()
const controller = new AbortController()
const campus = shallowRef<Campus>()
const failed = shallowRef(false)

async function load() {
  failed.value = false
  try {
    campus.value = await loadCampus(controller.signal)
  } catch {
    if (!controller.signal.aborted) failed.value = true
  }
}

onMounted(load)
onScopeDispose(() => controller.abort())
</script>

<template>
  <KexingStudio v-if="campus" :campus="campus" />
  <section v-else class="shell section-view">
    <RouterLink class="eyebrow" :to="{ name: 'experiments' }">{{ $t('common.back') }}</RouterLink>
    <div class="section-heading">
      <h1>{{ locale === 'zh' ? copy.zh.brand : copy.en.brand }}</h1>
      <p role="status">{{ (locale === 'zh' ? copy.zh : copy.en)[failed ? 'dataError' : 'loading'] }}</p>
    </div>
    <button v-if="failed" class="button" @click="load">{{ $t('common.retry') }}</button>
  </section>
</template>
