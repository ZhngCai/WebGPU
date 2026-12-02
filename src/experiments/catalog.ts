import { Blend, Mountain, Orbit, Sun, Waves } from '@lucide/vue'
import type { Component } from 'vue'
import type { GpuScene } from '../gpu/scene'
import type { WebGPUContext } from '../gpu/WebGPUContext'
import { blackHole } from './black-hole/entry'
import { galaxy } from './galaxy/entry'
import { kexing } from './kexing/entry'
import { molecular } from './molecular/entry'
import { rayTracing } from './ray-tracing/entry'
import { shenzhen } from './shenzhen/entry'

export type Control = {
  id: string
  label: string
  initial: number
  available?(values: Settings): boolean
} & (
  | { kind: 'range'; min: number; max: number; step: number; decimals?: number; suffix?: string }
  | { kind: 'select'; options: string[]; optionAvailable?(index: number, values: Settings): boolean }
  | { kind: 'toggle'; hint?: string }
)

export type Settings = Record<string, number>
export type ExperimentFactory = (gpu: WebGPUContext, settings: Settings) => Promise<GpuScene>

interface ExperimentMetadata {
  id: string
  number: string
  title: string
  category: string
  description: string
  accent: string
  icon: Component
  gesture: string
  orbit?: boolean
  actionLabel?: string
  advanced?: boolean
  inspectable?: boolean
  note?: string
  presets?: { name: string; values: Settings }[]
  update?(values: Settings, id: string): void
  configuration?: {
    key: string
    generate(values: Settings): void
    randomize(values: Settings): void
  }
  controls: Control[]
}

export type ExperimentEntry = ExperimentMetadata & (
  { customView?: undefined; load(): Promise<{ default: ExperimentFactory }> }
  | { customView(): Promise<{ default: Component }> }
)

export const shaderPresets = ['Spectral Noise', 'Contour Bands', 'Iridescent Alloy']
export const lightingMaterials = ['Studio mix', 'Polished metal', 'Refractive glass', 'Frosted ceramic']

