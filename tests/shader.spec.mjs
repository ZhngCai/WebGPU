import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('switches distinct live WGSL material pipelines and updates their mesh parameters', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/shader')
  const canvas = await readyCanvas(page)
  const preset = page.getByRole('combobox', { name: 'Shader preset' })
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const spectral = await pixels(canvas)
  expect(countPixels(spectral, (r, g, b) => Math.max(r, g, b) > 115)).toBeGreaterThan(6000)

  await preset.selectOption({ label: 'Contour Bands' })
  await expect(page.locator('.scene-readout')).toHaveText('Contour Bands')
  const contour = await pixels(canvas)
  expect(changedPixels(spectral, contour)).toBeGreaterThan(10000)
  await page.getByRole('slider', { name: /Pattern frequency/ }).press('End')
  const dense = await pixels(canvas)
  expect(changedPixels(contour, dense)).toBeGreaterThan(6500)

  await preset.selectOption({ label: 'Iridescent Alloy' })
  await expect(page.locator('.scene-readout')).toHaveText('Iridescent Alloy')
  const alloy = await pixels(canvas)
  expect(changedPixels(alloy, dense)).toBeGreaterThan(10000)
  await page.getByRole('switch', { name: 'Surface deformation' }).uncheck()
  expect(changedPixels(alloy, await pixels(canvas))).toBeGreaterThan(4500)
  const frozen = await pixels(canvas)
  await page.getByRole('slider', { name: /Animation rate/ }).press('End')
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect.poll(async () => changedPixels(frozen, await pixels(canvas))).toBeGreaterThan(12000)

  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(preset).toHaveValue('0')
  noErrors()
})
