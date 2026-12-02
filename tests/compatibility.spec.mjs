import { expect, test } from '@playwright/test'
import { changedPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('shows a friendly notice when the browser cannot supply an adapter', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', {
    value: { requestAdapter: async () => null },
  }))
  await page.goto('/experiments/terrain')
  await expect(page.getByRole('heading', { name: 'WebGPU is not available' })).toBeVisible()
  await expect(page.getByText('The browser could not find a WebGPU adapter.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Experiments.' })).toBeVisible()
  noErrors()
})

test.describe('on a narrow touch viewport', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' })

  test('keeps the home and workbench within the viewport and reduces decorative motion', async ({ page }) => {
    const noErrors = watchBrowserErrors(page)
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto('/')
    const field = page.locator('canvas')
    await field.scrollIntoViewIfNeeded()
    const canvas = await readyCanvas(page)
    const width = () => page.evaluate(() => document.documentElement.scrollWidth)
    expect(await width()).toBe(320)
    const orbitalField = await pixels(canvas)
    expect(changedPixels(orbitalField, await pixels(canvas))).toBe(0)

    await page.getByRole('link', { name: 'Enter the Lab' }).tap()
    await page.getByRole('link', { name: /Real-time Lighting/ }).tap()
    await readyCanvas(page)
    expect(await width()).toBe(320)
    await page.getByRole('button', { name: 'Pause', exact: true }).tap()
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
    noErrors()
  })

  test('opens advanced studies from the home and keeps touch controls and telemetry accessible', async ({ page }) => {
    const noErrors = watchBrowserErrors(page)
    await page.setViewportSize({ width: 360, height: 780 })
    await page.goto('/')
    const advanced = page.getByRole('region', { name: 'From molecules to galaxies.' })
    await expect(advanced.locator('.experiment-card')).toHaveCount(6)
    await advanced.getByRole('link', { name: /Galaxy Generator/ }).tap()
    await readyCanvas(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    await page.getByRole('button', { name: 'Pause', exact: true }).tap()
    await expect(page.locator('.scene-metrics')).toContainText('Paused')
    await expect(page.locator('.scene-metrics')).toContainText('140,000')
    await page.getByRole('link', { name: 'Experiment index' }).tap()
    await expect(page.locator('.experiment-card')).toHaveCount(11)
    noErrors()
  })
})
