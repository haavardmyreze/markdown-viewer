import { box, expect, home, pdf, test } from './fixtures'

const pages = Array.from({ length: 60 }, (_, index) =>
  index === 0
    ? { width: 295, height: 369, text: 'A small cover' }
    : { width: 576, height: 720, text: index === 41 ? 'The needle is here' : `Body text ${index + 1}` },
)
const book = pdf('book.pdf', pages)

test('pages of different sizes share one width, and only a few are drawn', async ({ app, open }) => {
  await open(book)
  await expect(app.locator('.pdf-page canvas').first()).toBeVisible()

  const widths = await app
    .locator('.pdf-page')
    .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)))
  expect(new Set(widths).size).toBe(1)
  expect(widths[0]).toBeLessThan(1440)

  for (const part of [0.3, 0.6, 1]) {
    await app.evaluate((at) => scrollTo(0, document.documentElement.scrollHeight * at), part)
    await app.waitForTimeout(200)
    expect(await app.locator('canvas').count()).toBeLessThan(10)
  }
  await expect(app.locator('.pdf-page-control input')).toHaveValue('60')
})

test('search finds a page far away and marks the words', async ({ app, open }) => {
  await open(book)
  await expect(app.locator('.pdf-page canvas').first()).toBeVisible()
  await app.keyboard.press('/')
  await app.locator('.search-panel input').fill('needle')
  await expect(app.getByText('1 matching page')).toBeVisible()
  await app.keyboard.press('Enter')

  const hit = app.locator('.pdf-search-hit')
  await expect(hit).toHaveText('needle')
  await expect(hit).toBeInViewport()
})

test('reopening returns to the same page and keeps comments', async ({ app, open }) => {
  await open(book)
  const line = app.locator('.pdf-text-layer span', { hasText: 'A small cover' })
  await expect(line).toBeVisible()

  const { x, y, width, height } = await box(line)
  await app.mouse.move(x + 2, y + height / 2)
  await app.mouse.down()
  await app.mouse.move(x + width - 2, y + height / 2, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Comment', exact: true }).last().click()
  await app.locator('.comment-compose-input').fill('On the cover')
  await app.locator('.comment-primary-button').click()
  await expect(app.locator('.pdf-comment-hit').first()).toBeVisible()

  await app.locator('.pdf-page-control input').fill('30')
  await app.keyboard.press('Enter')
  await expect(app.locator('.pdf-text-layer', { hasText: 'Body text 30' })).toBeInViewport()
  await app.waitForTimeout(600)
  await home(app)

  await open(book)
  await expect(app.locator('.pdf-text-layer', { hasText: 'Body text 30' })).toBeInViewport()
  await app.locator('.pdf-page-control input').fill('1')
  await app.keyboard.press('Enter')
  await app.locator('.pdf-comment-hit').first().click()
  await expect(app.locator('.comment-card-body')).toHaveText('On the cover')
})
