import { Sparkles } from '@lucide/vue'
import type { ExperimentEntry, Settings } from '../catalog'

export const galaxyTypes = ['Spiral Galaxy', 'Elliptical Galaxy', 'Ring Galaxy', 'Irregular Galaxy']
export const palettes = ['Milky Way', 'Andromeda', 'Blue Nebula', 'Purple Galaxy', 'Golden Galaxy', 'Deep Space']

function newSeed(values: Settings) {
  values.seed = 1 + (values.seed + Math.floor(Math.random() * 65534)) % 65535
}

export const galaxy: ExperimentEntry = {
  id: 'galaxy',
  number: '09',
  title: 'Galaxy Generator',
  category: 'Procedural astronomy',
  description: 'Generate a stellar population on the GPU, then sculpt its arms, dust lanes, and luminous core.',
  note: 'Galaxies and color themes are procedural illustrations, not astronomical observations or gravitational N-body simulations.',
  accent: '#bac6ff',
  icon: Sparkles,
  gesture: 'Drag to orbit · Scroll to zoom · Move for parallax',
  orbit: true,
  advanced: true,
  actionLabel: 'Generate',
  controls: [
    { id: 'type', label: 'Galaxy Type', kind: 'select', initial: 0, options: galaxyTypes },
    { id: 'count', label: 'Star Count', kind: 'range', initial: 140000, min: 5000, max: 600000, step: 5000 },
    { id: 'arms', label: 'Spiral Arms', kind: 'range', initial: 3, min: 2, max: 7, step: 1, available: values => values.type === 0 },
    { id: 'radius', label: 'Galaxy Radius', kind: 'range', initial: 3.65, min: 1.8, max: 4.5, step: .05, decimals: 2 },
    { id: 'density', label: 'Core Density', kind: 'range', initial: .24, min: .05, max: .64, step: .01, decimals: 2 },
    { id: 'rotation', label: 'Rotation Speed', kind: 'range', initial: .65, min: 0, max: 3, step: .05, decimals: 2, suffix: '×' },
    { id: 'scatter', label: 'Randomness', kind: 'range', initial: .45, min: 0, max: 1, step: .01, decimals: 2 },
    { id: 'size', label: 'Star Size', kind: 'range', initial: 1, min: .40, max: 2, step: .05, decimals: 2, suffix: '×' },
    { id: 'nebula', label: 'Nebula Intensity', kind: 'range', initial: .85, min: 0, max: 2, step: .05, decimals: 2 },
    { id: 'palette', label: 'Color Palette', kind: 'select', initial: 0, options: palettes },
    { id: 'seed', label: 'Seed', kind: 'range', initial: 18421, min: 1, max: 65535, step: 1 },
  ],
  configuration: {
    key: 'webgpu-lab:galaxy:v1',
    generate: newSeed,
    randomize(values) {
      const integer = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1))
      values.type = integer(0, 3)
      values.palette = integer(0, 5)
      values.count = integer(11, 55) * 5000
      values.arms = integer(2, 7)
      values.radius = integer(46, 86) / 20
      values.density = integer(10, 48) / 100
      values.rotation = integer(4, 33) / 20
      values.scatter = integer(15, 80) / 100
      values.size = integer(14, 28) / 20
      values.nebula = integer(9, 30) / 20
      newSeed(values)
    },
  },
  load: () => import('./index'),
}
