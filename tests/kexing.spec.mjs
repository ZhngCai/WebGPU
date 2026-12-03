import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { PNG } from 'pngjs'
import { changedPixels, pixels, watchBrowserErrors } from './gpu-assertions.mjs'

const campus = JSON.parse(await readFile(new URL('../public/kexing/campus.json', import.meta.url), 'utf8'))
const catalog = JSON.parse(await readFile(new URL('../public/kexing/models/index.json', import.meta.url), 'utf8'))
const button = (page, name) => page.getByRole('button', { name, exact: true })
const heading = page => page.getByRole('complementary', { name: 'Object inspector' }).getByRole('heading')
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex')
const fixtureSource = {
  name: 'Synthetic fixture only', url: 'https://example.org/fixture', license: 'Synthetic test',
  licenseUrl: 'https://example.org/fixture-license', sha256: 'a'.repeat(64),
}
const fallbackMaterial = {
  origin: 'fallback', color: [.55, .60, .57, 1], emissive: [0, 0, 0], roughness: .74, metallic: 0,
  alpha: 'OPAQUE', cutoff: .5, normalScale: 1, occlusionStrength: 1, doubleSided: true, maps: {},
}
const floorTriangles = [
  [0, 0, 0], [6, 0, 4], [6, 0, 0], [0, 0, 0], [0, 0, 4], [6, 0, 4],
  [0, 0, 0], [6, 2.8, 0], [0, 2.8, 0], [0, 0, 0], [6, 0, 0], [6, 2.8, 0],
]
const trianglesAt = height => Buffer.from(new Float32Array(floorTriangles.flatMap(([x, y, z], index) =>
  [x, y + height, z, ...(index < 6 ? [0, 1, 0] : [0, 0, 1]), x / 6, index < 6 ? z / 4 : y / 2.8])).buffer)
const fixtureAsset = (file, part, height, material = 1) => {
  const bounds = [[0, height, 0], [6, height + 2.8, 4]]
  const data = trianglesAt(height)
  return { file, bounds, bytes: data.length, sha256: sha256(data),
    parts: [{ id: part, type: 'IfcWall', bounds, ranges: [{ first: 0, count: floorTriangles.length, material }] }] }
}

async function ready(page) {
  const canvas = page.locator('canvas[data-gpu-state]')
  await expect.poll(async () => {
    const state = await canvas.getAttribute('data-gpu-state')
    return state === 'failed' || state === 'unavailable' ? await page.locator('.fallback [title]').getAttribute('title') : state
  }, { timeout: 15000 }).toBe('ready')
  return canvas
}

const locate = async page => (await page.getByTestId('kexing-position').textContent())
  .replace(/ m$/, '').split(' / ').map(Number)

async function walkUntil(page, key, predicate, boost = false, timeout = 5000) {
  if (boost) await page.keyboard.down('Shift')
  await page.keyboard.down(key)
  try {
    await expect.poll(async () => predicate(await locate(page)), { timeout, intervals: [75] }).toBe(true)
  } finally {
    await page.keyboard.up(key)
    if (boost) await page.keyboard.up('Shift')
  }
}

test('ships the mapped parcel and six sourced outlines without inventing an interior inventory', () => {
  expect(campus.boundary.id).toBe('way/435010330')
  expect(campus.boundary.points[0]).toEqual(campus.boundary.points.at(-1))
  const named = campus.features.filter(feature => feature.campus)
  expect(named.map(feature => feature.id)).toEqual([
    'way/456347491', 'way/456347492', 'way/456347494', 'way/533912152', 'way/533912153', 'way/533912154',
  ])
  expect(named.map(feature => feature.height ?? null)).toEqual([null, null, null, 204.2, 204.2, 204.8])
  expect(campus.features.some(feature => feature.name === '高新中二道')).toBe(true)
  expect(campus.features.some(feature => 'floors' in feature || 'rooms' in feature)).toBe(false)
  expect(catalog).toEqual({ schema: 1, models: [] })
})

