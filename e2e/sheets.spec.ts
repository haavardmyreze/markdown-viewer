import { box, expect, file, png, sheetTransform, test } from './fixtures'

const small = file('small.csv', 'name,city\nKåre,Tromsø\nØystein,Ås\n')
const large = file(
  'large.csv',
  `id,name,note\n${Array.from({ length: 30_000 }, (_, i) => `${i},Person ${i},${i === 25_000 ? 'needle' : 'hay'}`).join('\n')}`,
)

test('a small sheet pans, zooms at the pointer, and fits again', async ({ app, open }) => {
  await open(small)
  const cell = app.locator('.csv-table td', { hasText: 'Tromsø' })
  await expect(cell).toBeVisible()
  await app.waitForTimeout(200)
  const fitted = await sheetTransform(app)

  await app.mouse.move(700, 450)
  await app.mouse.wheel(30, 50)
  await expect.poll(async () => (await sheetTransform(app)).panY).toBeCloseTo(fitted.panY - 50)
  expect((await sheetTransform(app)).panX).toBeCloseTo(fitted.panX - 30)

  // The spot under the pointer stays there.
  const before = await sheetTransform(app)
  await app.keyboard.down('Control')
  await app.mouse.wheel(0, -100)
  await app.keyboard.up('Control')
  await expect.poll(async () => (await sheetTransform(app)).zoom).toBeGreaterThan(before.zoom)
  const after = await sheetTransform(app)
  expect((450 - after.panY) / after.zoom).toBeCloseTo((450 - before.panY) / before.zoom, 0)

  // The middle button drags.
  await app.mouse.down({ button: 'middle' })
  await app.mouse.move(740, 480, { steps: 4 })
  await app.mouse.up({ button: 'middle' })
  await expect.poll(async () => (await sheetTransform(app)).panX).toBeCloseTo(after.panX + 40)

  await app.keyboard.press('Control+=')
  await expect.poll(async () => (await sheetTransform(app)).zoom).toBeGreaterThan(after.zoom)

  await app.getByRole('button', { name: /settings/i }).first().click()
  await app.getByRole('button', { name: 'Fit', exact: true }).click()
  await expect.poll(async () => (await sheetTransform(app)).zoom).toBeCloseTo(fitted.zoom)
})

test('a large sheet draws only the rows in view, and search reaches the rest', async ({ app, open }) => {
  await open(large)
  await expect(app.locator('.csv-table td').first()).toBeVisible()
  expect(await app.locator('.csv-table td').count()).toBeLessThan(2000)

  await app.keyboard.press('/')
  await app.locator('.search-panel input').fill('needle')
  await app.locator('.search-panel button', { hasText: 'needle' }).first().click()
  const cell = app.locator('.csv-cell-active')
  await expect(cell).toHaveText('needle')
  await expect(cell).toBeInViewport()
})

test('a picture fits, zooms and pans', async ({ app, open }) => {
  await open(await png(app, 'photo.png', 3000, 2000))
  const canvas = app.locator('.image-display-canvas')
  await expect(canvas).toBeVisible()
  await expect.poll(async () => (await box(canvas)).width).toBeLessThan(1440)
  await app.waitForTimeout(200)
  const fitted = await sheetTransform(app)

  await app.mouse.move(600, 400)
  await app.keyboard.down('Control')
  await app.mouse.wheel(0, -300)
  await app.keyboard.up('Control')
  await expect.poll(async () => (await sheetTransform(app)).zoom).toBeGreaterThan(fitted.zoom)
  const zoomed = await sheetTransform(app)

  await app.mouse.wheel(20, 30)
  await expect.poll(async () => (await sheetTransform(app)).panY).toBeCloseTo(zoomed.panY - 30)

  // It can never be flung out of sight.
  await app.mouse.wheel(0, 90_000)
  await app.waitForTimeout(100)
  await expect(canvas).toBeInViewport()
})
