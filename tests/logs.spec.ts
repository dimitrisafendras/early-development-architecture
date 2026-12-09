import { test, expect } from '@playwright/test'
import { hideOverlays, pickHour, seedFeeds, seedSessions, seedStore, todayAt } from './helpers'

/**
 * Editing a logged feed or tummy session — specifically the date, which the
 * rows could not change at all before: both held the entry's calendar day fixed
 * and rewrote only its clock time, so an entry stamped on the wrong day was
 * uncorrectable.
 */

test.describe('feed log', () => {
  test.beforeEach(async ({ page }) => {
    await seedStore(page, {})
    await seedFeeds(page, [
      { id: 'f1', fed_at: todayAt(9, 44), method: 'bottle', amount_ml: 120, minutes: null, note: null },
    ])
  })

  test('the form has one filled button, and it logs the feed', async ({ page }) => {
    // A strip above the form named the last feed and offered "Repeat last
    // feed" as a second filled button; it was removed. "Log feed" is on a row
    // apart from the fields, at the `lg` height.
    await page.goto('feed')
    await hideOverlays(page)
    const log = page.getByRole('button', { name: 'Log feed' })
    await expect(log).toBeVisible()
    await expect(page.getByRole('button', { name: /Copy last/ })).toHaveCount(0)
    // The repeat is a secondary button, and it says what it logs: the method,
    // then the amount.
    const repeat = page.getByRole('button', { name: /^Repeat \S+ · 120 ml$/ })
    await expect(repeat).toBeVisible()
    await repeat.click()
    await expect(page.locator('#feed-history').getByText('120 ml')).toHaveCount(2)
    const size = await log.evaluate((el) => {
      const row = el.parentElement!.parentElement!
      return { height: el.offsetHeight, alone: [...row.children].every((c) => c === el.parentElement || (c as HTMLElement).offsetTop !== el.parentElement!.offsetTop) }
    })
    expect(size.alone).toBe(true)
    expect(size.height).toBeGreaterThanOrEqual(40)
    // Under "Log feed" on a phone; beside it, at the same height, from `sm`.
    const [logBox, repeatBox] = [(await log.boundingBox())!, (await repeat.boundingBox())!]
    if (page.viewportSize()!.width < 640) {
      expect(repeatBox.y).toBeGreaterThanOrEqual(logBox.y + 40)
    } else {
      expect(repeatBox.x).toBeGreaterThanOrEqual(logBox.x + logBox.width)
      expect(Math.abs(repeatBox.y - logBox.y)).toBeLessThan(1)
      expect(Math.abs(repeatBox.height - logBox.height)).toBeLessThan(1)
    }
  })

  test('on a tablet the glance is one row and the repeat is beside the button', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a width between `sm` and `lg`')
    // Two rows of two half-width cards were 250px for four short numbers, and
    // the repeat had a row of its own with a row of room beside "Log feed".
    await page.setViewportSize({ width: 800, height: 900 })
    await page.goto('feed')
    await hideOverlays(page)
    const tiles = page.locator('[data-slot="stat"]', { has: page.getByText('Since last feed', { exact: true }) }).locator('xpath=..')
    const glance = await tiles.evaluate((grid) => ({
      height: grid.getBoundingClientRect().height,
      tops: new Set([...grid.children].map((c) => Math.round(c.getBoundingClientRect().top))).size,
      count: grid.children.length,
    }))
    expect(glance.count).toBe(4)
    expect(glance.tops).toBe(1)
    expect(glance.height).toBeLessThan(90)
    const logBox = (await page.getByRole('button', { name: 'Log feed' }).boundingBox())!
    const repeatBox = (await page.getByRole('button', { name: /^Repeat / }).boundingBox())!
    expect(repeatBox.x).toBeGreaterThanOrEqual(logBox.x + logBox.width)
    expect(Math.abs(repeatBox.y - logBox.y)).toBeLessThan(1)
  })

  test('a press with no amount asks for it: a question, not a red field', async ({ page }) => {
    await page.goto('feed')
    await hideOverlays(page)
    await page.getByRole('button', { name: 'Log feed' }).click()

    // Nothing was saved, and nothing was marked as wrong.
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'How much was the feed?' })).toBeVisible()
    await expect(page.locator('#feed-history').getByText('120 ml')).toHaveCount(1)
    expect(await page.locator('[aria-invalid="true"]').count()).toBe(0)

    // It opens on the last amount of the same kind, so the answer is one press.
    await expect(dialog.locator('#f-ask')).toHaveValue('120')
    await dialog.getByRole('button', { name: 'Log feed' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('#feed-history').getByText('120 ml')).toHaveCount(2)
  })

  test('the question can be left, or answered with "no amount"', async ({ page }) => {
    await page.goto('feed')
    await hideOverlays(page)
    // A breastfeed has no last value of its kind here: the button waits for one.
    await page.getByRole('radio', { name: 'Breast' }).click()
    await page.getByRole('button', { name: 'Log feed' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'How long was the feed?' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Log feed' })).toBeDisabled()

    // Escape leaves it and saves nothing.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('#feed-history li')).toHaveCount(1)

    // The quiet button saves the feed as it is.
    await page.getByRole('button', { name: 'Log feed' }).click()
    await dialog.getByRole('button', { name: 'Log without it' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('#feed-history li')).toHaveCount(2)
  })

  test('on a phone the glance is short and no clock time is cut', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the phone layout')
    await page.clock.install({ time: new Date(new Date().setHours(12, 0, 0, 0)) })
    await page.goto('feed')
    await hideOverlays(page)
    const tile = page.locator('[data-slot="stat"]', {
      has: page.getByText('Since last feed', { exact: true }),
    })
    const time = tile.getByText('09:44')
    await expect(time).toBeVisible()
    const box = await tile.evaluate((el) => {
      const card = el.getBoundingClientRect()
      const grid = el.parentElement!.getBoundingClientRect()
      const at = [...el.querySelectorAll('span')].find((s) => s.textContent?.trim().endsWith('09:44') && !s.querySelector('.truncate'))!
      const r = at.getBoundingClientRect()
      return { grid: grid.height, inside: r.right <= card.right && r.bottom <= card.bottom }
    })
    // Four full tiles were 264px above the form.
    expect(box.grid).toBeLessThan(160)
    expect(box.inside).toBe(true)
  })

  test('on a small phone the page ends at the button: no scroll to log a feed', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the phone layout')
    // 360x640 is the smallest screen the page is held to. The tab bar is a
    // fixed overlay, so "in view" means above it, not above the fold. No
    // `hideOverlays` here: the tab bar is what is measured against.
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto('feed')
    const log = page.getByRole('button', { name: 'Log feed' })
    await expect(log).toBeVisible()
    const bar = await page.locator('nav[aria-label="App"]').boundingBox()
    const box = await log.boundingBox()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(box!.y + box!.height).toBeLessThan(bar!.y)
    // The same on the two other logging pages, for the button that starts.
    for (const [path, name] of [
      ['sleep', 'Start sleep'],
      ['tracker', /Start session/],
    ] as const) {
      await page.goto(path)
      const start = page.getByRole('button', { name })
      await expect(start).toBeVisible()
      const b = await start.boundingBox()
      expect(b!.y + b!.height, path).toBeLessThan(bar!.y)
    }
  })

  test('the averages cover a week or a month, and leave today out', async ({ page }) => {
    // Two finished days inside the week (300 ml in two feeds, 200 ml in one),
    // one only the month reaches (400 ml in two), and today's 120 ml, which
    // counts for nothing until the day is over.
    await seedFeeds(page, [
      { id: 'f1', fed_at: todayAt(9, 44), method: 'bottle', amount_ml: 120, minutes: null, note: null },
      { id: 'a1', fed_at: todayAt(8, 0, -1), method: 'bottle', amount_ml: 100, minutes: null, note: null },
      { id: 'a2', fed_at: todayAt(14, 0, -1), method: 'bottle', amount_ml: 200, minutes: null, note: null },
      { id: 'a3', fed_at: todayAt(8, 0, -3), method: 'bottle', amount_ml: 200, minutes: null, note: null },
      { id: 'a4', fed_at: todayAt(8, 0, -20), method: 'bottle', amount_ml: 150, minutes: null, note: null },
      { id: 'a5', fed_at: todayAt(14, 0, -20), method: 'bottle', amount_ml: 250, minutes: null, note: null },
    ])
    await page.goto('feed')
    await hideOverlays(page)
    const averages = page.locator('#feed-averages')
    // Week: 500 ml and 3 feeds over 2 days.
    await expect(averages).toContainText('250ml')
    await expect(averages).toContainText('1.5')
    await expect(averages).toContainText('167ml')
    await expect(page.getByText('Average of the 2 days with feeds logged.', { exact: false })).toBeVisible()

    // The card stretches the range control, so its two options share the track
    // equally. They were as wide as their labels, with most of the track empty.
    const month = page.getByRole('radio', { name: 'Month' })
    const track = page.getByRole('radiogroup').filter({ has: month })
    const [weekBox, monthBox, trackBox] = await Promise.all([
      page.getByRole('radio', { name: 'Week' }).boundingBox(),
      month.boundingBox(),
      track.boundingBox(),
    ])
    expect(Math.abs(weekBox!.width - monthBox!.width)).toBeLessThan(1)
    expect(weekBox!.width + monthBox!.width).toBeGreaterThan(trackBox!.width - 16)

    // Month: 900 ml and 5 feeds over 3 days.
    await month.click()
    await expect(averages).toContainText('300ml')
    await expect(averages).toContainText('1.7')
    await expect(averages).toContainText('180ml')
    // The history reaches as far back as the month does.
    await expect(page.locator('#feed-history li')).toHaveCount(6)
  })

  test('the editor offers a full date and time, not a bare clock', async ({ page }) => {
    await page.goto('feed')
    await hideOverlays(page)
    await page.getByLabel('Edit').first().click()

    // Two fields, one moment: the date, and beside it the time.
    const picker = page.locator('#f-when-f1')
    await expect(picker).toBeVisible()
    await expect(page.locator('#f-when-f1-time')).toContainText('09:44')
    // The old control was `<input type="time">`; the DS picker is what should
    // be here, and it carries the date.
    await expect(picker).toContainText(/Today|\d{1,2} \w{3}/)
  })

  test('a feed can be moved to another day, keeping its time and amount', async ({ page }) => {
    await page.goto('feed')
    await hideOverlays(page)
    await page.getByLabel('Edit').first().click()
    await page.locator('#f-when-f1').click()

    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const key = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
    await page.locator(`button[data-day="${key}"]`).click()
    await page.getByRole('button', { name: 'Save' }).click()

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('eda-feeds-local')!))
    expect(stored[0].fed_at.startsWith(key)).toBe(true)
    expect(stored[0].amount_ml).toBe(120)
    // The row stays, filed under Yesterday. It used to vanish — `/feed` listed
    // today only, so the one edit whose whole purpose is moving an entry to
    // another day made it disappear, and the caregiver had no way to see the
    // correction had landed where they meant.
    await expect(page.getByLabel('Edit')).toHaveCount(1)
    await expect(page.getByText('Yesterday')).toBeVisible()
  })

  test('the next feed counts from the last logged feed, not from the plan', async ({ page }) => {
    // The seeded feed is at 09:44. Every planned feed starts on a five-minute
    // mark, and so does the gap between them — so a due time ending in 4 or 9
    // can only have come from the logged feed moving the day. The first
    // version read the next planned slot, which a baby does not keep to.
    // At noon, so the 09:44 feed is in today's cycle whenever the suite runs.
    await page.clock.install({ time: new Date(new Date().setHours(12, 0, 0, 0)) })
    await page.goto('feed')
    await hideOverlays(page)
    const tile = page.locator('[data-slot="stat"]', {
      has: page.getByText('Next feed', { exact: true }),
    })
    await expect(tile).toContainText(/· \d{2}:\d[49]/)
  })

  test('a future date cannot be chosen', async ({ page }) => {
    await page.goto('feed')
    await hideOverlays(page)
    await page.getByLabel('Edit').first().click()
    await page.locator('#f-when-f1').click()

    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const key = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
    await expect(page.locator(`button[data-day="${key}"]`)).toBeDisabled()
  })
})

