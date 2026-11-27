export const EARTH_RADIUS = 6378137
export const ORIGIN_LON = 114.06
export const ORIGIN_LAT = 22.55
export const CITY_BBOX: [number, number, number, number] = [113.70, 22.33, 114.70, 22.92]
export const TILE_Z = 14

export function project(lon: number, lat: number): [number, number] {
  const x = (lon - ORIGIN_LON) * Math.PI / 180 * EARTH_RADIUS * Math.cos(ORIGIN_LAT * Math.PI / 180)
  const z = -(lat - ORIGIN_LAT) * Math.PI / 180 * EARTH_RADIUS
  return [x, z]
}

export function unproject(x: number, z: number): [number, number] {
  const lon = ORIGIN_LON + x / (EARTH_RADIUS * Math.cos(ORIGIN_LAT * Math.PI / 180)) * 180 / Math.PI
  const lat = ORIGIN_LAT - z / EARTH_RADIUS * 180 / Math.PI
  return [lon, lat]
}

export function tileBounds(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z
  const west = x / n * 360 - 180
  const east = (x + 1) / n * 360 - 180
  const north = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI
  const south = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n))) * 180 / Math.PI
  return [west, south, east, north]
}

export function tileOrigin(z: number, x: number, y: number): [number, number] {
  const [west, , , north] = tileBounds(z, x, y)
  return project(west, north)
}

export function tileKey(z: number, x: number, y: number) {
  return `${z}/${x}/${y}`
}

export function metersPerPixel(distance: number, height: number, fov = .82) {
  return 2 * Math.tan(fov / 2) * distance / Math.max(1, height)
}
