import { Eclipse } from '@lucide/vue'
import type { ExperimentEntry } from '../catalog'

export const blackHole: ExperimentEntry = {
  id: 'black-hole',
  number: '06',
  title: 'Black Hole Gravitational Field',
  category: 'Gravitational optics',
  description: 'Follow bent light through a rotating accretion disk as orbiting dust spirals toward the event horizon.',
  note: 'Physics note: the lens uses approximate light bending and a stylized accretion disk, not a full general-relativistic simulation.',
  accent: '#ffbc9d',
  icon: Eclipse,
  gesture: 'Drag to orbit · Scroll to zoom',
  orbit: true,
  advanced: true,
  presets: [
    { name: 'Supermassive Black Hole', values: { radius: .68, gravity: 1, disk: 2.65, speed: 1, count: 24000, stars: 1, lens: 1, palette: 0 } },
    { name: 'Stellar Black Hole', values: { radius: .44, gravity: .75, disk: 2.1, speed: 1.45, count: 16000, stars: 1.35, lens: .82, palette: 1 } },
    { name: 'Active Black Hole', values: { radius: .77, gravity: 1.5, disk: 3.15, speed: 1.85, count: 44000, stars: 1.15, lens: 1.45, palette: 2 } },
    { name: 'Minimal Black Hole', values: { radius: .5, gravity: .45, disk: 1.65, speed: .4, count: 4000, stars: .4, lens: .45, palette: 0 } },
  ],
  controls: [
    { id: 'radius', label: 'Event horizon radius', kind: 'range', initial: .68, min: .28, max: .96, step: .01, decimals: 2 },
    { id: 'gravity', label: 'Gravity', kind: 'range', initial: 1, min: .25, max: 1.8, step: .05, decimals: 2 },
    { id: 'disk', label: 'Accretion disk radius', kind: 'range', initial: 2.65, min: 1.4, max: 3.25, step: .05, decimals: 2 },
    { id: 'speed', label: 'Disk rotation speed', kind: 'range', initial: 1, min: .1, max: 2.4, step: .05, decimals: 2, suffix: '×' },
    { id: 'count', label: 'Dust particles', kind: 'range', initial: 24000, min: 1000, max: 60000, step: 1000 },
    { id: 'stars', label: 'Star brightness', kind: 'range', initial: 1, min: 0, max: 2, step: .05, decimals: 2 },
    { id: 'lens', label: 'Lensing strength', kind: 'range', initial: 1, min: 0, max: 1.6, step: .01, decimals: 2 },
    { id: 'palette', label: 'Disk color theme', kind: 'select', initial: 0, options: ['Ember', 'Blue Shift', 'Violet Corona'] },
  ],
  load: () => import('./index'),
}
