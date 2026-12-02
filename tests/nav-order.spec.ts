import { expect, test, type Page } from '@playwright/test'
import { readStore, seedStore } from './helpers'

/**
 * The navigation is in the person's order. One order for the desktop rail, the
 * phone's menu and the bottom tab bar; arranged by dragging or with the arrow
 * keys; kept in the store. Signed in it is also saved to the account; that half
 * is not covered here, because this suite runs signed out.
 */
const DEFAULT = ['/', '/tracker', '/feed', '/sleep', '/baby', '/family', '/schedule', '/wiki', '/export']

const orderIn = (page: Page, scope: string) =>
  page.locator(`${scope} [data-reorder-key]`).evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.reorderKey))

test.describe('the desktop rail', () => {
  test.skip(({ isMobile }) => isMobile, 'the rail exists from xl up')

  test('the arrow keys move an item, and the order is kept', async ({ page }) => {
    await seedStore(page, { navCollapsed: false })
    await page.goto('')
    expect(await orderIn(page, 'aside')).toEqual(DEFAULT)

    await page.locator('#nav-reorder').click()
    const feed = page.locator('aside [data-reorder-key="/feed"] button')
    await feed.focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')

    expect((await orderIn(page, 'aside')).slice(0, 3)).toEqual(['/feed', '/', '/tracker'])
    // The item that moved keeps the focus, so a second press moves it again.
    await expect(feed).toBeFocused()
    // And a screen reader hears where it landed.
    await expect(page.locator('aside [aria-live]')).toContainText('position 1 of 9')

    await page.locator('#nav-reorder').click()
    // Out of the mode the rows are links again, in the new order.
    await expect(page.locator('aside nav li a').first()).toHaveAttribute('href', /\/feed$/)
    // Saved: a reload reads this back ("the order can be put back" starts from
    // a saved order; a reload here would only run the seed script again).
    expect(((await readStore(page)).navOrder as string[])[0]).toBe('/feed')
  })

  test('dragging moves an item', async ({ page }) => {
    await seedStore(page, { navCollapsed: false })
    await page.goto('')
    await page.locator('#nav-reorder').click()

    const from = (await page.locator('aside [data-reorder-key="/export"]').boundingBox())!
    const to = (await page.locator('aside [data-reorder-key="/"]').boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
    // Resting on the target must not make the two trade places back and forth.
    await page.waitForTimeout(400)
    expect((await orderIn(page, 'aside'))[0]).toBe('/export')
    await page.mouse.up()

    expect(await orderIn(page, 'aside')).toEqual(['/export', ...DEFAULT.filter((p) => p !== '/export')])
    expect((await readStore(page)).navOrder).toEqual(['/export', ...DEFAULT.filter((p) => p !== '/export')])
  })

  test('it works on the slim rail too', async ({ page }) => {
    await seedStore(page, { navCollapsed: true })
    await page.goto('')
    await page.locator('#nav-reorder').click()
    await page.locator('aside [data-reorder-key="/wiki"] button').focus()
    await page.keyboard.press('Home')
    expect((await orderIn(page, 'aside'))[0]).toBe('/wiki')
  })

  test('the order can be put back', async ({ page }) => {
    await seedStore(page, { navCollapsed: false, navOrder: ['/sleep', '/feed'] })
    await page.goto('')
    // A saved order that names two destinations puts those first and leaves
    // the rest where they were — a page added later is never missing.
    expect(await orderIn(page, 'aside')).toEqual(['/sleep', '/feed', '/', '/tracker', '/baby', '/family', '/schedule', '/wiki', '/export'])

    await page.locator('#nav-reorder').click()
    await page.locator('#nav-reorder-reset').click()
    expect(await orderIn(page, 'aside')).toEqual(DEFAULT)
    expect((await readStore(page)).navOrder).toEqual([])
    // Nothing left to reset.
    await expect(page.locator('#nav-reorder-reset')).toHaveCount(0)
  })
})

test.describe('the phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'the menu and the tab bar exist below xl')

  const tabs = (page: Page) =>
    page
      .locator('nav[aria-label="App"] a')
      .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).pathname.replace(/^\/early-development-architecture/, '')))

  test('the tab bar is in the same order', async ({ page }) => {
    await seedStore(page, { navOrder: ['/sleep', '/feed'] })
    await page.goto('')
    expect(await tabs(page)).toEqual(['/sleep', '/feed', '/', '/tracker', '/baby'])
  })

  test('the menu rearranges it, and the tab bar follows', async ({ page }) => {
    await seedStore(page, {})
    await page.goto('')
    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.locator('#menu-reorder').click()

    const baby = page.locator('header [data-reorder-key="/baby"] button, [data-reorder-key="/baby"] button').first()
    await baby.focus()
    await page.keyboard.press('Home')

    expect((await readStore(page)).navOrder).toEqual(['/baby', ...DEFAULT.filter((p) => p !== '/baby')])
    expect((await tabs(page))[0]).toBe('/baby')
  })
})