export const experiments: ExperimentEntry[] = [
  {
    id: 'particles',
    number: '01',
    title: 'GPU Particle Universe',
    category: 'Parallel simulation',
    description: 'Shape a galaxy of up to one million particles. Pull its orbit out of shape, or scatter it with a click.',
    accent: '#a9bfff',
    icon: Orbit,
    gesture: 'Move to attract · Click or tap to burst',
    controls: [
      { id: 'palette', label: 'Color palette', kind: 'select', initial: 0, options: ['Ion blue', 'Solar flare', 'Aurora'] },
      { id: 'layout', label: 'Particle distribution', kind: 'select', initial: 0, options: ['Orbital ring', 'Nebula cloud', 'Twin spiral'] },
      { id: 'speed', label: 'Simulation speed', kind: 'range', initial: 1, min: .1, max: 2.5, step: .05, decimals: 2, suffix: '×' },
      { id: 'budget', label: 'Particle count', kind: 'range', initial: 240000, min: 10000, max: 1000000, step: 10000 },
      { id: 'adaptive', label: 'Adaptive density', kind: 'toggle', initial: 1, hint: 'Treat particle count as a ceiling and scale to device performance.' },
    ],
    load: () => import('./particles'),
  },
  {
    id: 'fluid',
    number: '02',
    title: 'GPU Fluid Simulation',
    category: 'Velocity fields',
    description: 'Pull ink through a fluid that solves for velocity and pressure on the GPU. Watch currents keep moving after you let go.',
    accent: '#9ee2de',
    icon: Waves,
    gesture: 'Drag across the field to stir and add ink',
    actionLabel: 'Clear ink',
    controls: [
      { id: 'palette', label: 'Ink palette', kind: 'select', initial: 0, options: ['Ultraviolet', 'Thermal', 'Glacier'] },
      { id: 'speed', label: 'Fluid speed', kind: 'range', initial: 1, min: .25, max: 2.5, step: .05, decimals: 2, suffix: '×' },
      { id: 'brush', label: 'Brush radius', kind: 'range', initial: .042, min: .015, max: .10, step: .001, decimals: 3 },
      { id: 'emitter', label: 'Ink emitter', kind: 'toggle', initial: 0, hint: 'Add a pair of moving ink sources.' },
    ],
    load: () => import('./fluid'),
  },
  {
    id: 'shader',
    number: '03',
    title: 'WGSL Shader Playground',
    category: 'Programmable surfaces',
    description: 'Apply noise, luminous contour lines, and thin-film color to a 3D form. Each preset runs a different WGSL fragment shader.',
    accent: '#c9b6ff',
    icon: Blend,
    gesture: 'Drag to orbit · Scroll to zoom',
    orbit: true,
    controls: [
      { id: 'preset', label: 'Shader preset', kind: 'select', initial: 0, options: shaderPresets },
      { id: 'frequency', label: 'Pattern frequency', kind: 'range', initial: 2.6, min: .6, max: 6.8, step: .1, decimals: 1 },
      { id: 'speed', label: 'Animation rate', kind: 'range', initial: 1, min: .15, max: 2.5, step: .05, decimals: 2, suffix: '×' },
      { id: 'deform', label: 'Surface deformation', kind: 'toggle', initial: 1, hint: 'Displace the mesh vertices using WGSL noise.' },
    ],
    load: () => import('./shader'),
  },
  {
    id: 'lighting',
    number: '04',
    title: 'Real-time Lighting',
    category: 'Light and materials',
    description: 'Compare metal, glass, and matte ceramic under moving lights. A shadow map resolves how the three objects cast shadows.',
    accent: '#f1c8a5',
    icon: Sun,
    gesture: 'Drag to orbit · Scroll to zoom',
    orbit: true,
    controls: [
      { id: 'material', label: 'Material', kind: 'select', initial: 0, options: lightingMaterials },
      { id: 'sun', label: 'Directional light', kind: 'range', initial: 1.35, min: 0, max: 2.5, step: .05, decimals: 2 },
      { id: 'point', label: 'Point light', kind: 'range', initial: 1.25, min: 0, max: 3, step: .05, decimals: 2 },
      { id: 'shadow', label: 'Cast shadows', kind: 'toggle', initial: 1 },
      { id: 'motion', label: 'Animate lights', kind: 'toggle', initial: 1 },
    ],
    load: () => import('./lighting'),
  },
  {
    id: 'terrain',
    number: '05',
    title: 'Procedural Terrain',
    category: 'Generative landscapes',
    description: 'Generate an island from a GPU height field. Change the mountain relief, reveal contours, or roll a new seed.',
    accent: '#a6d7ac',
    icon: Mountain,
    gesture: 'Drag to orbit · Scroll to zoom',
    orbit: true,
    actionLabel: 'Regenerate terrain',
    controls: [
      { id: 'palette', label: 'Terrain palette', kind: 'select', initial: 0, options: ['Alpine survey', 'Volcanic basalt', 'Amethyst range'] },
      { id: 'height', label: 'Height scale', kind: 'range', initial: 2.75, min: .3, max: 4.6, step: .05, decimals: 2 },
      { id: 'frequency', label: 'Noise frequency', kind: 'range', initial: 2.8, min: 1.2, max: 8, step: .1, decimals: 1 },
      { id: 'contours', label: 'Contour lines', kind: 'toggle', initial: 1, hint: 'Overlay elevation bands on the generated surface.' },
    ],
    load: () => import('./terrain'),
  },
  blackHole,
  molecular,
  rayTracing,
  galaxy,
  shenzhen,
  kexing,
]

export const experimentRange = `${experiments[0].number}–${experiments[experiments.length - 1].number}`
export const advancedStudies = experiments.filter(entry => entry.advanced)
