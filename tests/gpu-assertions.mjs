import { expect } from '@playwright/test'
import { PNG } from 'pngjs'

export function watchBrowserErrors(page) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return () => expect(errors).toEqual([])
}

export async function readyCanvas(page) {
  const canvas = page.locator('canvas[data-gpu-state]')
  await expect.poll(async () => {
    const state = await canvas.getAttribute('data-gpu-state')
    const notice = state === 'failed' || state === 'unavailable'
      ? await page.locator('.gpu-notice').innerText()
      : ''
    return notice || state
  }, { timeout: 15000 }).toBe('ready')
  return canvas
}

export async function pixels(canvas) {
  return PNG.sync.read(await canvas.screenshot({ animations: 'disabled', scale: 'css' }))
}

export function countPixels(image, predicate) {
  let count = 0
  for (let i = 0; i < image.data.length; i += 4) {
    if (predicate(image.data[i], image.data[i + 1], image.data[i + 2])) count++
  }
  return count
}

export function changedPixels(first, second, tolerance = 10) {
  expect([second.width, second.height]).toEqual([first.width, first.height])
  let count = 0
  for (let i = 0; i < first.data.length; i += 4) {
    const diff = Math.abs(first.data[i] - second.data[i])
      + Math.abs(first.data[i + 1] - second.data[i + 1])
      + Math.abs(first.data[i + 2] - second.data[i + 2])
    if (diff > tolerance) count++
  }
  return count
}
