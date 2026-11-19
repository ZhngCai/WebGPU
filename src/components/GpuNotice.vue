<script setup lang="ts">
import { CircleAlert, Cpu, RotateCcw } from '@lucide/vue'

defineProps<{ state: 'starting' | 'ready' | 'unavailable' | 'failed'; detail: string }>()
const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div v-if="state !== 'ready'" class="gpu-notice" aria-live="polite">
    <template v-if="state === 'starting'">
      <Cpu :size="19" aria-hidden="true" />
      <p class="mono">Initializing WebGPU<span class="wait">…</span></p>
    </template>
    <template v-else>
      <CircleAlert :size="20" aria-hidden="true" />
      <h2>{{ state === 'unavailable' ? 'WebGPU is not available' : 'WebGPU could not start' }}</h2>
      <p>Use a browser and device with WebGPU enabled, with hardware acceleration on, over HTTPS or localhost.</p>
      <p v-if="detail" class="gpu-detail">{{ detail }}</p>
      <button v-if="state === 'failed'" type="button" class="button" @click="emit('retry')">
        <RotateCcw :size="14" /> Try again
      </button>
    </template>
  </div>
</template>

<style scoped>
.gpu-notice { display: grid; justify-items: start; gap: 8px; width: min(100%, 345px); padding: 19px 20px; border: 1px solid #424866; border-radius: 10px; background: #15192be8; color: var(--muted); font-size: .83rem; backdrop-filter: blur(12px); }
.gpu-notice > svg { color: var(--ice); }
.gpu-notice h2 { color: var(--text); font-size: 1rem; }
.gpu-detail { max-height: 5em; overflow: auto; overflow-wrap: anywhere; color: var(--dim); }
.wait { animation: breathe 1.4s ease-in-out infinite alternate; }
@keyframes breathe { to { opacity: .3; } }
</style>
