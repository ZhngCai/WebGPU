import type { AdminData, Manifest, OverviewData, SearchEntry, SearchIndexData, TerrainData, TileData } from './types'
import { project, unproject } from './projection'

const base = `${import.meta.env.BASE_URL}shenzhen/`

export async function fetchGzipJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${base}${path}`, { signal })
  if (!response.ok) throw new Error(`Shenzhen dataset request failed (${response.status}): ${path}`)
  if (!response.body) throw new Error(`Shenzhen dataset response has no body: ${path}`)
  if (response.headers.get('content-encoding')?.toLowerCase().includes('gzip')) {
    return response.json() as Promise<T>
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support gzip decompression required by the bundled Shenzhen dataset.')
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json() as Promise<T>
}

export function loadManifest(signal: AbortSignal) {
  return fetch(`${base}manifest.json`, { signal }).then(response => {
    if (!response.ok) throw new Error(`Shenzhen manifest request failed (${response.status}).`)
    return response.json() as Promise<Manifest>
  })
}

export const loadAdmin = (signal: AbortSignal) => fetchGzipJson<AdminData>('admin.json.gz', signal)
export const loadOverview = (signal: AbortSignal) => fetchGzipJson<OverviewData>('overview.json.gz', signal)
export const loadTerrain = (signal: AbortSignal) => fetchGzipJson<TerrainData>('terrain.json.gz', signal)
export const loadSearchIndex = (signal: AbortSignal) => fetchGzipJson<SearchIndexData>('index.json.gz', signal)
export const loadTile = (file: string, signal: AbortSignal) => fetchGzipJson<TileData>(file, signal)

export class Terrain {
  readonly data: TerrainData
  readonly min: number
  readonly max: number
  readonly #heights: Float32Array

  constructor(data: TerrainData) {
    this.data = data
    this.min = data.min
    this.max = data.max
    this.#heights = Float32Array.from(data.heights, value => value / 10)
  }

  heightAt(x: number, z: number) {
    const [lon, lat] = unproject(x, z)
    const [west, south, east, north] = this.data.bounds
    const u = Math.max(0, Math.min(1, (lon - west) / (east - west)))
    const v = Math.max(0, Math.min(1, (north - lat) / (north - south)))
    const gx = u * (this.data.width - 1)
    const gy = v * (this.data.height - 1)
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const x1 = Math.min(this.data.width - 1, x0 + 1)
    const y1 = Math.min(this.data.height - 1, y0 + 1)
    const tx = gx - x0
    const ty = gy - y0
    const sample = (ix: number, iy: number) => this.#heights[iy * this.data.width + ix]
    return (sample(x0, y0) * (1 - tx) + sample(x1, y0) * tx) * (1 - ty)
      + (sample(x0, y1) * (1 - tx) + sample(x1, y1) * tx) * ty
  }
}

export function decodeRings(encoded: number[], scale = .1): [number, number][][] {
  const rings: [number, number][][] = []
  let index = 0
  while (index < encoded.length) {
    const length = encoded[index++]
    if (!length || index + length * 2 > encoded.length) break
    const ring: [number, number][] = []
    for (let i = 0; i < length; i++) ring.push([encoded[index++] * scale, encoded[index++] * scale])
    rings.push(ring)
  }
  return rings
}

export function districtRings(admin: AdminData, district: AdminData['districts'][number]) {
  const parts = district.rings.map(ring => ring.map(([lon, lat]) => project(lon, lat)))
  const holes = (district.holes ?? []).map(ring => ring.map(([lon, lat]) => project(lon, lat)))
  return { parts, holes }
}

export function localizeSearchEntry(entry: SearchEntry) {
  const [x, z] = entry.x !== undefined ? [entry.x, entry.z] : project(entry.lon, entry.lat)
  return { ...entry, x, z }
}

export function sourceLabel(manifest: Manifest) {
  return manifest.sources.map(source => source.name).join(' · ')
}
