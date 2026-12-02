import { test, expect } from '@playwright/test'
import { hideOverlays, pickHour, seedStore, todayAt } from './helpers'

/**
 * The sleep log.
 *
 * A sleep is an *interval*, which is what separates this from the feed log: a
 * feed is stamped at a moment, a sleep has a start you know when it happens and
 * an end you only learn later. So there are two ways in — start/stop for a sleep
 * you are in the middle of, and both-times-at-once for the night nobody was
 * awake to time — and both have to work.
 */

const SLEEPS_KEY = 'eda-sleep-local'

async function seedSleeps(page: import('@playwright/test').Page, rows: unknown[]) {
  await page.addInitScript(
    ([key, payload]) => localStorage.setItem(key as string, payload as string),
    [SLEEPS_KEY, JSON.stringify(rows)] as const,
  )
}

test('a finished sleep is logged with both times and totalled', async ({ page }) => {
  await seedStore(page, {})
  await seedSleeps(page, [
    { id: 'a', started_at: todayAt(13, 0), ended_at: todayAt(14, 30), note: null },
    { id: 'b', started_at: todayAt(9, 15), ended_at: todayAt(10, 0), note: null },
  ])
  await page.goto('sleep')
  await hideOverlays(page)

  const rows = page.locator('#sleep-history li')
  await expect(rows).toHaveCount(2)
  // Both ends of the interval, and its length — the three facts a sleep is.
  await expect(rows.first()).toContainText('13:00')
  await expect(rows.first()).toContainText('14:30')
  await expect(rows.first()).toContainText('1h 30min')
  // 90 + 45, in one figure.
  await expect(page.getByText('2h 15min').first()).toBeVisible()
})

test('a night is one sleep on the day it began, not two half-nights', async ({ page }) => {
  // The regression this attribution rule exists for. A night that runs 21:00 to
  // 06:30 crosses midnight; counting it against the calendar day each *part*
  // falls in would report every family as sleeping half as much as they do,
  // twice — so a sleep belongs to the day it started.
  await seedStore(page, {})
  await seedSleeps(page, [
    { id: 'night', started_at: todayAt(21, 0, -1), ended_at: todayAt(6, 30), note: null },
  ])
  await page.goto('sleep')
  await hideOverlays(page)

  // It is in the history, filed under the day it *began* — which is the whole
  // rule. Grouped by day, so the assertion can see which day it landed on
  // rather than only that it exists.
  const history = page.locator('#sleep-history')
  await expect(history.locator('li')).toHaveCount(1)
  // Scoped to the list: "Today" is also a stat-tile label, a header field and a
  // shortcut inside every date picker on the page.
  await expect(history.getByText('Yesterday', { exact: true })).toBeVisible()
  await expect(history.getByText('Today', { exact: true })).toHaveCount(0)
  // …and it is nine and a half hours long — the week chart is where that lands.
  await expect(page.getByText(/Sleep this week/)).toBeVisible()
})

