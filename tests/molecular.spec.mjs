import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { changedPixels, countPixels, pixels, readyCanvas, watchBrowserErrors } from './gpu-assertions.mjs'

test('bundles sourced conformers and crystal structures with consistent covalent connectivity', () => {
  const data = JSON.parse(readFileSync(new URL('../src/experiments/molecular/molecules.json', import.meta.url)))
  const counts = [{ O: 1, H: 2 }, { C: 1, O: 2 }, { C: 1, H: 4 }, { N: 1, H: 3 },
    { C: 6, H: 6 }, { C: 8, H: 10, N: 4, O: 2 }, { C: 6, H: 12, O: 6 }]
  expect(data).toHaveLength(9)
  for (const [index, molecule] of data.entries()) {
    const elementCounts = {}
    const connected = new Set()
    for (const [element] of molecule.atoms) elementCounts[element] = (elementCounts[element] ?? 0) + 1
    if (index < counts.length) expect(elementCounts).toEqual(counts[index])
    for (const [a, b, order] of molecule.bonds) {
      const [, x, y, z] = molecule.atoms[a]
      const [, xx, yy, zz] = molecule.atoms[b]
      const distance = Math.hypot(x - xx, y - yy, z - zz)
      expect(distance).toBeGreaterThan(.72)
      expect(distance).toBeLessThan(2.4)
      expect([1, 1.5, 2, 3]).toContain(order)
      connected.add(a).add(b)
    }
    expect(connected.size).toBe(molecule.atoms.length)
  }
  expect(data[4].bonds.filter(([, , order]) => order === 1.5)).toHaveLength(6)
  expect(data[7].ribbons.map(strand => strand.length)).toEqual([12, 12])
  expect([...new Set(data[8].ribbons[0].map(([, type]) => type))].sort()).toEqual([0, 1, 2])
})

test('renders all nine structures and switches between all five representations', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/molecular')
  const canvas = await readyCanvas(page)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const molecule = page.getByRole('combobox', { name: 'Molecule', exact: true })
  const mode = page.getByRole('combobox', { name: 'Display Mode' })
  const names = ['Water', 'Carbon dioxide', 'Methane', 'Ammonia', 'Benzene', 'Caffeine', 'Glucose', 'DNA Double Helix', 'Protein Structure']
  for (const [index, name] of names.entries()) {
    await molecule.selectOption(String(index))
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect.poll(async () => countPixels(await pixels(canvas), (r, g, b) => Math.max(r, g, b) > 105)).toBeGreaterThan(850)
  }
  let previous = await pixels(canvas)
  for (const label of ['Space Filling', 'Wireframe', 'Ribbon', 'Electron Cloud']) {
    await mode.selectOption({ label })
    await expect(page.locator('.scene-readout')).toContainText(label)
    const next = await pixels(canvas)
    expect(changedPixels(previous, next)).toBeGreaterThan(2500)
    previous = next
  }
  await mode.selectOption({ label: 'Ribbon' })
  await molecule.selectOption('0')
  await expect(mode).toHaveValue('0')
  noErrors()
})

test('picks atoms and bond orders, filters elements, labels atoms, and orbits', async ({ page }) => {
  const noErrors = watchBrowserErrors(page)
  await page.goto('/experiments/molecular')
  const canvas = await readyCanvas(page)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view' }).click()
  const { width, height } = await canvas.boundingBox()
  const at = (x, y) => canvas.click({ position: { x: width * x, y: height * y } })
  const selection = page.locator('.inspection [role="status"]')
  const before = await pixels(canvas)
  await at(.5, .5)
  await expect(selection).toContainText('Oxygen (O)')
  expect(changedPixels(before, await pixels(canvas))).toBeGreaterThan(1000)
  const selectionFrame = await pixels(canvas)
  await page.getByRole('switch', { name: 'Show Hydrogen' }).uncheck()
  expect(changedPixels(selectionFrame, await pixels(canvas))).toBeGreaterThan(2000)
  const noHydrogens = await pixels(canvas)
  await page.getByRole('switch', { name: 'Show Labels' }).check()
  expect(changedPixels(noHydrogens, await pixels(canvas))).toBeGreaterThan(55)
  await page.getByRole('combobox', { name: 'Hide element' }).selectOption({ label: 'Oxygen' })
  await expect(selection).toContainText('Click an atom or bond')

  await page.getByRole('combobox', { name: 'Molecule', exact: true }).selectOption('1')
  await page.getByRole('combobox', { name: 'Hide element' }).selectOption('0')
  await page.getByRole('slider', { name: /Atom Size/ }).press('Home')
  await expect(page.getByRole('heading', { name: 'Carbon dioxide' })).toBeVisible()
  await at(.56, .5)
  await expect(selection).toContainText(/Double bond .* order 2/)
  await canvas.hover()
  const fixed = await pixels(canvas)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => changedPixels(fixed, await pixels(canvas))).toBeGreaterThan(1600)
  const { x, y } = await canvas.boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width * .64, y + height * .43, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => changedPixels(fixed, await pixels(canvas))).toBeGreaterThan(2400)
  noErrors()
})
