import type { Page } from '@playwright/test'
import { box, expect, file, home, press, test } from './fixtures'

const filler = 'Plain words to give the page some length to scroll through.\n\n'.repeat(25)
const book = file(
  'book.md',
  `# Book\n\n## Summary\n\nFirst apricot.\n\n${filler}## Middle\n\nSecond apricot.\n\n${filler}## Summary\n\nThird apricot.\n\n${filler}`,
)

const headingIds = (app: Page) =>
  app.locator('.doc-col :is(h1, h2)').evaluateAll((all) => all.map((el) => el.id))

async function choose(app: Page, name: string) {
  const option = app.getByRole('button', { name, exact: true })
  if (!(await option.isVisible())) {
    await press(app.getByRole('button', { name: /settings/i }).first())
  }
  await press(option)
}

test('headings keep the same ids in every view', async ({ app, open }) => {
  await open(book)
  await expect(app.locator('.doc-col h2')).toHaveCount(3)
  const ids = await headingIds(app)
  expect(new Set(ids).size).toBe(4)

  await choose(app, 'Cards')
  await expect(app.locator('.paper-card')).not.toHaveCount(0)
  expect(await headingIds(app)).toEqual(ids)

  await choose(app, 'Pages')
  await expect.poll(() => app.locator('.doc-col .paper-page').count()).toBeGreaterThan(1)
  expect(await headingIds(app)).toEqual(ids)

  // Nothing is cut off at the bottom of a page.
  const overflow = await app
    .locator('.doc-col .paper-page .page-body')
    .evaluateAll((all) => all.filter((el) => el.scrollHeight > el.clientHeight + 2).length)
  expect(overflow).toBe(0)
})

test('find steps through every match', async ({ app, open }) => {
  await open(book)
  await expect(app.locator('.doc-col h2')).toHaveCount(3)
  await app.keyboard.press('/')
  await app.locator('.search-panel input').fill('apricot')
  await expect(app.locator('mark.find-highlight')).toHaveCount(3)
  await expect(app.locator('mark.find-current')).toBeInViewport()

  const first = await app.locator('mark.find-current').evaluate((el) => el.closest('p')?.textContent)
  await app.locator('.search-panel input').press('Enter')
  await expect
    .poll(() => app.locator('mark.find-current').evaluate((el) => el.closest('p')?.textContent))
    .not.toBe(first)

  // As many matches as before, but new ones.
  await app.locator('.search-panel input').fill('apri')
  await expect(app.locator('mark.find-current')).toHaveText('apri')

  await app.locator('.search-panel input').fill('')
  await expect(app.locator('mark.find-highlight')).toHaveCount(0)
})

test('zoom and view changes keep the place, and so does reopening', async ({ app, open }) => {
  await open(book)
  const middle = app.locator('.doc-col h2', { hasText: 'Middle' })
  await expect(middle).toBeAttached()
  await app.waitForTimeout(1300)
  await middle.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await app.waitForTimeout(300)

  const before = await box(middle)
  await app.keyboard.press('Control+=')
  await expect.poll(async () => (await box(middle)).width).toBeGreaterThan(before.width)
  await expect(middle).toBeInViewport()

  await home(app)
  await open(book)
  await expect(middle).toBeInViewport()

  await choose(app, 'Cards')
  await expect(app.locator('.paper-card')).not.toHaveCount(0)
  await expect(middle).toBeInViewport()

  await home(app)
  await open(book)
  await expect(middle).toBeInViewport()
})

test('the contents rail goes to a section', async ({ app, open }) => {
  await open(book)
  await expect(app.locator('.doc-col h2')).toHaveCount(3)
  await app.locator('.toc-rail').hover()
  await app.locator('.toc-rail').getByText('Summary').last().click()
  await expect(app.locator('.doc-col h2').last()).toBeInViewport()
  expect(new URL(app.url()).hash).toBe(`#${(await headingIds(app))[3]}`)
})

test('drawing follows a sheet as it pans', async ({ app, open }) => {
  await open(file('small.csv', 'a,b\n1,2\n'))
  await expect(app.locator('.csv-table td').first()).toBeVisible()
  await app.waitForTimeout(200)
  await app.keyboard.press('d')
  await expect(app.locator('.present-toolbar-shell')).toBeVisible()
  await app.mouse.move(600, 500)
  await app.mouse.down()
  await app.mouse.move(700, 520, { steps: 8 })
  await app.mouse.up()

  const inkTop = () =>
    app.locator('.ink-overlay-canvas').first().evaluate((el) => {
      const canvas = el as HTMLCanvasElement
      const { data, width } = canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, canvas.height)
      const at = data.findIndex((value, index) => index % 4 === 3 && value > 0)
      return at < 0 ? -1 : Math.floor(at / 4 / width)
    })
  await expect.poll(inkTop).toBeGreaterThan(400)
  const top = await inkTop()
  await app.mouse.wheel(0, 100)
  await expect.poll(inkTop).toBeLessThan(top - 80)
})
