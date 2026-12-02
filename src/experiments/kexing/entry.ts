import { Building2 } from '@lucide/vue'
import type { ExperimentEntry } from '../catalog'

export const kexing: ExperimentEntry = {
  id: 'kexing',
  number: '11',
  title: 'Kexing Science Park',
  category: 'Architectural twin',
  description: 'Inspect the mapped Shenzhen campus in WebGPU and explore a separate indoor roaming demonstration.',
  accent: '#d2e497',
  icon: Building2,
  gesture: 'Drag to orbit · Scroll to zoom · Click to inspect',
  advanced: true,
  controls: [],
  customView: () => import('../../views/KexingView.vue'),
}
