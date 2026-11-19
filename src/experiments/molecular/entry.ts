import { Atom } from '@lucide/vue'
import type { ExperimentEntry } from '../catalog'

export const elements = ['Hydrogen', 'Carbon', 'Nitrogen', 'Oxygen', 'Phosphorus', 'Sulfur']
export const displayModes = ['Ball and Stick', 'Space Filling', 'Wireframe', 'Ribbon', 'Electron Cloud']
export const hasBackbone = (molecule: number) => molecule >= 7

export const molecular: ExperimentEntry = {
  id: 'molecular',
  number: '07',
  title: 'Molecular Structure Visualization',
  category: 'Structural science',
  description: 'Inspect molecular geometry from PubChem and two experimental structures from the Protein Data Bank.',
  note: 'Electron clouds are Gaussian density illustrations, not quantum orbital solutions. Ribbon is a backbone representation for DNA and protein.',
  accent: '#8ee9c5',
  icon: Atom,
  gesture: 'Drag to orbit · Scroll to zoom · Click to inspect',
  advanced: true,
  orbit: true,
  inspectable: true,
  controls: [
    { id: 'molecule', label: 'Molecule', kind: 'select', initial: 0, options: ['H₂O · Water', 'CO₂ · Carbon dioxide', 'CH₄ · Methane', 'NH₃ · Ammonia', 'C₆H₆ · Benzene', 'Caffeine', 'Glucose', 'DNA Double Helix', 'Protein Structure'] },
    { id: 'mode', label: 'Display Mode', kind: 'select', initial: 0, options: displayModes, optionAvailable: (i, values) => i !== 3 || hasBackbone(values.molecule) },
    { id: 'atomSize', label: 'Atom Size', kind: 'range', initial: 1, min: .4, max: 1.7, step: .05, decimals: 2, available: values => values.mode !== 3 },
    { id: 'bondWidth', label: 'Bond Width', kind: 'range', initial: 1, min: .35, max: 2.5, step: .05, decimals: 2, available: values => Boolean(values.bonds) && values.mode === 0 },
    { id: 'rotation', label: 'Rotation Speed', kind: 'range', initial: .5, min: 0, max: 2.5, step: .05, decimals: 2, available: values => Boolean(values.spin) },
    { id: 'scale', label: 'Molecular Scale', kind: 'range', initial: 1, min: .55, max: 1.6, step: .05, decimals: 2 },
    { id: 'hidden', label: 'Hide element', kind: 'select', initial: 0, options: ['None', ...elements], available: values => values.mode !== 3 },
    { id: 'hydrogen', label: 'Show Hydrogen', kind: 'toggle', initial: 1, available: values => values.mode !== 3 && !hasBackbone(values.molecule) },
    { id: 'bonds', label: 'Show Bond', kind: 'toggle', initial: 1, available: values => values.mode === 0 || values.mode === 2 },
    { id: 'labels', label: 'Show Labels', kind: 'toggle', initial: 0, available: values => values.mode !== 3 },
    { id: 'spin', label: 'Auto rotate', kind: 'toggle', initial: 1 },
  ],
  update(values, id) {
    if (id === 'molecule' && values.mode === 3 && !hasBackbone(values.molecule)) values.mode = 0
  },
  load: () => import('./index'),
}
