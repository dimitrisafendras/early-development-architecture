import { expect, test, type Page } from '@playwright/test'
import { hideOverlays, readStore, seedStore, setNumberInput } from './helpers'

/**
 * The awake time on `/sleep` and the planned sessions on `/tracker` change the
 * day program, as the feed interval on `/feed` does (`feed-interval.spec.ts`).
 *
 * The three cards are one transaction (`PlanTuner`, `usePlanChange`): the day
 * that will be saved is shown, nothing is written until Apply, and Undo puts
 * the programs back. What is held here is the program that comes out.
 */

const milk = (time: string) => ({ time, type: 'feed', mins: 30, title: 'Milk', detail: '' })
const rest = (time: string, mins: number) => ({ time, type: 'sleep', mins, title: 'Rest', detail: '' })

/** A feed every 3 h 30 with a sleep to the next feed, and no session planned. */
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

type Slot = { time: string; type: string; mins: number; title: string; moment?: string }

async function savedSlots(page: Page): Promise<Slot[]> {
  const store = await readStore(page)
  return (store.customSchedules as { slots: Slot[] }[])[0].slots
}
const of = (slots: Slot[], type: string) =>
  slots.filter((s) => s.type === type).map((s) => `${s.time}/${s.mins}`)

/** Minutes into the day-cycle, which starts at 06:00. */
const rank = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return (h * 60 + m - 360 + 1440) % 1440
}
function expectNoOverlap(slots: Slot[]) {
  const day = [...slots].sort((a, b) => rank(a.time) - rank(b.time))
  for (let i = 1; i < day.length; i++) {
    expect(rank(day[i - 1].time) + day[i - 1].mins, `${day[i - 1].time} runs into ${day[i].time}`).toBeLessThanOrEqual(
      rank(day[i].time),
    )
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 13, 30, 0) })
})

test('the awake time moves the start of each nap and leaves the night', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('sleep')
  await hideOverlays(page)

  // A sleep starts when the 30 min feed ends.
  await expect(page.locator('#awake-time')).toHaveValue('30')
  await expect(page.locator('#awake-time-preview')).toHaveText('Naps start at: 09:30 · 13:00 · 16:30')
  await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled()

  await setNumberInput(page, 'awake-time', 60)
  await expect(page.locator('#awake-time-preview')).toHaveText('Naps start at: 10:00 · 13:30 · 17:00')
  // A draft: the program is as it was until Apply.
  expect(of(await savedSlots(page), 'sleep')).toContain('09:30/180')

  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'new awake time' })).toBeVisible()
  const slots = await savedSlots(page)
  // Each nap starts 60 min after its feed and ends where it ended.
  expect(of(slots, 'sleep')).toEqual(
    expect.arrayContaining(['10:00/150', '13:30/150', '17:00/90', '19:30/180', '23:00/180', '02:30/180', '06:00/180']),
  )
  // The feeds did not move.
  expect(of(slots, 'feed').map((s) => s.split('/')[0])).toEqual([
    '09:00', '12:30', '16:00', '19:00', '22:30', '02:00', '05:30',
  ])
  expectNoOverlap(slots)
  await expect(page.locator('#awake-time')).toHaveValue('60')

  await page.getByRole('button', { name: 'Undo' }).click()
  expect(of(await savedSlots(page), 'sleep')).toContain('09:30/180')
  await expect(page.locator('#awake-time')).toHaveValue('30')
})

test('the awake time survives a new feed interval', async ({ page }) => {
  // The same day with each nap 60 min after its feed.
  const day = newborn.customSchedules[0]
  const late: Record<string, [string, number]> = { '09:30': ['10:00', 150], '13:00': ['13:30', 150], '16:30': ['17:00', 90] }
  await seedStore(page, {
    customSchedules: [
      {
        ...day,
        slots: day.slots.map((s) => (s.type === 'sleep' && late[s.time] ? rest(...late[s.time]) : s)),
      },
    ],
  })
  await page.goto('feed')
  await hideOverlays(page)
  await setNumberInput(page, 'feed-interval', 3)
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('#feed-interval')).toHaveValue('3')

  const slots = await savedSlots(page)
  // Feeds at 10:00, 13:00 and 16:00, and each nap is still 60 min after its feed.
  expect(of(slots, 'sleep')).toEqual(expect.arrayContaining(['11:00/120', '14:00/120', '17:00/90']))
  expectNoOverlap(slots)
})

