import type { Page } from '@playwright/test'
import { expect, file, press, test } from './fixtures'

/**
 * Blurred surfaces that cannot see the page: one inside an element that fades
 * or blurs only blurs what is in that element, so the text behind stays sharp.
 */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    const blurs = (style: CSSStyleDeclaration) =>
      style.backdropFilter !== 'none' && style.backdropFilter !== ''
    for (const element of document.querySelectorAll('body *')) {
      const own = blurs(getComputedStyle(element))
      const before = blurs(getComputedStyle(element, '::before'))
      if (!own && !before) {
        continue
      }
      for (let at = own ? element.parentElement : element; at; at = at.parentElement) {
        const style = getComputedStyle(at)
        if (style.opacity !== '1' || style.filter !== 'none' || blurs(style)) {
          found.push(`.${element.className} in .${at.className}`)
        }
      }
    }
    return found
  })

test('every blurred surface blurs the page behind it', async ({ app, open }) => {
  await open(file('long.md', `# Long\n\n${'Some words to scroll.\n\n'.repeat(120)}`))
  await expect(app.locator('.doc-col h1')).toBeVisible()
  expect(await cutOff(app)).toEqual([])

  // Hidden, and so also on its way in and out.
  await app.mouse.move(700, 500)
  await app.mouse.wheel(0, 1500)
  await expect(app.locator('.topbar-hidden')).toBeAttached()
  await app.waitForTimeout(350)
  expect(await cutOff(app)).toEqual([])

  await press(app.getByRole('button', { name: 'Settings' }))
  await expect(app.locator('.settings-popover')).toBeVisible()
  expect(await cutOff(app)).toEqual([])
  await app.keyboard.press('Escape')

  await press(app.getByRole('button', { name: /ask/i }).first())
  await expect(app.locator('.assistant-panel')).toBeVisible()
  expect(await cutOff(app)).toEqual([])
})
