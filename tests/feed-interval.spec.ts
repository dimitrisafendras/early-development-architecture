import { expect, test, type Page } from '@playwright/test'
import { hideOverlays, readStore, seedFeeds, seedStore, setNumberInput } from './helpers'

/**
 * The feed interval on `/feed` changes the day program.
 *
 * "A feed every 2.5 h in place of 3.5" is one number to the caregiver and was
 * seven time fields, three new rows and every sleep re-cut on `/schedule`. The
 * card asks for the number and `planFeedInterval` rebuilds the program — so
 * what is held here is the program that comes out, not the arithmetic.
 */

const milk = (time: string) => ({ time, type: 'feed', mins: 30, title: 'Milk', detail: '' })
const rest = (time: string, mins: number) => ({ time, type: 'sleep', mins, title: 'Rest', detail: '' })

/** A feed every 3 h 30 counted from 19:00, sleep between, a wash before 19:00. */
const newborn = {
  customSchedules: [
    {
      id: 'a',
      fromMonths: 0,
      slots: [
        milk('09:00'), rest('09:30', 180),
        milk('12:30'), rest('13:00', 180),
        milk('16:00'), rest('16:30', 120),
        { time: '18:35', type: 'care', mins: 20, title: 'Evening wash', detail: '' },
        milk('19:00'), rest('19:30', 180),
        milk('22:30'), rest('23:00', 180),
        milk('02:00'), rest('02:30', 180),
        milk('05:30'), rest('06:00', 180),
      ],
    },
  ],
}

type Slot = { time: string; type: string; mins: number; title: string }

async function savedSlots(page: Page): Promise<Slot[]> {
  const store = await readStore(page)
  return (store.customSchedules as { slots: Slot[] }[])[0].slots
}
const feedTimes = (slots: Slot[]) => slots.filter((s) => s.type === 'feed').map((s) => s.time)

/** Minutes into the day-cycle, which starts at 06:00. */
const rank = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return (h * 60 + m - 360 + 1440) % 1440
}

const nextFeedTile = (page: Page) =>
  page.locator('[data-slot="card"]', { has: page.getByText('Next feed', { exact: true }) })

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 13, 30, 0) })
  await seedFeeds(page, [])
})

test('the card shows the interval of the program and changes nothing by itself', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('feed')
  await hideOverlays(page)

  await expect(page.locator('#feed-interval')).toHaveValue('3.5')
  await expect(page.locator('#feed-interval-preview')).toHaveText(
    '7 feeds a day: 09:00 · 12:30 · 16:00 · 19:00 · 22:30 · 02:00 · 05:30',
  )
  // Nothing to apply until the number is another one.
  await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled()

  // The field is a draft: the program is as it was until Apply.
  await setNumberInput(page, 'feed-interval', 2.5)
  await expect(page.locator('#feed-interval-preview')).toContainText('10 feeds a day')
  expect(feedTimes(await savedSlots(page))).toHaveLength(7)
})

test('a new interval rebuilds the feeds and fits the sleeps between them', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('feed')
  await hideOverlays(page)

  // At 13:30 with nothing logged, the next feed of the 3 h 30 day is at 16:00.
  await expect(nextFeedTile(page)).toContainText('16:00')

  await setNumberInput(page, 'feed-interval', 2.5)
  // The day that Apply saves, before it is saved: ten feeds from the 19:00
  // feed, which keeps its time, and a last gap of 1 h 30 back to it.
  await expect(page.locator('#feed-interval-preview')).toHaveText(
    '10 feeds a day: 07:30 · 10:00 · 12:30 · 15:00 · 17:30 · 19:00 · 21:30 · 00:00 · 02:30 · 05:00',
  )
  await page.getByRole('button', { name: 'Apply' }).click()

  await expect(page.locator('#feed-interval')).toHaveValue('2.5')
  // The tile reads the program, so it follows with no reload.
  await expect(nextFeedTile(page)).toContainText('15:00')

  const slots = await savedSlots(page)
  expect(feedTimes(slots)).toEqual([
    '07:30', '10:00', '12:30', '15:00', '17:30', '19:00', '21:30', '00:00', '02:30', '05:00',
  ])
  // A sleep after every feed, each one cut to its new gap.
  const sleeps = slots.filter((s) => s.type === 'sleep')
  expect(sleeps).toHaveLength(10)
  expect(sleeps.find((s) => s.time === '08:00')?.mins).toBe(120)
  // The wash is still before the 19:00 feed, and the sleep before it ends there.
  expect(slots.find((s) => s.title === 'Evening wash')?.time).toBe('18:35')
  expect(sleeps.find((s) => s.time === '18:00')?.mins).toBeLessThanOrEqual(35)
  // No moment runs into the next one.
  const ordered = [...slots].sort((a, b) => rank(a.time) - rank(b.time))
  ordered.slice(0, -1).forEach((slot, i) => {
    expect(rank(slot.time) + slot.mins, `${slot.time} ${slot.title}`).toBeLessThanOrEqual(rank(ordered[i + 1].time))
  })
})

