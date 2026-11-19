import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('renders and interacts with the native WebGPU orbital field', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/')
  const canvas = await readyCanvas(page)
  await expect(page.getByText('LIVE ON WEBGPU')).toBeVisible()
  const initial = await pixels(canvas)
  expect(countPixels(initial, (r, g, b) => b > 115 && b > r * 1.08)).toBeGreaterThan(750)
  await canvas.hover({ position: { x: initial.width * .7, y: initial.height * .42 } })
  await expect.poll(async () => changedPixels(initial, await pixels(canvas))).toBeGreaterThan(700)
  await page.getByRole('link', { name: 'Enter the Lab' }).click()
  await expect(page.getByRole('heading', { name: 'Experiments.' })).toBeVisible()
  await page.getByRole('link', { name: 'Technology', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Under the hood.' })).toBeVisible()
  noErrors()
})

test('the homepage still navigates without a WebGPU implementation', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'WebGPU is not available' })).toBeVisible()
  await page.getByRole('link', { name: 'Enter the Lab' }).click()
  await expect(page.getByRole('heading', { name: 'Experiments.' })).toBeVisible()
  noErrors()
})