test('the start/stop path records a sleep you are in the middle of', async ({ page }) => {
  await seedStore(page, {})
  await seedSleeps(page, [])
  await page.goto('sleep')
  await hideOverlays(page)

  await page.getByRole('button', { name: 'Start sleep' }).click()
  // While it runs the page says so, and the only offer is the way out of it.
  await expect(page.getByRole('button', { name: 'They woke up' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start sleep' })).toHaveCount(0)
  await expect(page.getByText('Asleep now').first()).toBeVisible()

  await page.getByRole('button', { name: 'They woke up' }).click()
  await expect(page.getByRole('button', { name: 'Start sleep' })).toBeVisible()
  await expect(page.locator('#sleep-history li')).toHaveCount(1)
})

test('a wake time before the sleep began is refused, with a reason', async ({ page }) => {
  // Refused rather than clamped: a wrong time is a fact about the night, and
  // silently moving it would file a sleep the caregiver never had. The *end* is
  // what is wrong, so that is the field marked — not both of them.
  await seedStore(page, {})
  await seedSleeps(page, [
    { id: 'a', started_at: todayAt(13, 0), ended_at: todayAt(14, 30), note: null },
  ])
  await page.goto('sleep')
  await hideOverlays(page)
  await page.getByRole('button', { name: 'Edit' }).first().click()

  // The end is two fields now — its date and its time — and both are marked.
  const endTime = page.locator('[id^="s-end-"][id$="-time"]')
  await endTime.click()
  // 02:00, well before the 13:00 start.
  await pickHour(page, 2)

  await expect(endTime).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expect(page.getByText(/must be after they fell asleep/i)).toBeVisible()
})

test('the form opens on a sleep that is already valid', async ({ page }) => {
  // An hour ago to now. Opening on "now to now" greeted the caregiver with the
  // form's own validation error before they had touched anything.
  await seedStore(page, {})
  await seedSleeps(page, [])
  await page.goto('sleep')
  await hideOverlays(page)

  await expect(page.getByRole('button', { name: 'Log sleep' })).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a logged sleep can be corrected at both ends', async ({ page }) => {
  await seedStore(page, {})
  await seedSleeps(page, [
    { id: 'a', started_at: todayAt(13, 0), ended_at: todayAt(14, 30), note: null },
  ])
  await page.goto('sleep')
  await hideOverlays(page)

  await page.getByRole('button', { name: 'Edit' }).first().click()
  // Both ends are editable together — correcting one without seeing the other is
  // how you end up with a nap that finishes before it starts.
  await expect(page.locator('[id^="s-start-"]').first()).toBeVisible()
  await expect(page.locator('[id^="s-end-"]').first()).toBeVisible()
})

test('sleep is scoped to the selected child', async ({ page }) => {
  // Same defect the tracker and the feed log each had: reads that ignore
  // `baby_id` while writes carry it. Signed out there is no baby, so another
  // child's row must not count; rows with no id are the legacy bucket and stay.
  await seedStore(page, {})
  await seedSleeps(page, [
    { id: 'other', baby_id: 'some-other-baby', started_at: todayAt(13, 0), ended_at: todayAt(15, 0), note: null },
    { id: 'mine', started_at: todayAt(9, 0), ended_at: todayAt(10, 0), note: null },
  ])
  await page.goto('sleep')
  await hideOverlays(page)

  await expect(page.locator('#sleep-history li')).toHaveCount(1)
  await expect(page.locator('#sleep-history')).toContainText('09:00')
})

test('the sleep moment offers the sleep log, not just its rules', async ({ page }) => {
  // The Day dashboard's tool zone is the promise that the thing you need is
  // where the moment is. A sleep moment used to render the safe-sleep rules and
  // nothing else — the one moment of the day with a timer to start offered
  // nothing to press, because the mapping from activity kind to widget had no
  // branch for it. `momentWidgets` is exhaustive by type now, so a kind with a
  // logger cannot be left unwired.
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [{ time: '00:00', type: 'sleep', mins: 1439, title: 'Night', detail: '' }],
      },
    ],
  })
  await page.goto('daily')
  await hideOverlays(page)

  // Both halves of the logger, and the way to the full page.
  await expect(page.getByRole('button', { name: 'Start sleep' })).toBeVisible()
  // On a phone the form for a past sleep and the rules are folded under
  // their headings — one tap away, and the headings themselves are there.
  for (const fold of ['#day-past-sleep', '#moment-tips-toggle']) {
    if (await page.locator(fold).count()) await page.locator(fold).click()
  }
  await expect(page.getByRole('button', { name: 'Log sleep' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Sleep Log/ })).toBeVisible()
  // The rules stay — they are a safety directive, and this is the moment they
  // apply to.
  await expect(page.getByText(/Back to sleep/i).first()).toBeVisible()
})

test('the dashboard and /sleep run the same console', async ({ page }) => {
  // The rule that stopped the tummy widget being two different instruments: a
  // widget on both a page and the dashboard is one component, so both screens
  // offer the same control with the same name.
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [{ time: '00:00', type: 'sleep', mins: 1439, title: 'Night', detail: '' }],
      },
    ],
  })
  await page.goto('daily')
  await hideOverlays(page)
  await page.getByRole('button', { name: 'Start sleep' }).click()
  await expect(page.getByRole('button', { name: 'They woke up' })).toBeVisible()

  // The same running sleep, seen from the page.
  await page.goto('sleep')
  await hideOverlays(page)
  await expect(page.getByRole('button', { name: 'They woke up' })).toBeVisible()
  await expect(page.getByText('Asleep now').first()).toBeVisible()
})