test.describe('tummy sessions', () => {
  test.beforeEach(async ({ page }) => {
    await seedStore(page, {})
    await seedSessions(page, [
      { id: 's1', started_at: todayAt(10, 0), ended_at: todayAt(10, 8) },
    ])
  })

  test('one date governs both times, and the duration survives the move', async ({ page }) => {
    await page.goto('tracker')
    await hideOverlays(page)
    await page.getByLabel('Edit').first().click()

    // One date field, two time fields — a session is one sitting, so start and
    // stop cannot drift onto different days.
    await expect(page.locator('#s-s1-date')).toBeVisible()
    await expect(page.locator('#s-s1-start')).toBeVisible()
    await expect(page.locator('#s-s1-end')).toBeVisible()

    await page.locator('#s-s1-date').click()
    await page.getByRole('button', { name: 'Yesterday' }).click()
    await page.getByRole('button', { name: 'Save' }).click()

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('eda-tummy-local')!))
    const mins = Math.round(
      (new Date(stored[0].ended_at).getTime() - new Date(stored[0].started_at).getTime()) / 60000,
    )
    expect(mins).toBe(8)
    await expect(page.getByText('Yesterday')).toBeVisible()
  })

  test('a stop before the start is refused, with a reason', async ({ page }) => {
    await page.goto('tracker')
    await hideOverlays(page)
    await page.getByLabel('Edit').first().click()

    await page.locator('#s-s1-end').click()
    // Pick an hour well before the 10:00 start.
    await pickHour(page, 2)

    await expect(page.locator('#s-s1-end')).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
    await expect(page.getByText(/stop time has to come after/i)).toBeVisible()
  })
})

