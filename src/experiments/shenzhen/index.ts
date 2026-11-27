import type { ExperimentFactory } from '../catalog'
import { createShenzhenScene } from './scene'
import { POI_CATEGORY_MASK } from './types'

const create: ExperimentFactory = async gpu => createShenzhenScene(gpu, {
  mode3d: 1, night: 0, districts: 1, streets: 1, roads: 1, buildings: 1, pois: 1,
  water: 1, green: 1, terrain: 1, labels: 1, heat: 0, poiMask: POI_CATEGORY_MASK,
}, {
  onLabels: () => {},
  onSelect: () => {},
  onStatus: () => {},
  onApi: () => {},
})

export default create