test('a day with solid meals has no awake time to tune', async ({ page }) => {
  const day = newborn.customSchedules[0]
  await seedStore(page, {
    customSchedules: [
      { ...day, slots: [...day.slots, { time: '12:00', type: 'meal', mins: 20, title: 'Lunch', detail: '' }] },
    ],
  })
  await page.goto('sleep')
  await hideOverlays(page)
  await expect(page.getByRole('heading', { name: 'Sleep Log' })).toBeVisible()
  await expect(page.locator('#awake-time')).toHaveCount(0)
})

test('sessions are added before a nap, and the nap starts later', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('tracker')
  await hideOverlays(page)

  await expect(page.locator('#session-plan-count')).toHaveValue('0')
  await expect(page.locator('#session-plan-preview')).toHaveText('The day plans no session.')
  await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled()

  await setNumberInput(page, 'session-plan-count', 2)
  await setNumberInput(page, 'session-plan-mins', 5)
  await expect(page.locator('#session-plan-preview')).toHaveText(
    '2 sessions, 10min a day: 09:30 · 13:00. Planned sleep: 20h → 19h 50min.',
  )
  expect(of(await savedSlots(page), 'tummy')).toHaveLength(0)

  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'new sessions' })).toBeVisible()
  let slots = await savedSlots(page)
  expect(of(slots, 'tummy')).toEqual(['09:30/5', '13:00/5'])
  // The app's own moments, so the words follow the language of the app.
  expect(slots.filter((s) => s.type === 'tummy').map((s) => s.moment)).toEqual(['tummyFirst', 'tummySecond'])
  expect(of(slots, 'sleep')).toEqual(expect.arrayContaining(['09:35/175', '13:05/175', '16:30/120']))
  expectNoOverlap(slots)
  // The console is scaled by the plan.
  await expect(page.getByText('of 2 sessions planned')).toBeVisible()

  // A longer session takes its time from the nap after it.
  await setNumberInput(page, 'session-plan-mins', 15)
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('#session-plan-mins')).toHaveValue('15')
  slots = await savedSlots(page)
  expect(of(slots, 'tummy')).toEqual(['09:30/15', '13:00/15'])
  expect(of(slots, 'sleep')).toEqual(expect.arrayContaining(['09:45/165', '13:15/165']))
  expectNoOverlap(slots)

  // One session less: the last of the day goes and its nap takes the time back.
  await setNumberInput(page, 'session-plan-count', 1)
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('#session-plan-count')).toHaveValue('1')
  slots = await savedSlots(page)
  expect(of(slots, 'tummy')).toEqual(['09:30/15'])
  expect(of(slots, 'sleep')).toContain('13:00/180')

  await page.getByRole('button', { name: 'Undo' }).click()
  expect(of(await savedSlots(page), 'tummy')).toEqual(['09:30/15', '13:00/15'])
})

test('the night gets no session, and the card says what fits', async ({ page }) => {
  await seedStore(page, newborn)
  await page.goto('tracker')
  await hideOverlays(page)

  // Three naps in the day (09:30, 13:00, 16:30): six do not fit.
  await setNumberInput(page, 'session-plan-count', 6)
  await expect(page.locator('#session-plan-preview')).toContainText('3 sessions')
  await expect(page.locator('#session-plan-warning')).toHaveText(
    'The day has no room for all of it. This is what fits.',
  )
  await page.getByRole('button', { name: 'Apply' }).click()
  const slots = await savedSlots(page)
  expect(of(slots, 'tummy').map((s) => s.split('/')[0])).toEqual(['09:30', '13:00', '16:30'])
  expect(of(slots, 'sleep')).toEqual(expect.arrayContaining(['19:30/180', '23:00/180', '02:30/180']))
})