test('an untouched time field follows the clock, a picked one stays put', async ({ page }) => {
  // The field used to be stamped once when the form mounted, so a page left
  // open offered a stale time for a feed that is almost always happening now.
  await page.clock.install({ time: new Date(2026, 5, 10, 10, 0, 0) })
  await seedStore(page, {})
  await seedFeeds(page, [])
  await page.goto('feed')
  await hideOverlays(page)

  const time = page.locator('#f-when-time')
  await expect(time).toContainText('10:00')
  await page.clock.fastForward('20:00')
  await expect(time).toContainText('10:20')

  // Once a time is picked it is the caregiver's, and the clock leaves it alone.
  await time.click()
  await pickHour(page, 8)
  await expect(time).toContainText('08:20')
  await page.clock.fastForward('20:00')
  await expect(time).toContainText('08:20')
})

test('on a phone the whole clock is on the screen, and OK can be pressed', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the phone layout')
  // The dial with its offsets is 450px tall. On a phone neither the room above
  // the time field nor the room below it holds that, and the popup was put
  // where it overflowed least: its first row above the screen, or its OK
  // button below it. The second size is the same phone on its side, where the
  // stacked dial is taller than the screen itself.
  await seedStore(page, {})
  await seedFeeds(page, [])
  for (const size of [
    { width: 360, height: 640 },
    { width: 740, height: 360 },
  ]) {
    await page.setViewportSize(size)
    await page.goto('feed')
    const time = page.locator('#f-when-time')
    await time.click()
    const popup = page.locator('[data-slot="popover-content"]')
    const ok = popup.getByRole('button', { name: 'OK' })
    await expect(ok).toBeVisible()
    // Polled: the popup opens with a 100 ms zoom, which moves its edges.
    await expect
      .poll(
        () =>
          popup.evaluate((el) => {
            const inView = (node: Element) => {
              const r = node.getBoundingClientRect()
              return r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth
            }
            const done = [...el.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
            const r = done.getBoundingClientRect()
            return {
              popup: inView(el),
              firstRow: inView(el.querySelector('button')!),
              dial: inView(el.querySelector('[role="slider"]')!),
              // No `hideOverlays` here: the tab bar must not be over the button.
              pressable: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === done,
              scrolls: el.scrollHeight > el.clientHeight,
            }
          }),
        { message: `${size.width}x${size.height}` },
      )
      .toEqual({ popup: true, firstRow: true, dial: true, pressable: true, scrolls: false })
    await pickHour(page, 8)
    await expect(time).toContainText('08:')
  }
})

