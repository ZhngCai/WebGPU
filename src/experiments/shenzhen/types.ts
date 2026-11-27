export interface ManifestTile {
  z: number
  x: number
  y: number
  file: string
  counts: Record<string, number>
}

export interface SourceInfo {
  name: string
  url: string
  license: string
  note: string
}

export interface Manifest {
  generated: string
  origin: { lon: number; lat: number }
  bbox: [number, number, number, number]
  tileZ: number
  tiles: ManifestTile[]
  overview: string
  admin: string
  terrain: string
  index: string
  categories: string[]
  counts: Record<string, number>
  sources: SourceInfo[]
  coverage: Record<string, string>
}

export interface AdminDistrict {
  name: string
  nameEn: string
  adcode: string
  center: [number, number]
  centerLonLat: [number, number]
  centerGcj?: [number, number] | null
  areaKm2: number | null
  rings: [number, number][][]
  holes?: [number, number][][]
  subdistricts: number | null
  stats: { buildings: number; pois: number; roads: number }
}

export interface FunctionalZone {
  name: string
  nameEn: string
  center: [number, number]
  centerLonLat: [number, number]
  boundary: string | null
  rings?: [number, number][][]
  holes?: [number, number][][]
  areaKm2?: number
  stats?: { buildings: number; pois: number; roads: number }
  note: string
}

export interface AdminData {
  crs: string
  sourceCrs: string
  conversion: string
  city: { name: string; nameEn: string; adcode: string; rings: [number, number][][]; center: [number, number]; areaKm2: number | null }
  districts: AdminDistrict[]
  functionalZones: FunctionalZone[]
  subdistrictCoverage: string
}

export interface TerrainData {
  width: number
  height: number
  bounds: [number, number, number, number]
  min: number
  max: number
  heights: number[]
  source: string
  resolution: string
}

export interface OverviewData {
  roads: [string, number, number[]][]
  water: [string, number[]][]
  green: [string, string, number[]][]
  buildings: [number, number[]][]
  places: { name: string; en: string; class: string; rank: number; lon: number; lat: number; x: number; z: number }[]
  clusters: [number, number, string, number][]
}

export interface TileData {
  b: [number, number, number, number[]][]
  bl: [number, number, number, number[]][]
  r: [string, number, number, number, ...number[]][]
  rn: [string, number, number, number, ...number[]][]
  ra: [string, number, number[]][]
  p: [number, number, number, number, number, number, number][]
  w: [string, number[]][]
  g: [string, string, number, number[]][]
  wl: [string, number, number, ...number[]][]
  l: [number, number, ...number[]][]
  n: string[]
}

export interface SearchEntry {
  type: 'district' | 'place' | 'road' | 'poi'
  name: string
  en: string
  category: string
  lon: number
  lat: number
  x: number
  z: number
  rank?: number
  class?: string
  subclass?: string
  district?: string
  adcode?: string
  length?: number
}

export interface SearchIndexData {
  entries: SearchEntry[]
}

export interface SelectionField {
  label: string
  value: string
}

export interface Selection {
  kind: 'district' | 'building' | 'road' | 'poi' | 'place' | 'zone'
  title: string
  subtitle: string
  fields: SelectionField[]
  source: string
  note?: string
  coordinates?: [number, number]
}

export interface MapLabel {
  id: string
  kind: 'district' | 'place' | 'road' | 'poi'
  title: string
  category: string
  x: number
  y: number
  priority: number
  entry?: SearchEntry
}

export interface SceneStatus {
  level: 'City' | 'District' | 'Street' | 'Building' | 'Close-up' | 'Shop'
  lod: number
  zoom: number
  buildings: number
  pois: number
  loadedTiles: number
  totalTiles: number
  loading: boolean
  mode: '2D' | '3D'
  detailAvailable: boolean
}

export interface ShenzhenSettings {
  mode3d: number
  night: number
  districts: number
  streets: number
  roads: number
  buildings: number
  pois: number
  water: number
  green: number
  terrain: number
  labels: number
  heat: number
  poiMask: number
}

export interface ShenzhenApi {
  focus(entry: SearchEntry): void
  focusDistrict(name: string): void
  resetView(): void
  setMode(mode: '2D' | '3D'): void
  selectAt(x: number, y: number): void
  zoomBy(factor: number): void
  zoomAt(factor: number, x: number, y: number): void
  focusSelection(): void
  selectLabel(label: MapLabel): void
  clearSelection(): void
  status(): SceneStatus
}

export const POI_CATEGORIES = ['dining', 'shopping', 'life', 'office', 'education', 'medical', 'public', 'other'] as const
export const POI_CATEGORY_LABELS: Record<string, string> = {
  dining: 'Dining',
  shopping: 'Shopping & malls',
  life: 'Life services',
  office: 'Office & business',
  education: 'Education',
  medical: 'Medical',
  public: 'Public facilities',
  other: 'Other',
}
export const POI_CATEGORY_MASK = POI_CATEGORIES.reduce((mask, category, index) => mask | (1 << index), 0)
export const CATEGORY_BIT: Record<string, number> = Object.fromEntries(POI_CATEGORIES.map((category, index) => [category, 1 << index]))
