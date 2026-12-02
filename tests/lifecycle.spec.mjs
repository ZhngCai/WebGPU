import { expect, test } from '@playwright/test'
import { readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

function monitorGPU() {
  if (!navigator.gpu) return
  const sessions = []
  const devices = new WeakMap()
  const allocations = new WeakMap()
  const queues = new WeakMap()
  let latest
  let unconfigured = 0

  const requestDevice = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await requestDevice.apply(this, args)
    const session = { allocations: 0, releases: 0, submits: 0, destroyed: false }
    devices.set(device, session)
    queues.set(device.queue, session)
    sessions.push(session)
    latest = device
    return device
  }

  function trackResource(method, prototype) {
    const create = GPUDevice.prototype[method]
    GPUDevice.prototype[method] = function (...args) {
      const resource = create.apply(this, args)
      const session = devices.get(this)
      if (session) {
        session.allocations++
        allocations.set(resource, session)
      }
      return resource
    }
    const destroy = prototype.destroy
    prototype.destroy = function () {
      const session = allocations.get(this)
      if (session) {
        session.releases++
        allocations.delete(this)
      }
      return destroy.call(this)
    }
  }

  trackResource('createBuffer', GPUBuffer.prototype)
  trackResource('createTexture', GPUTexture.prototype)

  const destroy = GPUDevice.prototype.destroy
  GPUDevice.prototype.destroy = function () {
    const session = devices.get(this)
    if (session) session.destroyed = true
    return destroy.call(this)
  }

  const submit = GPUQueue.prototype.submit
  GPUQueue.prototype.submit = function (commands) {
    const session = queues.get(this)
    if (session) session.submits++
    return submit.call(this, commands)
  }

  const unconfigure = GPUCanvasContext.prototype.unconfigure
  GPUCanvasContext.prototype.unconfigure = function () {
    unconfigured++
    return unconfigure.call(this)
  }

  window.gpuProbe = {
    snapshot: () => ({ sessions, unconfigured }),
    loseDevice: () => latest.destroy(),
  }
}

test('leaving the homepage and each experiment releases its buffers, textures, canvas and device', async ({ page }) => {
  await page.addInitScript(monitorGPU)
  const noErrors = watchBrowserErrors(page)
  await page.goto('/')
  await readyCanvas(page)
  await page.getByRole('link', { name: 'Enter the Lab' }).click()
  const cards = page.locator('.experiment-card')
  const studies = 11
  await expect(cards).toHaveCount(studies)
  const queueTotals = []
  const recordExit = async () => {
    const { sessions } = await page.evaluate(() => window.gpuProbe.snapshot())
    queueTotals.push(sessions.at(-1).submits)
  }
  await recordExit()
  for (let i = 0; i < studies; i++) {
    await cards.nth(i).click()
    await readyCanvas(page)
    await page.keyboard.press('Escape')
    await expect(cards).toHaveCount(studies)
    await recordExit()
  }
  const { sessions, unconfigured } = await page.evaluate(() => window.gpuProbe.snapshot())
  expect(sessions).toHaveLength(studies + 1)
  expect(unconfigured).toBe(studies + 1)
  for (const [index, session] of sessions.entries()) {
    expect(session.destroyed).toBe(true)
    expect(session.allocations).toBeGreaterThan(1)
    expect(session.releases).toBe(session.allocations)
    expect(session.submits).toBeGreaterThan(0)
    expect(session.submits).toBe(queueTotals[index])
  }
  noErrors()
})

test('hidden tabs stop submitting GPU work and a lost device can be recreated', async ({ page }) => {
  await page.addInitScript(monitorGPU)
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/shader')
  await readyCanvas(page)
  const submissions = () => page.evaluate(() => window.gpuProbe.snapshot().sessions[0].submits)
  await expect.poll(submissions).toBeGreaterThan(2)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const last = await submissions()
  await page.evaluate(async () => {
    for (let i = 0; i < 10; i++) await new Promise(resolve => requestAnimationFrame(resolve))
  })
  expect(await submissions()).toBe(last)
  await page.evaluate(() => {
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(submissions).toBeGreaterThan(last)

  await page.evaluate(() => window.gpuProbe.loseDevice())
  await expect(page.getByRole('heading', { name: 'WebGPU could not start' })).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await readyCanvas(page)
  const { sessions } = await page.evaluate(() => window.gpuProbe.snapshot())
  expect(sessions).toHaveLength(2)
  expect(sessions[0].allocations).toBe(sessions[0].releases)
  expect(sessions[1].submits).toBeGreaterThan(0)
  noErrors()
})