test('the day timeline shows the new feeds', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('feed')
  await hideOverlays(page)
  await setNumberInput(page, 'feed-interval', 3)
  await page.getByRole('button', { name: 'Apply' }).click()
  // 3 h from 19:00 is 16:00, 13:00, 10:00 … and no feed at 12:30 any more.
  expect(feedTimes(await savedSlots(page))).toEqual([
    '07:00', '10:00', '13:00', '16:00', '19:00', '22:00', '01:00', '04:00',
  ])

  // The program is persisted; the seed must not write the old one back over
  // it on the next load (`addInitScript` runs on each).
  const saved = await readStore(page)
  await seedStore(page, saved as never, 2)
  await page.goto('')
  await hideOverlays(page)
  await expect(page.getByText('13:00').first()).toBeVisible()
  // The old 02:00 night feed: the new night has 01:00 and 04:00. Not 12:30,
  // which the past-sleep form on this page shows (an hour before now).
  await expect(page.getByText('02:00')).toHaveCount(0)
})

test('Undo puts the program back', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('feed')
  await hideOverlays(page)
  await setNumberInput(page, 'feed-interval', 2.5)
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'new interval' })).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('#feed-interval')).toHaveValue('3.5')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  const slots = await savedSlots(page)
  expect(feedTimes(slots)).toEqual(['09:00', '12:30', '16:00', '19:00', '22:30', '02:00', '05:30'])
  expect(slots).toHaveLength(15)
})

test('with no program saved, the built-in day becomes one', async ({ page }) => {
  await seedStore(page, {})
  await page.goto('feed')
  await hideOverlays(page)

  // The built-in day for no known age: its bedtime feed is the fixed point.
  await expect(page.locator('#feed-interval')).toBeVisible()
  await setNumberInput(page, 'feed-interval', 3)
  await page.getByRole('button', { name: 'Apply' }).click()

  const store = await readStore(page)
  const programs = store.customSchedules as { fromMonths: number; slots: Slot[] }[]
  expect(programs).toHaveLength(1)
  expect(programs[0].fromMonths).toBe(0)
  expect(feedTimes(programs[0].slots)).toEqual([
    '06:50', '09:50', '12:50', '15:50', '18:50', '21:50', '00:50', '03:50',
  ])
  // What follows a feed keeps its distance from it: the tummy time that was
  // 1 h 20 after the 07:00 feed is 1 h 20 after the 06:50 one.
  expect(programs[0].slots.filter((s) => s.type === 'tummy').map((s) => s.time)).toContain('08:10')
})

test('a moment that has no room in the new day is named before it is saved', async ({ page }) => {
  await seedStore(page, {})
  await page.goto('feed')
  await hideOverlays(page)

  // Seven feeds become six: two of them give their play to the same feed.
  await setNumberInput(page, 'feed-interval', 4)
  await expect(page.locator('#feed-interval-warning')).toContainText('No room in the new day for')
  await setNumberInput(page, 'feed-interval', 3)
  await expect(page.locator('#feed-interval-warning')).toHaveCount(0)
})

test('a day with solid meals has no interval to tune', async ({ page }) => {
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [
          milk('07:00'),
          { time: '07:30', type: 'meal', mins: 25, title: 'Porridge', detail: '' },
          milk('11:00'),
          milk('15:00'),
          milk('19:00'),
          rest('19:30', 690),
        ],
      },
    ],
  })
  await page.goto('feed')
  await hideOverlays(page)

  await expect(page.getByRole('button', { name: 'Log feed' })).toBeVisible()
  await expect(page.locator('#feed-interval')).toHaveCount(0)
})

test('a day with a night keeps the night', async ({ page }) => {
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [milk('07:00'), milk('11:00'), milk('15:00'), milk('19:00'), rest('19:30', 690)],
      },
    ],
  })
  await page.goto('feed')
  await hideOverlays(page)

  await expect(page.locator('#feed-interval')).toHaveValue('4')
  await setNumberInput(page, 'feed-interval', 3)
  // Counted from the morning feed, and none in the night.
  await expect(page.locator('#feed-interval-preview')).toHaveText(
    '5 feeds a day: 07:00 · 10:00 · 13:00 · 16:00 · 19:00',
  )
})
