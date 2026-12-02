import { Building2 } from '@lucide/vue'
import type { ExperimentEntry } from '../catalog'

export const shenzhen: ExperimentEntry = {
  id: 'shenzhen',
  number: '10',
  title: 'Shenzhen Digital Twin',
  category: 'Geospatial systems',
  description: 'Explore Shenzhen through real OSM roads, buildings and named POIs, a DataV district boundary set, and a coarse real DEM.',
  note: 'Data coverage is explicit: OSM building names, POI phone numbers, opening hours, addresses and subdistrict polygons are not present in the bundled sources. No records are generated to fill those gaps.',
  accent: '#78e5ee',
  icon: Building2,
  gesture: 'Drag to pan · Right-drag to tilt · Scroll to zoom · Click to inspect',
  orbit: true,
  advanced: true,
  customView: () => import('../../views/ShenzhenView.vue'),
  controls: [],
}
