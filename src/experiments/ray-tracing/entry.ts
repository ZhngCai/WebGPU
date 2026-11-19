import { ScanLine } from '@lucide/vue'
import type { ExperimentEntry } from '../catalog'

export const renderModes = ['Rasterization', 'Ray Tracing', 'Path Tracing']
export const materials = [
  { name: 'Chrome', color: [.73, .80, .91], roughness: .07, metallic: 1, ior: 1.5, transmission: 0 },
  { name: 'Gold', color: [1, .68, .23], roughness: .16, metallic: 1, ior: 1.5, transmission: 0 },
  { name: 'Silver', color: [.91, .92, .84], roughness: .23, metallic: .95, ior: 1.5, transmission: 0 },
  { name: 'Glass', color: [.72, .94, 1], roughness: .03, metallic: 0, ior: 1.48, transmission: 1 },
  { name: 'Frosted Glass', color: [.72, .88, .96], roughness: .35, metallic: 0, ior: 1.46, transmission: 1 },
  { name: 'Ceramic', color: [.87, .78, .66], roughness: .20, metallic: 0, ior: 1.55, transmission: 0 },
  { name: 'Plastic', color: [.53, .12, .36], roughness: .32, metallic: 0, ior: 1.42, transmission: 0 },
  { name: 'Matte', color: [.18, .44, .42], roughness: .84, metallic: 0, ior: 1.45, transmission: 0 },
]

export const rayTracing: ExperimentEntry = {
  id: 'ray-tracing',
  number: '08',
  title: 'Real-time Ray Tracing',
  category: 'Light transport',
  description: 'Render the same studio three ways: rasterized meshes, specular rays, and progressively sampled indirect light.',
  note: 'Rasterization uses a key-light shadow map and environment-only reflections and transmission. Traced modes use geometric intersections and sampled soft shadows; Path Tracing adds diffuse bounces with lights held still for accumulation. Contact occlusion and colored glass shadows are approximations.',
  accent: '#f8d88e',
  icon: ScanLine,
  gesture: 'Drag to orbit · Scroll to zoom',
  advanced: true,
  orbit: true,
  controls: [
    { id: 'mode', label: 'Render Mode', kind: 'select', initial: 1, options: renderModes },
    { id: 'material', label: 'Hero Material', kind: 'select', initial: 0, options: materials.map(material => material.name) },
    { id: 'bounces', label: 'Ray Bounces', kind: 'range', initial: 3, min: 0, max: 6, step: 1, available: values => values.mode !== 0 },
    { id: 'samples', label: 'Samples Per Pixel', kind: 'range', initial: 2, min: 1, max: 8, step: 1, available: values => values.mode !== 0 },
    { id: 'roughness', label: 'Roughness', kind: 'range', initial: .07, min: .01, max: 1, step: .01, decimals: 2 },
    { id: 'metallic', label: 'Metallic', kind: 'range', initial: 1, min: 0, max: 1, step: .05, decimals: 2, available: values => !materials[values.material].transmission },
    { id: 'ior', label: 'IOR', kind: 'range', initial: 1.48, min: 1.02, max: 2.36, step: .01, decimals: 2 },
    { id: 'reflection', label: 'Reflection Intensity', kind: 'range', initial: .92, min: 0, max: 1, step: .02, decimals: 2 },
    { id: 'shadow', label: 'Shadow Quality', kind: 'select', initial: 2, options: ['Off', 'Hard', 'Soft', 'High'] },
    { id: 'ao', label: 'Ambient Occlusion', kind: 'range', initial: .70, min: 0, max: 1, step: .05, decimals: 2 },
    { id: 'resolution', label: 'Render Resolution', kind: 'range', initial: .74, min: .30, max: 1, step: .02, decimals: 2, suffix: '×' },
    { id: 'motion', label: 'Animate lights', kind: 'toggle', initial: 1, hint: 'Lights hold still in Path Tracing so samples can accumulate.', available: values => values.mode !== 2 },
  ],
  update(values, id) {
    if (id !== 'material') return
    const material = materials[values.material]
    values.roughness = material.roughness
    values.metallic = material.metallic
    if (material.transmission) values.ior = material.ior
  },
  load: () => import('./index'),
}
