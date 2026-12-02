import { expect, test } from '@playwright/test'
import { hideOverlays, readStore, seedFeeds, seedStore } from './helpers'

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

/**
 * A moment can happen every second day. The newborn day is feeds and sleeps
 * with a bath every other evening — and a bath shown on a day it does not
 * happen is a dashboard announcing something nobody is doing.
 */
const withBath = {
  customSchedules: [
    {
      id: 'a',
      fromMonths: 0,
      slots: [
        { time: '07:00', type: 'feed', mins: 30, title: 'Morning feed', detail: '' },
        { time: '07:30', type: 'sleep', mins: 300, title: 'Long sleep', detail: '' },
        {
          time: '18:35',
          type: 'care',
          mins: 20,
          title: 'Evening bath',
          detail: '',
          alternateFrom: '2026-06-10',
        },
      ],
    },
  ],
}

test('an every-other-day moment is on the day on its days only', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 12, 0, 0) })
  await seedStore(page, withBath)
  await seedFeeds(page, [])
  await page.goto('')
  await hideOverlays(page)
  await expect(page.getByText('Evening bath').first()).toBeVisible()
})

test('and is absent on the days between', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 11, 12, 0, 0) })
  await seedStore(page, withBath)
  await seedFeeds(page, [])
  await page.goto('')
  await hideOverlays(page)
  await expect(page.getByText('Long sleep').first()).toBeVisible()
  await expect(page.getByText('Evening bath')).toHaveCount(0)
})

test('the editor asks one thing about an every-other-day moment: is today one', async ({ page }) => {
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [{ time: '18:35', type: 'care', mins: 20, title: 'Evening bath', detail: '' }],
      },
    ],
  })
  await page.goto('schedule')
  await hideOverlays(page)

  const repeat = page.locator('[data-repeat]').first()
  await expect(repeat).toHaveAttribute('data-repeat', 'daily')
  await repeat.click()
  await expect(page.getByText('Every other day · today is one')).toBeVisible()
  await repeat.click()
  await expect(page.getByText('Every other day · next is tomorrow')).toBeVisible()
  await repeat.click()
  await expect(repeat).toHaveAttribute('data-repeat', 'daily')
})

test('an unedited saved newborn day becomes feeds, sleeps and the bath', async ({ page }) => {
  // "Create all nine" saved the old newborn day into the store, where a changed
  // template can not reach it. A copy nobody edited is replaced on load.
  const legacy = [
    '09:00|feed|30', '09:35|care|15', '09:52|tummy|5', '10:00|sleep|150',
    '12:30|feed|30', '13:05|play|15', '13:22|tummy|5', '13:30|sleep|150',
    '16:00|feed|30', '16:35|play|15', '16:52|tummy|5', '17:00|sleep|75',
    '18:15|care|20', '18:40|wind|15', '19:00|feed|30', '19:35|sleep|175',
    '22:30|feed|25', '23:00|sleep|180', '02:00|feed|25', '02:30|sleep|180',
    '05:30|feed|25', '05:55|sleep|185',
  ].map((s) => {
    const [time, type, mins] = s.split('|')
    return { time, type, mins: Number(mins), title: 'x', detail: '' }
  })
  const edited = legacy.map((s, i) => (i === 0 ? { ...s, time: '09:05' } : s))
  await seedStore(page, {
    customSchedules: [
      { id: 'a', fromMonths: 0, slots: legacy },
      { id: 'b', fromMonths: 2, slots: edited },
    ],
  })
  await page.goto('schedule')
  await hideOverlays(page)

  await expect
    .poll(async () => {
      const store = await readStore(page)
      const programs = store.customSchedules as { slots: { type: string; alternateFrom?: string }[] }[]
      return programs.map((p) => [...new Set(p.slots.map((s) => s.type))].sort().join(','))
    })
    .toEqual(['care,feed,sleep', 'care,feed,play,sleep,tummy,wind'])
  const store = await readStore(page)
  const newborn = (store.customSchedules as { slots: { type: string; alternateFrom?: string }[] }[])[0]
  expect(newborn.slots.filter((s) => s.type === 'care').every((s) => s.alternateFrom)).toBe(true)
})

test('the past half of the timeline is what was logged', async ({ page }) => {
  // The timeline used to show the program's times for everything before the
  // newest log: a feed given at 11:00 was drawn at 12:30, on the one screen
  // meant to say how the day has gone.
  await page.clock.install({ time: new Date(2026, 5, 10, 15, 10, 0) })
  await seedStore(page, program)
  const feed = (id: string, h: number, m: number) => ({
    id,
    fed_at: new Date(2026, 5, 10, h, m).toISOString(),
    method: 'bottle',
    amount_ml: 120,
    minutes: null,
    note: null,
  })
  await seedFeeds(page, [feed('f3', 15, 2), feed('f2', 11, 0), feed('f1', 8, 10)])
  await page.goto('')
  await hideOverlays(page)

  // Each earlier feed is on the timeline where it happened, ending at its stamp.
  await expect(page.getByText('07:40').first()).toBeVisible()
  await expect(page.getByText('10:30').first()).toBeVisible()
  // The planned feeds they stand for are not drawn a second time.
  await expect(page.getByText('12:30')).toHaveCount(0)
  // A kind nobody logged keeps its plan.
  await expect(page.getByText('09:00').first()).toBeVisible()
  // And a logged moment says so.
  expect(await page.locator('[data-logged]').count()).toBeGreaterThanOrEqual(3)
})
