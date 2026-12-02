import { expect, test } from '@playwright/test'
import { hideOverlays, seedFeeds, seedStore } from './helpers'

/**
 * The day follows what was logged. The program is a plan; a feed that happens
 * 45 minutes early makes the nap and the next feed 45 minutes early too, and a
 * dashboard that kept the planned times described a day that was not happening.
 */
const program = {
  customSchedules: [
    {
      id: 'a',
      fromMonths: 0,
      slots: [
        { time: '07:00', type: 'feed', mins: 30, title: 'Morning feed', detail: '' },
        { time: '09:00', type: 'sleep', mins: 60, title: 'Morning nap', detail: '' },
        { time: '12:30', type: 'feed', mins: 30, title: 'Midday feed', detail: '' },
        { time: '13:05', type: 'play', mins: 20, title: 'Cuddle and chat', detail: '' },
        { time: '14:00', type: 'sleep', mins: 90, title: 'Afternoon nap', detail: '' },
        { time: '16:00', type: 'feed', mins: 30, title: 'Afternoon feed', detail: '' },
      ],
    },
  ],
}

const NOON = new Date(2026, 5, 10, 12, 0, 0)

test('with nothing logged the day is the program', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await seedStore(page, program)
  await seedFeeds(page, [])
  await page.goto('')
  await hideOverlays(page)

  await expect(page.getByText('16:00').first()).toBeVisible()
  await expect(page.locator('#day-shift-note')).toHaveCount(0)
})

test('a feed logged early moves the rest of the day with it', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await seedStore(page, program)
  await seedFeeds(page, [
    {
      id: 'f1',
      fed_at: new Date(2026, 5, 10, 11, 45).toISOString(),
      method: 'bottle',
      amount_ml: 120,
      minutes: null,
      note: null,
    },
  ])
  await page.goto('')
  await hideOverlays(page)

  // Says why the times differ from the program, in the caregiver's terms.
  const note = page.locator('#day-shift-note').first()
  await expect(note).toContainText('11:45')
  await expect(note).toContainText('earlier')

  // A logged feed is a finished feed: it ends at the log, and the moment
  // after it starts there — so that moment, not the feed, is "now".
  await expect(page.getByText('11:15').first()).toBeVisible()
  await expect(page.locator('#moment-head')).toContainText('Play & connect')
  // What follows keeps its distance from the feed.
  await expect(page.getByText('12:40').first()).toBeVisible()
  await expect(page.getByText('14:40').first()).toBeVisible()
  await expect(page.getByText('16:00')).toHaveCount(0)
  // What came before the log is history and stays where it was.
  await expect(page.getByText('09:00').first()).toBeVisible()
})

test('a feed from before the morning cut does not move today', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await seedStore(page, program)
  await seedFeeds(page, [
    {
      id: 'f1',
      fed_at: new Date(2026, 5, 10, 5, 10).toISOString(),
      method: 'bottle',
      amount_ml: 120,
      minutes: null,
      note: null,
    },
  ])
  await page.goto('')
  await hideOverlays(page)

  await expect(page.getByText('16:00').first()).toBeVisible()
  await expect(page.locator('#day-shift-note')).toHaveCount(0)
})

test('the last entry decides the day, however far it is from the plan', async ({ page }) => {
  // There is no upper limit: four hours off is still the truth about today.
  await page.clock.install({ time: new Date(2026, 5, 10, 20, 30, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [
    {
      id: 'f1',
      fed_at: new Date(2026, 5, 10, 20, 0).toISOString(),
      method: 'bottle',
      amount_ml: 120,
      minutes: null,
      note: null,
    },
  ])
  await page.goto('')
  await hideOverlays(page)

  const note = page.locator('#day-shift-note').first()
  await expect(note).toContainText('20:00')
  await expect(note).toContainText('later')
})

test('logging the feed you are in moves "now" to what comes after it', async ({ page }) => {
  // The complaint this exists for: she had just been fed, the feed was logged,
  // and the dashboard still said "Afternoon feed". No reload in between — the
  // schedule has to hear about the log from the form beside it.
  await page.clock.install({ time: new Date(2026, 5, 10, 12, 35, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [])
  await page.goto('')
  await hideOverlays(page)

  const head = page.locator('#moment-head')
  await expect(head).toContainText('Milk feed')
  await page.getByRole('button', { name: 'Log feed' }).click()
  await expect(head).toContainText('Play & connect')
})
