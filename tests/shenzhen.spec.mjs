import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

const root = new URL('../public/shenzhen/', import.meta.url)
const json = name => JSON.parse(gunzipSync(readFileSync(new URL(name, root))).toString('utf8'))
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'))

test('bundles sourced, coordinate-aware Shenzhen data without invented fields', () => {
  expect(manifest.counts.districts).toBe(9)
  expect(manifest.counts.buildings).toBeGreaterThan(80000)
  expect(manifest.counts.pois).toBeGreaterThan(18000)
  expect(manifest.counts.roads).toBeGreaterThan(15000)
  expect(manifest.sources.map(source => source.name)).toEqual(expect.arrayContaining([
    'OpenFreeMap vector tiles', 'DataV GeoAtlas', 'Mapzen Terrarium / AWS Open Data',
  ]))
  expect(manifest.coverage.buildingNames).toContain('Not present')
  expect(manifest.coverage.poiContact).toContain('not present')
  expect(manifest.coverage.dapeng).toContain('functional zone')
  expect(manifest.tiles.length).toBeGreaterThan(1000)
  for (const tile of manifest.tiles.slice(0, 40)) expect(existsSync(new URL(tile.file, root))).toBe(true)

  const admin = json('admin.json.gz')
  expect(admin.crs).toBe('WGS84')
  expect(admin.sourceCrs).toBe('GCJ-02')
  expect(admin.districts.map(district => district.name)).toEqual([
    '罗湖区', '福田区', '南山区', '宝安区', '龙岗区', '盐田区', '龙华区', '坪山区', '光明区',
  ])
  for (const district of admin.districts) {
    expect(district.areaKm2).toBeGreaterThan(20)
    expect(district.stats.buildings).toBeGreaterThan(1000)
    expect(district.stats.pois).toBeGreaterThan(400)
    expect(district.centerGcj).not.toEqual(district.centerLonLat)
    const distance = Math.hypot(
      (district.centerGcj[0] - district.centerLonLat[0]) * 102000,
      (district.centerGcj[1] - district.centerLonLat[1]) * 110000,
    )
    expect(distance).toBeGreaterThan(80)
    expect(distance).toBeLessThan(900)
  }
  expect(admin.functionalZones[0].name).toBe('大鹏新区')
  expect(admin.functionalZones[0].boundary).toContain('OpenStreetMap relation 3536166')
  expect(admin.functionalZones[0].areaKm2).toBeGreaterThan(100)
  expect(admin.functionalZones[0].stats.buildings).toBeGreaterThan(1000)

  const terrain = json('terrain.json.gz')
  expect(terrain.heights).toHaveLength(256 * 256)
  expect(terrain.max).toBeGreaterThan(500)
  expect(new Set(terrain.heights).size).toBeGreaterThan(500)

  const index = json('index.json.gz').entries
  const names = new Set(index.map(entry => entry.name))
  expect(names.has('深圳市儿童医院')).toBe(true)
  expect(names.has('星巴克')).toBe(true)
  expect(names.has('华强北')).toBe(true)
  expect(index.filter(entry => entry.type === 'district')).toHaveLength(10)
  const outside = index.filter(entry => entry.lon <= 113.6 || entry.lon >= 114.8 || entry.lat <= 22.3 || entry.lat >= 23)
  expect(outside).toEqual([])
  const invented = index.filter(entry => 'phone' in entry || 'opening_hours' in entry || 'address' in entry)
  expect(invented).toEqual([])

  const sample = manifest.tiles.find(tile => tile.counts.buildings > 20)
  expect(sample).toBeTruthy()
  const tile = json(sample.file)
  expect(tile.b.length).toBeGreaterThan(0)
  expect(tile.n.length).toBeGreaterThan(0)
  for (const building of tile.b.slice(0, 30)) {
    expect(building[0]).toBeGreaterThan(20)
    expect(building[0]).toBeLessThan(3000)
    expect(building[3].length).toBeGreaterThan(6)
  }
  for (const poi of tile.p.slice(0, 30)) {
    expect(tile.n[poi[3]]).toBeTruthy()
    expect(poi[0]).toBeGreaterThanOrEqual(0)
    expect(poi[0]).toBeLessThan(8)
  }
})

