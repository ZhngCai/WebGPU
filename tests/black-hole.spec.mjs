import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('bends background light, integrates dust and responds to presets and orbit controls', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.addInitScript(() => {
    const destroy = GPUDevice.prototype.destroy
    window.destroyedDevices = 0
    GPUDevice.prototype.destroy = function () {
      window.destroyedDevices++
      return destroy.call(this)
    }
  })
  await page.goto('/experiments/black-hole')
  const canvas = await readyCanvas(page)
  const pause = page.getByRole('button', { name: 'Pause', exact: true })
  await pause.click()
  const accretion = await pixels(canvas)
  expect(countPixels(accretion, (r, g, b) => r > 115 && r > b * 1.25)).toBeGreaterThan(3500)
  await page.getByRole('slider', { name: /Lensing strength/ }).press('Home')
  expect(changedPixels(accretion, await pixels(canvas))).toBeGreaterThan(12000)

  const preset = page.getByRole('combobox', { name: 'Scene preset' })
  await preset.selectOption({ label: 'Stellar Black Hole' })
  await expect(page.locator('.scene-readout')).toHaveText('16,000 dust particles')
  const stellar = await pixels(canvas)
  expect(countPixels(stellar, (r, g, b) => b > 105 && b > r * 1.25)).toBeGreaterThan(2500)
  await page.getByRole('slider', { name: /Dust particles/ }).press('End')
  await expect(page.locator('.scene-readout')).toHaveText('60,000 dust particles')

  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  const rotating = await pixels(canvas)
  await expect.poll(async () => changedPixels(rotating, await pixels(canvas))).toBeGreaterThan(2400)
  await pause.click()
  const beforeZoom = await pixels(canvas)
  await canvas.hover()
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => changedPixels(beforeZoom, await pixels(canvas))).toBeGreaterThan(10000)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Experiments.' })).toBeVisible()
  expect(await page.evaluate(() => window.destroyedDevices)).toBe(1)
  noErrors()
})
