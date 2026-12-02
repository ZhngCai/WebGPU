import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { changedPixels, pixels, watchBrowserErrors } from './gpu-assertions.mjs'

const campus = JSON.parse(await readFile(new URL('../public/kexing/campus.json', import.meta.url), 'utf8'))
const catalog = JSON.parse(await readFile(new URL('../public/kexing/models/index.json', import.meta.url), 'utf8'))
const button = (page, name) => page.getByRole('button', { name, exact: true })
const heading = page => page.getByRole('complementary', { name: 'Object inspector' }).getByRole('heading')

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
  const boxTriangles = [
    [0, 0, 0], [6, 0, 0], [6, 0, 4], [0, 0, 0], [6, 0, 4], [0, 0, 4],
    [0, 0, 0], [0, 2.8, 0], [6, 2.8, 0], [0, 0, 0], [6, 2.8, 0], [6, 0, 0],
  ]
  const trianglesAt = height => Buffer.from(new Float32Array(boxTriangles.flatMap(([x, y, z], index) =>
    [x, y + height, z, ...(index < 6 ? [0, 1, 0] : [0, 0, 1]), .66, .52, .31, 0, .7, 0, 0])).buffer)
  const floors = [0, 1].map(index => {
    const id = `floor-${index}`
    return {
      id, name: `Fixture level ${index + 1}`, elevation: index * 4, height: 3.4, bounds: [0, 0, 6, 4],
      spaces: [{ id: `Space${index + 1}`, name: `Fixture room ${index + 1}`, boundary: square, height: 2.8 }],
      asset: { file: `${id}.f32`, bytes: trianglesAt(index * 4).length, parts: [{ id: `${part}${index}`, type: 'IfcWall', first: 0, count: boxTriangles.length }] },
    }
  })
  await page.route('**/kexing/models/index.json', route => route.fulfill({
    json: { schema: 1, models: [{ buildingId: 'way/456347491', version: 'fixture' }] },
  }))
  await page.route('**/kexing/models/456347491/fixture/*', async route => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1)
    if (file === 'manifest.json') {
      await route.fulfill({ json: {
        schema: 1, buildingId: 'way/456347491', version: 'fixture', accuracy: 'A', updated: campus.updated.slice(0, 10),
        source: { name: 'Synthetic fixture only' }, anchor: [113.93792, 22.55185], datum: 0,
        bounds: [0, 0, 6, 4], yRange: [0, 6.8], floors,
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
  await expect.poll(async () => (await pixels(canvas)).data.some((channel, i) => i % 4 === 0 && channel > 180)).toBe(true)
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