test('loads the city, searches real POIs, switches 2D/3D and changes layers', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/shenzhen')
  const canvas = await readyCanvas(page)
  await expect(page.locator('.district-row')).toHaveCount(10)
  await expect(page.locator('.stage-hud')).toContainText('City')
  await expect(page.locator('.stage-hud')).toContainText('LOD 0')
  await expect(page.locator('.stage-status')).toContainText('buildings')
  const city = await pixels(canvas)
  expect(countPixels(city, (r, g, b) => Math.max(r, g, b) > 70)).toBeGreaterThan(25000)

  await page.locator('input[type=search]').fill('深圳市儿童医院')
  await expect(page.locator('.search-result').first()).toContainText('深圳市儿童医院')
  await page.locator('.search-result').first().click()
  await expect(page.locator('.selection-title h3')).toHaveText('深圳市儿童医院')
  await expect(page.locator('.selection-title .eyebrow')).toHaveText(/poi/i)
  await expect(page.locator('.selection-fields')).toContainText('Not provided by the vector-tile source')
  await expect(page.locator('.stage-hud')).toContainText('Shop')
  await expect(page.locator('.stage-hud')).toContainText('LOD 4')
  const shop = await pixels(canvas)
  expect(changedPixels(city, shop)).toBeGreaterThan(12000)

  await page.getByRole('button', { name: '2D' }).click()
  await expect(page.locator('.stage-hud')).toContainText('2D')
  const flat = await pixels(canvas)
  expect(changedPixels(shop, flat)).toBeGreaterThan(12000)
  await page.getByRole('button', { name: '3D' }).click()
  await expect(page.locator('.stage-hud')).toContainText('3D')

  await page.getByRole('button', { name: /福田区/ }).click()
  await expect(page.locator('.selection-title h3')).toHaveText('福田区')
  await expect(page.locator('.selection-fields')).toContainText('80.2 km²')
  const district = await pixels(canvas)
  await page.getByRole('switch', { name: 'Buildings' }).uncheck()
  await expect.poll(async () => changedPixels(district, await pixels(canvas))).toBeGreaterThan(1500)
  await page.getByRole('switch', { name: 'Buildings' }).check()
  await page.getByRole('switch', { name: 'Named POIs' }).uncheck()
  await expect.poll(async () => changedPixels(district, await pixels(canvas))).toBeGreaterThan(400)
  await page.getByRole('switch', { name: 'Named POIs' }).check()

  await page.getByRole('button', { name: 'Switch to night' }).click()
  await expect.poll(async () => changedPixels(district, await pixels(canvas))).toBeGreaterThan(2500)
  await page.getByRole('button', { name: 'Switch to day' }).click()
  await page.getByRole('switch', { name: 'Map labels' }).uncheck()
  const zoomText = () => page.locator('.stage-hud').innerText()
  const beforeDouble = await zoomText()
  await canvas.dblclick({ position: { x: (await canvas.boundingBox()).width * .5, y: (await canvas.boundingBox()).height * .45 } })
  await expect.poll(zoomText).not.toBe(beforeDouble)
  const beforeWheel = await zoomText()
  await canvas.hover()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 160)
  await page.keyboard.up('Control')
  await expect.poll(zoomText).not.toBe(beforeWheel)
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await page.getByRole('button', { name: 'Focus selected object' }).click()
  await expect(page.getByRole('button', { name: 'Focus selected object' })).toBeEnabled()
  noErrors()
})

test('inspects a building footprint and keeps the mobile layout usable', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/shenzhen')
  const canvas = await readyCanvas(page)
  await page.locator('input[type=search]').fill('深圳市儿童医院')
  await expect(page.locator('.search-result').first()).toBeVisible()
  await page.locator('.search-result').first().click()
  await page.waitForTimeout(1600)
  await page.getByRole('switch', { name: 'Named POIs' }).uncheck()
  await page.getByRole('switch', { name: 'Map labels' }).uncheck()
  await page.getByRole('switch', { name: 'Road network' }).uncheck()
  await page.getByRole('switch', { name: 'Buildings' }).check()
  await page.waitForTimeout(1200)
  const box = await canvas.boundingBox()
  let found = false
  for (const [x, y] of [[.5, .5], [.55, .5], [.45, .55], [.4, .45], [.6, .6], [.35, .6], [.65, .45], [.5, .65], [.5, .35]]) {
    await canvas.click({ position: { x: box.width * x, y: box.height * y } })
    await page.waitForTimeout(250)
    if ((await page.locator('.selection-title .eyebrow').innerText().catch(() => '')).toLowerCase() === 'building') {
      found = true
      break
    }
  }
  expect(found).toBe(true)
  await expect(page.locator('.selection-title h3')).toHaveText('OSM building footprint')
  await expect(page.locator('.selection-fields')).toContainText('Height source')
  await expect(page.locator('.selection-fields')).toContainText('Not present in the vector-tile building schema')
  await expect(page.locator('.selection-fields')).toContainText('Procedural estimate')
  await expect(page.locator('.selection-note')).toContainText('coverage is incomplete')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: 'Layers' }).click()
  await expect(page.locator('.layers-panel')).toBeVisible()
  await page.getByRole('button', { name: 'Close layers panel' }).click()
  await page.getByRole('button', { name: 'Inspector' }).click()
  await expect(page.locator('.info-panel')).toBeVisible()
  noErrors()
})