test('renders and inspects the native WebGPU campus and synchronizes the 2D plan', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments')
  await page.getByRole('link', { name: /Kexing Science Park/ }).click()
  const canvas = await ready(page)
  const initial = await pixels(canvas)
  await button(page, 'Night lighting').click()
  await expect.poll(async () => changedPixels(initial, await pixels(canvas))).toBeGreaterThan(5000)
  await button(page, 'Building D1').click()
  await expect(heading(page)).toHaveText('Building D1')
  await expect(page.getByText('204.8 m', { exact: true })).toBeVisible()
  await expect(page.getByText('No verified data', { exact: true }).first()).toBeVisible()
  await button(page, '2D plan').click()
  const plan = page.getByTestId('kexing-plan')
  await expect(plan).toBeVisible()
  await plan.getByRole('button', { name: 'Building A', exact: true }).press('Enter')
  await expect(heading(page)).toHaveText('Building A')
  await expect(plan.getByRole('button', { name: 'Building A', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const viewBox = await plan.getAttribute('viewBox')
  await button(page, 'Zoom in').click()
  await expect(plan).not.toHaveAttribute('viewBox', viewBox)
  await button(page, '3D model').click()
  await expect(canvas).toBeVisible()
  await expect(heading(page)).toHaveText('Building A')
  noErrors()
})

test('walks through the independent demo doorway but not a solid wall', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/kexing')
  const canvas = await ready(page)
  await button(page, 'Indoor demo').click()
  await expect(heading(page)).toHaveText('D00 · Demo ground floor')
  await expect(page.getByText(/No room, doorway, furniture or route corresponds/)).toBeVisible()
  await button(page, 'Start outside').click()
  await expect(canvas).toHaveAttribute('data-mode', 'walk')
  await expect.poll(() => locate(page)).toEqual([0, 1.65, 13])
  await page.getByRole('slider', { name: /Movement speed/ }).fill('0.5')
  await canvas.focus()
  await walkUntil(page, 'w', ([, , z]) => z < 6.5, true)
  await expect(page.locator('.breadcrumb')).toContainText('Corridor')
  await walkUntil(page, 'a', ([x]) => x < -1.24)
  await page.keyboard.down('a')
  await page.waitForTimeout(390)
  await page.keyboard.up('a')
  const [x, , z] = await locate(page)
  expect(x).toBeGreaterThan(-1.45)
  expect(z).toBeGreaterThan(4.9)

  await page.keyboard.press('Escape')
  await expect(canvas).toHaveAttribute('data-mode', 'orbit')
  const search = page.getByRole('searchbox', { name: 'Room, ID, type or area' })
  await search.fill('D102')
  await page.getByRole('button', { name: /D102.*Meeting room/ }).click()
  await expect(heading(page)).toHaveText('Meeting room')
  await button(page, '2D plan').click()
  const plan = page.getByTestId('kexing-plan')
  await plan.getByRole('button', { name: 'D103 Lounge', exact: true }).press('Enter')
  await expect(heading(page)).toHaveText('Lounge')
  await button(page, '3D model').click()
  await button(page, 'Go to space').click()
  await expect.poll(() => locate(page)).toEqual([-2.45, 1.65, 4.15])
  await button(page, 'Fly').click()
  await walkUntil(page, 'e', ([, y]) => y > 2.15)
  await page.keyboard.press('Escape')
  await button(page, 'Section').click()
  await page.getByLabel('Cut axis').selectOption('z')
  await page.getByRole('slider', { name: 'Cut position' }).fill('.26')
  await expect(canvas).toHaveAttribute('data-mode', 'section')
  noErrors()
})

test('keeps the campus and demo navigable in 2D without WebGPU on mobile', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  await page.goto('/experiments/kexing')
  await expect(page.getByText('WebGPU unavailable · interactive 2D')).toBeVisible()
  const plan = page.getByTestId('kexing-plan')
  await expect(plan).toBeVisible()
  await button(page, 'Indoor demo').click()
  await plan.getByRole('button', { name: 'D101 Design studio', exact: true }).press('Enter')
  await expect(heading(page)).toHaveText('Design studio')
  await expect(button(page, 'First person')).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  noErrors()
})