test('with nothing logged, the next feed is the next planned one', async ({ page }) => {
  await seedStore(page, {})
  await seedFeeds(page, [])
  await page.goto('feed')
  await hideOverlays(page)
  const tile = page.locator('[data-slot="stat"]', {
    has: page.getByText('Next feed', { exact: true }),
  })
  // A planned slot: on a five-minute mark.
  await expect(tile).toContainText(/· \d{2}:\d[05]/)
})

test('a past tummy session can be logged by hand', async ({ page }) => {
  // The timer is still how you record a session; this is how you record the one
  // you forgot to time. It lives in History, beside the list it lands in.
  await page.goto('tracker')
  await hideOverlays(page)

  const before = await page.locator('#tummy-history li').count()
  await page.getByRole('button', { name: /Log a past session/ }).click()
  await expect(page.locator('#s-new-date')).toBeVisible()
  // The default draft is the last ten minutes, so it saves without edits.
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.locator('#tummy-history li')).toHaveCount(before + 1)
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('eda-tummy-local') ?? '[]'),
  )
  expect(stored.length).toBe(before + 1)
})

test('a hand-logged session cannot end in the future', async ({ page }) => {
  // At noon, so 23:00 is ahead of the clock at every hour the suite runs: with
  // the real clock this failed from 23:00 to midnight.
  await page.clock.install({ time: new Date(new Date().setHours(12, 0, 0, 0)) })
  await page.goto('tracker')
  await hideOverlays(page)
  await page.getByRole('button', { name: /Log a past session/ }).click()

  // Push the stop time to 23:59, which is ahead of the frozen test clock.
  await page.locator('#s-new-end').click()
  await pickHour(page, 23)
  await expect(page.getByText(/cannot end in the future/i)).toBeVisible()
})

