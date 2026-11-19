import { expect, test } from '@playwright/test'
import { changedPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('renders the same studio with real raster, specular-ray and diffuse-path passes', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/ray-tracing')
  const canvas = await readyCanvas(page)
  const mode = page.getByRole('combobox', { name: 'Render Mode' })
  const readout = page.locator('.scene-readout')
  const pause = page.getByRole('button', { name: 'Pause', exact: true })
  const resume = page.getByRole('button', { name: 'Resume', exact: true })
  await pause.click()
  const traced = await pixels(canvas)
  await mode.selectOption({ label: 'Rasterization' })
  await expect(readout).toHaveText('Rasterization')
  await expect(page.getByRole('slider', { name: /Ray Bounces/ })).toBeDisabled()
  expect(changedPixels(traced, await pixels(canvas))).toBeGreaterThan(10000)

  await mode.selectOption({ label: 'Path Tracing' })
  await expect(readout).toContainText('Path Tracing · 2 spp')
  await expect(page.getByRole('switch', { name: 'Animate lights' })).toBeDisabled()
  const firstPass = await pixels(canvas)
  expect(changedPixels(traced, firstPass)).toBeGreaterThan(9000)
  await resume.click()
  const samples = async () => Number((await readout.innerText()).match(/(\d+) spp/)?.[1] ?? 0)
  await expect.poll(samples).toBeGreaterThan(8)
  await pause.click()
  const accumulated = await pixels(canvas)
  expect(changedPixels(firstPass, accumulated)).toBeGreaterThan(7000)
  expect(changedPixels(accumulated, await pixels(canvas))).toBe(0)

  await page.getByRole('slider', { name: /Samples Per Pixel/ }).press('Home')
  await expect(readout).toContainText('Path Tracing · 1 spp')
  await page.getByRole('slider', { name: /Ray Bounces/ }).press('Home')
  await expect(readout).toContainText('0 bounces')
  expect(changedPixels(accumulated, await pixels(canvas))).toBeGreaterThan(10000)
  noErrors()
})

test('changes traced materials, reflected and refracted energy, soft shadows and resolution', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.addInitScript(() => {
    const create = GPUDevice.prototype.createTexture
    GPUDevice.prototype.createTexture = function (descriptor) {
      const texture = create.call(this, descriptor)
      if (descriptor.label === 'Gallery render resolution') window.galleryWidth = texture.width
      return texture
    }
  })
  await page.goto('/experiments/ray-tracing')
  const canvas = await readyCanvas(page)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  let previous = await pixels(canvas)
  const material = page.getByRole('combobox', { name: 'Hero Material' })
  for (const label of ['Gold', 'Frosted Glass', 'Matte']) {
    await material.selectOption({ label })
    const next = await pixels(canvas)
    expect(changedPixels(previous, next)).toBeGreaterThan(4000)
    previous = next
  }
  await page.getByRole('slider', { name: 'IOR' }).press('End')
  const bent = await pixels(canvas)
  expect(changedPixels(previous, bent)).toBeGreaterThan(3000)
  await page.getByRole('slider', { name: /Reflection Intensity/ }).press('Home')
  const unreflected = await pixels(canvas)
  expect(changedPixels(bent, unreflected)).toBeGreaterThan(4000)
  await page.getByRole('combobox', { name: 'Shadow Quality' }).selectOption({ label: 'Off' })
  expect(changedPixels(unreflected, await pixels(canvas))).toBeGreaterThan(3000)
  const width = await page.evaluate(() => window.galleryWidth)
  const resolution = page.getByText('GPU resolution', { exact: true }).locator('..').locator('dd')
  await expect(resolution).toContainText(`${width} ×`)
  await page.getByRole('slider', { name: /Render Resolution/ }).press('Home')
  await expect.poll(() => page.evaluate(() => window.galleryWidth)).toBeLessThan(width * .6)
  await expect(resolution).toContainText(`${await page.evaluate(() => window.galleryWidth)} ×`)
  noErrors()
})