test('loads only requested authorized floor geometry, with isolated 2D and component visibility', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  const requests = []
  const part = '0Z$test_Part'
  const square = [[0, 0], [6, 0], [6, 4], [0, 4]]
  const floors = [0, 1].map(index => {
    const id = `floor-${index}`
    return {
      id, name: `Fixture level ${index + 1}`, elevation: index * 4, height: 3.4, bounds: [0, 0, 6, 4],
      spaces: [{ id: `Space${index + 1}`, name: `Fixture room ${index + 1}`, boundary: square, height: 2.8 }],
      yRange: [index * 4, index * 4 + 2.8], assets: [fixtureAsset(`${id}.f32`, `${part}${index}`, index * 4)],
    }
  })
  await page.route('**/kexing/models/index.json', route => route.fulfill({
    json: { schema: 1, models: [{ buildingId: 'way/456347491', version: 'fixture' }] },
  }))
  await page.route('**/kexing/models/456347491/fixture/*', async route => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1)
    if (file === 'manifest.json') {
      await route.fulfill({ json: {
        schema: 2, buildingId: 'way/456347491', version: 'fixture', accuracy: 'A', updated: campus.updated.slice(0, 10),
        source: { ...fixtureSource, kind: 'as-built-bim', format: 'ifc' },
        anchor: [113.93792, 22.55185], datum: 0, yaw: 0, sourceOrigin: [0, 0, 0],
        bounds: [0, 0, 6, 4], yRange: [0, 6.8], floors, exterior: [], textures: {},
        materials: [fallbackMaterial, { ...fallbackMaterial, origin: 'ifc-surface', color: [.66, .52, .31, 1] }],
      } })
      return
    }
    requests.push(file)
    await route.fulfill({ body: trianglesAt(file === 'floor-1.f32' ? 4 : 0), contentType: 'application/octet-stream' })
  })
  await page.goto('/experiments/kexing')
  const canvas = await ready(page)
  expect(requests).toEqual([])
  await button(page, 'Building A').click()
  await button(page, 'fixture').click()
  await expect(heading(page)).toHaveText('Fixture level 1')
  await expect(button(page, 'First person')).toBeDisabled()
  expect(requests).toEqual(['floor-0.f32'])
  await page.getByText('Model components · 1').click()
  const toggle = page.getByRole('checkbox', { name: /0Z\$test_Part0/ })
  await expect(toggle).toBeChecked()
  await expect.poll(async () => (await pixels(canvas)).data.some((channel, i) => i % 4 === 0 && channel > 105)).toBe(true)
  const visible = await pixels(canvas)
  await toggle.uncheck()
  await expect.poll(async () => changedPixels(visible, await pixels(canvas))).toBeGreaterThan(1000)
  await toggle.check()
  await page.getByRole('checkbox', { name: 'Also show floor: Fixture level 2' }).click()
  await expect.poll(() => requests).toEqual(['floor-0.f32', 'floor-1.f32'])
  await expect(page.getByText('Model components · 2')).toBeVisible()
  await button(page, 'Fixture level 2').click()
  await expect(heading(page)).toHaveText('Fixture level 2')
  await button(page, '2D plan').click()
  await page.getByTestId('kexing-plan').getByRole('button', { name: 'Space2 Fixture room 2' }).press('Enter')
  await expect(heading(page)).toHaveText('Fixture room 2')
  expect(requests).toHaveLength(2)
  await button(page, 'Mapped campus').click()
  await expect(heading(page)).toHaveText('Campus overview')
  noErrors()
})

test('renders checked PBR maps, picks source geometry and releases texture allocations', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.addInitScript(() => {
    const destroyed = GPUTexture.prototype.destroy
    window.releasedKexingTextures = 0
    GPUTexture.prototype.destroy = function () {
      if (this.label === 'Kexing reviewed source texture') window.releasedKexingTextures++
      return destroyed.call(this)
    }
  })
  const texture = new PNG({ width: 8, height: 8 })
  for (let i = 0; i < texture.data.length; i += 4) texture.data.set([240, 21, 28, 255], i)
  const png = PNG.sync.write(texture)
  const textureHash = sha256(png)
  const file = `tex-${textureHash.slice(0, 24)}.png`
  const asset = fixtureAsset('exterior-0.f32', 'mesh-0', 0)
  asset.parts[0].type = 'Mesh'
  const updated = campus.updated.slice(0, 10)
  const tags = { buildingId: 'way/456347491', version: 'texture-fixture' }
  const counts = { elements: 1, rendered: 1, spaces: null, outlines: null, walls: null, doors: null, windows: null, styled: 1, textured: 1 }
  const requests = []
  await page.route('**/kexing/models/index.json', route => route.fulfill({ json: { schema: 1, models: [tags] } }))
  await page.route('**/kexing/models/456347491/texture-fixture/*', async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)
    requests.push(name)
    if (name === 'manifest.json') {
      return route.fulfill({ json: {
        schema: 2, ...tags, accuracy: 'C', updated, source: { ...fixtureSource, kind: 'mesh', format: 'glb' },
        anchor: [113.93792, 22.55185], datum: 0, yaw: 0, sourceOrigin: [0, 0, 0],
        bounds: [0, 0, 6, 4], yRange: [0, 2.8], floors: [], exterior: [asset],
        materials: [fallbackMaterial, { ...fallbackMaterial, origin: 'gltf-source', color: [1, 1, 1, 1],
          maps: { baseColor: file }, emissive: [0, 0, 0], doubleSided: false }],
        textures: { [file]: { bytes: png.length, sha256: textureHash, width: 8, height: 8 } },
      } })
    }
    if (name === 'quality.json') return route.fulfill({ json: {
      schema: 1, ...tags, updated, sourceSha256: fixtureSource.sha256, buildingCount: null, sourceMaterialCount: null,
      sourceTextureCount: null, renderTextureCount: 1, coordinates: { sourceToMetre: 1, sourceAxes: 'Y-up', renderAxes: 'Y-up' },
      scopes: { building: { counts, metrics: { extentY: 2.8 } } },
      measurements: [{ scope: 'building', metric: 'extentY', source: 'Operator figure only', method: 'Published reference',
        status: 'unverified', reference: 'reference-only', value: 200, unit: 'm', date: updated,
        model: 2.8, referenceValue: 200, absoluteError: null, relativeError: null }],
    } })
    if (name === file) return route.fulfill({ body: png, contentType: 'image/png' })
    return route.fulfill({ body: trianglesAt(0), contentType: 'application/octet-stream' })
  })
  await page.goto('/experiments/kexing')
  const canvas = await ready(page)
  expect(requests).toEqual([])
  await button(page, 'Building A').click()
  await button(page, 'texture-fixture').click()
  await expect(page.getByText('Source textures loaded')).toBeVisible()
  await expect(button(page, 'First person')).toBeDisabled()
  expect(requests).toEqual(['manifest.json', asset.file, file])
  const red = await pixels(canvas)
  await page.getByRole('checkbox', { name: 'Source materials' }).uncheck()
  await expect.poll(async () => changedPixels(red, await pixels(canvas))).toBeGreaterThan(1500)
  await expect.poll(() => page.evaluate(() => window.releasedKexingTextures)).toBe(1)
  await page.getByRole('checkbox', { name: 'Source materials' }).check()
  await expect(page.getByText('Source textures loaded')).toBeVisible()
  await button(page, 'Top view').click()
  const frame = await canvas.boundingBox()
  await canvas.click({ position: { x: frame.width / 2, y: frame.height / 2 } })
  await expect(heading(page)).toHaveText('Mesh')
  await expect(page.getByRole('complementary', { name: 'Object inspector' }).getByText('mesh-0', { exact: true }).first()).toBeVisible()
  await page.locator('.audit > summary').click()
  await button(page, '1:1 model quality').click()
  await page.getByRole('checkbox', { name: 'Whole building' }).check()
  await expect(page.getByText('Geometry-only source')).toBeVisible()
  await expect(page.getByText(/Unverified · Reference only/)).toBeVisible()
  await button(page, 'Mapped campus').click()
  await expect.poll(() => page.evaluate(() => window.releasedKexingTextures)).toBe(2)
  noErrors()
})

