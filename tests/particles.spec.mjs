import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('GPU particle controls reach one million, react to input and reset', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments')
  await page.getByRole('link', { name: /GPU Particle Universe/ }).click()
  const canvas = await readyCanvas(page)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const initial = await pixels(canvas)
  expect(countPixels(initial, (r, g, b) => b > 120 && b > r * 1.1)).toBeGreaterThan(1200)

  await page.getByRole('combobox', { name: 'Color palette' }).selectOption({ label: 'Solar flare' })
  const flame = await pixels(canvas)
  expect(countPixels(flame, (r, g, b) => r > 110 && r > b * 1.3)).toBeGreaterThan(1000)
  await page.getByRole('combobox', { name: 'Particle distribution' }).selectOption({ label: 'Twin spiral' })
  expect(changedPixels(flame, await pixels(canvas))).toBeGreaterThan(6000)

  await page.getByRole('switch', { name: 'Adaptive density' }).uncheck()
  const count = page.getByRole('slider', { name: /Particle count/ })
  await count.press('End')
  await expect(page.getByText('1,000,000 particles', { exact: true })).toBeVisible()
  expect(countPixels(await pixels(canvas), (r, g, b) => r > 80 && r > b * 1.3)).toBeGreaterThan(1000)
  await count.press('Home')
  await expect(page.getByText('10,000 particles', { exact: true })).toBeVisible()

  await page.getByRole('combobox', { name: 'Particle distribution' }).selectOption({ label: 'Orbital ring' })
  await page.getByRole('slider', { name: /Simulation speed/ }).press('End')
  const beforeBurst = await pixels(canvas)
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await canvas.click({ position: { x: beforeBurst.width * .66, y: beforeBurst.height * .52 } })
  await expect.poll(async () => changedPixels(beforeBurst, await pixels(canvas))).toBeGreaterThan(4000)

  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Color palette' })).toHaveValue('0')
  await expect(page.getByRole('switch', { name: 'Adaptive density' })).toBeChecked()
  await expect(count).toHaveValue('240000')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Experiments.' })).toBeVisible()
  noErrors()
})

test('the particle canvas resizes and exits fullscreen', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/particles')
  const canvas = await readyCanvas(page)
  const before = await canvas.evaluate(element => element.clientWidth)
  await page.getByRole('button', { name: 'Enter fullscreen' }).click()
  await expect.poll(() => canvas.evaluate(element => element.width)).toBeGreaterThan(before + 100)
  await page.getByRole('button', { name: 'Exit fullscreen' }).click()
  await expect.poll(() => canvas.evaluate(element => element.clientWidth)).toBe(before)
  await expect(canvas).toHaveAttribute('data-gpu-state', 'ready')
  noErrors()
})