test('the running clock counts seconds, and reads as a clock', async ({ page }) => {
  // A sleep you have just started is a stopwatch, and it was formatted with
  // `formatDuration` — the helper that writes *quantities* (`45min`, `1h 20m`)
  // and rounds to the minute. So the first sixty seconds of every sleep read
  // `0min`, which is exactly what a button that did nothing also shows. The
  // tummy console has always read `mm:ss`; both go through `formatClock` now.
  await seedStore(page, {})
  await seedSleeps(page, [])
  await page.goto('sleep')
  await hideOverlays(page)

  await page.getByRole('button', { name: 'Start sleep' }).click()

  const clock = page.locator('#sleep-clock')
  await expect(clock).toHaveText(/^\d{2}:\d{2}$/)
  const first = await clock.textContent()
  // It moves within a couple of seconds — the interval is 1s while running, and
  // was 30s, so a clock that shows seconds but only updates twice a minute
  // would pass the format check above and still be wrong.
  await expect(clock).not.toHaveText(first!, { timeout: 4_000 })
})

test('stopping a sleep is as loud as starting one', async ({ page }) => {
  // While a sleep runs there is exactly one action on the screen, and the number
  // it writes is how long the night was — yet it rendered `outline`, the
  // quietest variant in the scale, on a card whose next-loudest element is a
  // clock nobody can press. The variant is the emphasis knob, so it says the
  // same thing in both states.
  await seedStore(page, {})
  await seedSleeps(page, [])
  await page.goto('sleep')
  await hideOverlays(page)
  // Every control has `transition-colors`, and Chromium serialises a colour
  // *mid-transition* in `oklab()` and a settled one in `oklch()` — so reading
  // the two buttons at different points in their transitions compared two
  // spellings of the same pink and failed on a correct build.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' })

  const fill = (name: string) =>
    page.getByRole('button', { name }).evaluate((b) => getComputedStyle(b).backgroundColor)

  const start = await fill('Start sleep')
  await page.getByRole('button', { name: 'Start sleep' }).click()
  // The pointer is left sitting on the button it just clicked, and the button
  // that replaces it inherits that hover — `hover:bg-primary/80`, i.e. the same
  // pink at 80%. Park the mouse first, or this compares a hovered control with
  // a resting one.
  await page.mouse.move(0, 0)
  const stop = await fill('They woke up')

  expect(stop).toBe(start)
  // Filled, not a transparent outline — belt and braces, in case both states
  // ever regress together.
  expect(stop).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/)
})

test('the sleep history scrolls rather than growing the card', async ({ page }) => {
  // A newborn day is six naps and a night, each row expandable into an edit
  // form, and the card grew with all of them — pushing the week chart and the
  // guidance off the bottom of a phone on the page where the day's shape is the
  // point. Capped and scrolled, like the tracker's history beside it.
  await seedStore(page, {})
  await seedSleeps(
    page,
    [
      [8, 0, 9, 0],
      [10, 30, 11, 15],
      [12, 30, 14, 0],
      [15, 0, 15, 45],
      [16, 30, 17, 0],
      [17, 30, 18, 0],
    ].map(([a, b, c, d], i) => ({
      id: `s${i}`,
      started_at: todayAt(a, b),
      ended_at: todayAt(c, d),
      note: null,
    })),
  )
  await page.goto('sleep')
  await hideOverlays(page)

  const box = await page.evaluate(() => {
    const ul = document.getElementById('sleep-history')!
    const viewport = ul.parentElement as HTMLElement
    return {
      content: ul.scrollHeight,
      viewport: viewport.clientHeight,
      scrollable: getComputedStyle(viewport).overflowY,
    }
  })
  expect(box.scrollable).toBe('auto')
  // The content genuinely overflows its viewport, so this is a scroll region in
  // use rather than a cap that never bites.
  expect(box.content).toBeGreaterThan(box.viewport)
  // And every row is still reachable — a cap that clipped would be worse than
  // the card that grew.
  await expect(page.locator('#sleep-history li')).toHaveCount(6)
})
