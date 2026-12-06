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

test('a feed logged early moves the rest of the day with it', async ({ page, isMobile }) => {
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
  // From `lg` only: on a phone the day's card is headed by its title alone.
  const note = page.locator('#day-shift-note')
  if (isMobile) await expect(note).toHaveCount(0)
  else {
    await expect(note.first()).toContainText('11:45')
    await expect(note.first()).toContainText('earlier')
  }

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

test('the last entry decides the day, however far it is from the plan', async ({ page, isMobile }) => {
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

  // The note is from `lg` only; the day itself moved on both.
  await expect(page.getByText('20:00').first()).toBeVisible()
  if (!isMobile) {
    const note = page.locator('#day-shift-note').first()
    await expect(note).toContainText('20:00')
    await expect(note).toContainText('later')
  }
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
  await page.getByRole('button', { name: 'Log without it' }).click()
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

const bottle = (id: string, h: number, m: number, amount_ml = 120) => ({
  id,
  fed_at: new Date(2026, 5, 10, h, m).toISOString(),
  method: 'bottle',
  amount_ml,
  minutes: null,
  note: null,
})

async function seedSleeps(page: import('@playwright/test').Page, rows: unknown[]) {
  await page.addInitScript(
    ([key, payload]) => localStorage.setItem(key as string, payload as string),
    ['eda-sleep-local', JSON.stringify(rows)] as const,
  )
}

const nextFeedTile = (page: import('@playwright/test').Page) =>
  page.locator('[data-slot="card"]', { has: page.getByText('Next feed', { exact: true }) })

test('a logged moment says how much, or how long', async ({ page }) => {
  // "Logged" said that something happened and nothing about what: the amount
  // was one screen away, on /feed, and the timeline is where the day is read.
  await page.clock.install({ time: new Date(2026, 5, 10, 15, 10, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [bottle('f3', 15, 2, 90), bottle('f2', 11, 0, 110), bottle('f1', 8, 10)])
  await seedSleeps(page, [
    {
      id: 's1',
      started_at: new Date(2026, 5, 10, 9, 0).toISOString(),
      ended_at: new Date(2026, 5, 10, 10, 20).toISOString(),
      note: null,
    },
  ])
  await page.goto('')
  await hideOverlays(page)

  const notes = page.locator('[data-logged-note]')
  await expect(notes.filter({ hasText: 'Bottle · 120 ml' }).first()).toBeVisible()
  await expect(notes.filter({ hasText: 'Bottle · 110 ml' }).first()).toBeVisible()
  // With the time it was logged at: the range is the planned half hour, the
  // stamp is the one thing somebody entered.
  await expect(notes.filter({ hasText: '15:02 · Bottle · 90 ml' }).first()).toBeVisible()
  // A sleep has no amount; its length is what was logged.
  await expect(notes.filter({ hasText: '1h 20m' }).first()).toBeVisible()
})

test('a feed logged on plan moves nothing, and is still marked as logged', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 8, 0, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [bottle('f1', 7, 28)])
  await page.goto('')
  await hideOverlays(page)

  await expect(page.locator('#day-shift-note')).toHaveCount(0)
  await expect(page.locator('[data-logged-note]').first()).toHaveText('07:28 · Bottle · 120 ml')
  await expect(page.getByText('12:30').first()).toBeVisible()
})

test('the next feed is one time, on the timeline and on the feed log', async ({ page }) => {
  // The feed log worked its own time out — last feed plus the program's usual
  // gap — and agreed with the timeline only while a feed was the newest log.
  // Here a sleep is: fed at 15:02, asleep since 15:40. The timeline moves the
  // afternoon feed to 17:40; the old sum said 20:32.
  await page.clock.install({ time: new Date(2026, 5, 10, 16, 4, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [bottle('f3', 15, 2), bottle('f2', 11, 0), bottle('f1', 8, 0)])
  await seedSleeps(page, [
    { id: 's1', started_at: new Date(2026, 5, 10, 15, 40).toISOString(), ended_at: null, note: null },
  ])
  await page.goto('')
  await hideOverlays(page)
  await expect(page.getByText('17:40').first()).toBeVisible()

  await page.goto('feed')
  await hideOverlays(page)
  await expect(nextFeedTile(page)).toContainText('· 17:40')
  await expect(nextFeedTile(page)).toContainText('1h 36m')
  // The tile beside it gives its clock time the same way.
  const since = page.locator('[data-slot="card"]', { has: page.getByText('Since last feed', { exact: true }) })
  await expect(since).toContainText('· 15:02')
})

test('an overdue feed is now, not skipped', async ({ page }) => {
  // Fed at 11:45, so the afternoon feed is due 14:40 — and it is 16:30. The
  // tile must not move on to a feed that is hours away.
  await page.clock.install({ time: new Date(2026, 5, 10, 16, 30, 0) })
  await seedStore(page, program)
  await seedFeeds(page, [bottle('f1', 11, 45)])
  await page.goto('feed')
  await hideOverlays(page)
  await expect(nextFeedTile(page)).toContainText('Now')
  await expect(nextFeedTile(page)).toContainText('· 14:40')
})

test('a feed from another device moves the next feed at once, not at the next tick', async ({
  page,
}) => {
  // The page reads the clock every 30 seconds, and the live day counted a log
  // only up to the end of the minute of the last reading. A feed the other
  // parent logged in the next minute was "in the future" until the following
  // tick: the history showed it, the "since last feed" tile showed it, and the
  // next feed stood where it was. Here the page reads the clock at 11:44:50
  // and the feed arrives at 11:45:05, before the next reading.
  await page.clock.install({ time: new Date(2026, 5, 10, 11, 44, 50) })
  await seedStore(page, program)
  await seedFeeds(page, [])
  await page.goto('feed')
  await hideOverlays(page)
  await expect(nextFeedTile(page)).toContainText('· 12:30')

  await page.clock.runFor(15_000)
  // What `liveSync.ts` does when a row arrives: the list changed, read it again.
  await page.evaluate(() => {
    const feed = {
      id: 'remote',
      fed_at: new Date().toISOString(),
      method: 'bottle',
      amount_ml: 120,
      minutes: null,
      note: null,
    }
    localStorage.setItem('eda-feeds-local', JSON.stringify([feed]))
    window.dispatchEvent(new CustomEvent('eda-remote-change', { detail: 'feed_logs' }))
  })

  await expect(page.locator('#feed-history')).toContainText('120 ml')
  await expect(nextFeedTile(page)).toContainText('· 14:40')
})
