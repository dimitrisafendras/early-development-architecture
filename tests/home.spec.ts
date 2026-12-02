import { expect, test, type Page } from '@playwright/test'
import { hideOverlays, seedFeeds, seedStore } from './helpers'

/**
 * The phone's home screen is a glance: what is now, the three numbers a
 * caregiver opens the app for, what is next, and the one thing to press.
 * Everything else about the moment is folded under its heading.
 */
const program = {
  customSchedules: [
    {
      id: 'a',
      fromMonths: 0,
      slots: [
        { time: '07:00', type: 'feed', mins: 30, title: 'Morning feed', detail: 'How to do the morning feed.' },
        { time: '09:00', type: 'sleep', mins: 60, title: 'Morning nap', detail: 'How to settle the morning nap.' },
        { time: '12:30', type: 'feed', mins: 30, title: 'Midday feed', detail: 'How to do the midday feed.' },
        { time: '14:00', type: 'sleep', mins: 90, title: 'Afternoon nap', detail: 'How to settle the afternoon nap.' },
        { time: '16:00', type: 'feed', mins: 30, title: 'Afternoon feed', detail: 'How to do the afternoon feed.' },
      ],
    },
  ],
}

const at = (h: number, m: number) => new Date(2026, 5, 10, h, m).toISOString()

/** Fed at 15:02, asleep since 15:40, and it is 16:04. */
async function seedAfternoon(page: Page) {
  await page.clock.install({ time: new Date(2026, 5, 10, 16, 4, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [
    { id: 'f2', fed_at: at(15, 2), method: 'bottle', amount_ml: 90, minutes: null, note: null },
    { id: 'f1', fed_at: at(11, 0), method: 'bottle', amount_ml: 110, minutes: null, note: null },
  ])
  await page.addInitScript(
    ([key, payload]) => localStorage.setItem(key as string, payload as string),
    ['eda-sleep-local', JSON.stringify([{ id: 's1', started_at: at(15, 40), ended_at: null, note: null }])] as const,
  )
}

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'the glance is the phone layout')

  test('the home screen opens on the three numbers', async ({ page }) => {
    await seedAfternoon(page)
    await page.goto('')

    const cell = (key: string) => page.locator(`[data-glance="${key}"]`)
    await expect(cell('last-feed')).toContainText('1h 2m')
    await expect(cell('last-feed')).toContainText('15:02')
    // The same time the timeline and /feed give — see `nextFeedOf`.
    await expect(cell('next-feed')).toContainText('1h 36m')
    await expect(cell('next-feed')).toContainText('17:40')
    await expect(cell('sleep')).toContainText('Asleep')
    await expect(cell('sleep')).toContainText('24m')
    await expect(cell('sleep')).toContainText('15:40')

    // On the first screen, with the thing to press: nothing to scroll for.
    const height = page.viewportSize()!.height
    const glance = (await page.locator('#day-glance').boundingBox())!
    expect(glance.y + glance.height).toBeLessThan(height)
    const stop = (await page.getByRole('button', { name: 'They woke up' }).boundingBox())!
    expect(stop.y + stop.height).toBeLessThan(height)
  })

  test('the how-to and the tips are folded, one tap away', async ({ page }) => {
    await seedAfternoon(page)
    await page.goto('')

    // The live moment's description is not on the phone's first screen.
    await expect(page.getByText('How to settle the afternoon nap.')).toBeHidden()
    const tips = page.locator('#moment-tips-toggle')
    await expect(tips).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByText(/Back to sleep/i)).toHaveCount(0)
    await tips.click()
    await expect(page.getByText(/Back to sleep/i).first()).toBeVisible()

    // The form for a sleep that already ended, the same way.
    await expect(page.getByRole('button', { name: 'Log sleep' })).toHaveCount(0)
    await page.locator('#day-past-sleep').click()
    await expect(page.getByRole('button', { name: 'Log sleep' })).toBeVisible()
  })

  test('awake, the sleep cell counts from the wake-up', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 5, 10, 11, 30, 0) })
    await seedStore(page, program)
    await seedFeeds(page, [])
    await page.addInitScript(
      ([key, payload]) => localStorage.setItem(key as string, payload as string),
      ['eda-sleep-local', JSON.stringify([{ id: 's1', started_at: at(9, 0), ended_at: at(10, 20), note: null }])] as const,
    )
    await page.goto('')
    const sleep = page.locator('[data-glance="sleep"]')
    await expect(sleep).toContainText('Awake')
    await expect(sleep).toContainText('1h 10m')
    await expect(sleep).toContainText('10:20')
    // Nothing fed today: no time to count from. The next feed is the live
    // day's — the nap ran twenty minutes over, so the 12:30 feed is at 12:50.
    await expect(page.locator('[data-glance="last-feed"]')).toContainText('—')
    await expect(page.locator('[data-glance="next-feed"]')).toContainText('12:50')
  })

  test('a cell is the way to its log', async ({ page }) => {
    await seedAfternoon(page)
    await page.goto('')
    await page.locator('[data-glance="next-feed"]').click()
    await expect(page).toHaveURL(/\/feed$/)
  })
})

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'the phone layout')

  test('the card of the day is headed by its title alone', async ({ page }) => {
    // The sleep at 15:40 moved the day, so a desktop shows the note here.
    await seedAfternoon(page)
    await page.goto('')
    await hideOverlays(page)

    await expect(page.getByText('The day', { exact: true })).toBeVisible()
    await expect(page.locator('#day-shift-note')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0)

    // A moment that is not now: the way back is the moment card's, once.
    const steps = page.locator('ol li button[aria-pressed]')
    const nowIdx = await steps.evaluateAll((els) =>
      els.findIndex((b) => b.getAttribute('aria-current') === 'step'),
    )
    await steps.nth(nowIdx > 0 ? nowIdx - 1 : 1).click()
    await expect(page.getByRole('button', { name: /Jump to now/ })).toHaveCount(1)
  })
})

test('a desktop does not get the glance: the timeline is beside the card', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop layout')
  await seedAfternoon(page)
  await page.goto('')
  await expect(page.locator('#moment-head')).toBeVisible()
  await expect(page.locator('#day-glance')).toHaveCount(0)
  // And nothing is folded there.
  await expect(page.locator('#moment-tips-toggle')).toHaveCount(0)
  await expect(page.getByText('How to settle the afternoon nap.').first()).toBeVisible()
  // The day's card keeps its header: the note about the moved day and the editor.
  await expect(page.locator('#day-shift-note')).toContainText('15:40')
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toBeVisible()
})