test('discloses source limits and keeps photo alignment local to the selected building', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/kexing')
  await ready(page)
  await page.locator('.audit > summary').click()
  await expect(page.getByText('Stopped · manual authorization')).toBeVisible()
  await expect(page.getByRole('link', { name: /Qianhai Kexing Science Park/ })).toBeVisible()
  await button(page, '1:1 model quality').click()
  await expect(page.getByText('Awaiting engineering data')).toBeVisible()
  await expect(page.getByText(/Unverified · No matching as-built measurement/)).toBeVisible()
  await page.locator('.compare > summary').click()
  await expect(page.getByLabel('Choose a local image')).toBeDisabled()
  await button(page, 'Building A').click()
  await page.getByRole('checkbox', { name: /removed private information/ }).check()
  const image = new PNG({ width: 5, height: 5 })
  image.data.fill(130)
  await page.getByLabel('Choose a local image').setInputFiles({ name: 'test-photo.png', mimeType: 'image/png', buffer: PNG.sync.write(image) })
  await page.getByRole('checkbox', { name: 'Overlay in 3D viewport' }).check()
  await expect(page.getByTestId('kexing-photo-overlay')).toHaveAttribute('src', /^blob:/)
  await page.getByRole('slider', { name: 'Opacity' }).fill('.35')
  await expect(page.getByTestId('kexing-photo-overlay')).toHaveCSS('opacity', '0.35')
  await page.getByLabel('Observed differences').fill('Synthetic visual note')
  await expect(page.getByText('Local visual comparison noted')).toBeVisible()
  await button(page, 'Record viewer pose').click()
  await expect(page.getByText('Viewer pose recorded in local metre coordinates.')).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await button(page, 'Export local comparison note').click()
  const download = await downloadPromise
  const note = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(note).toMatchObject({ mode: 'manual-visual-only', target: { buildingId: 'way/456347491' },
    notes: 'Synthetic visual note', alignment: { opacity: .35 } })
  await button(page, '2D plan').click()
  await expect(page.getByTestId('kexing-photo-overlay')).toHaveCount(0)
  await button(page, '3D model').click()
  await button(page, 'Building B').click()
  await expect(page.getByTestId('kexing-photo-overlay')).toHaveCount(0)
  await expect(page.getByText('Local visual comparison noted')).toHaveCount(0)
  noErrors()
})