/**
 * Every logging page ends in the same history: what you have recorded, newest
 * first, grouped by day, capped and scrolled. Two of the three showed *today
 * only* and grew with it — so a feed at 23:50 or a night that ran to 06:00 left
 * the page at midnight, and a newborn's eight feeds pushed the chart and the
 * guidance off the bottom of a phone. `HistoryList` is the one list now.
 */
test.describe('history', () => {
  const pages = [
    {
      path: 'feed',
      id: '#feed-history',
      seed: (page: import('@playwright/test').Page) =>
        seedFeeds(page, [
          { id: 'a', fed_at: todayAt(9, 0), method: 'bottle', amount_ml: 120, minutes: null, note: null },
          { id: 'b', fed_at: todayAt(20, 0, -1), method: 'bottle', amount_ml: 90, minutes: null, note: null },
          { id: 'c', fed_at: todayAt(20, 0, -3), method: 'bottle', amount_ml: 90, minutes: null, note: null },
        ]),
    },
    {
      path: 'tracker',
      id: '#tummy-history',
      seed: (page: import('@playwright/test').Page) =>
        seedSessions(page, [
          { id: 'a', started_at: todayAt(9, 0), ended_at: todayAt(9, 5) },
          { id: 'b', started_at: todayAt(20, 0, -1), ended_at: todayAt(20, 8, -1) },
          { id: 'c', started_at: todayAt(20, 0, -3), ended_at: todayAt(20, 8, -3) },
        ]),
    },
  ]

  for (const { path, id, seed } of pages) {
    test(`/${path} shows other days, labelled and capped`, async ({ page }) => {
      await seed(page)
      await page.goto(path)
      await hideOverlays(page)

      const list = page.locator(id)
      await expect(list.locator('li')).toHaveCount(3)
      // Today and Yesterday by name, and the older one by its date — a bare
      // `20:00` means nothing once the list runs past midnight.
      await expect(list.getByText('Today', { exact: true })).toBeVisible()
      await expect(list.getByText('Yesterday', { exact: true })).toBeVisible()
      await expect(list.locator('p')).toHaveCount(3)

      // One scroll region, one cap, on every page that has a history.
      const capped = await list.evaluate((el) => {
        const viewport = el.parentElement as HTMLElement
        return {
          overflow: getComputedStyle(viewport).overflowY,
          max: getComputedStyle(viewport).maxHeight,
        }
      })
      expect(capped.overflow).toBe('auto')
      expect(capped.max).toBe('288px')
    })
  }
})
