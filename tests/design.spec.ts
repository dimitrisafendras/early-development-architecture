import { test, expect } from '@playwright/test'
import { hideOverlays, hueGap, hueOf, seedFeeds, seedStore } from './helpers'

test.describe('a decimal in a stepper field, on a phone set to Greek', () => {
  // The suite runs in `en-GB`, where a dot is the decimal point, so it could
  // never see this: Base UI read the text in the *browser's* locale, and in
  // Greek a dot is the thousands separator. A weight typed as "7.25" was
  // saved as 725 kg — and in an English browser "7,25" was, too. Neither is a
  // setting of the app; it is the phone's language.
  test.use({ locale: 'el-GR' })

  test('a dot and a comma are both the decimal point', async ({ page }) => {
    await page.goto('design-system')
    await hideOverlays(page)
    const field = page.locator('#ds-weight')
    await field.scrollIntoViewIfNeeded()

    for (const typed of ['7.25', '7,25']) {
      await field.click()
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type(typed)
      await page.keyboard.press('Tab')
      await expect(field, `typed ${typed}`).toHaveValue('7.25')
    }

    // A phone's keyboard sends no usable key: the comma arrives in the text.
    await field.fill('6,5')
    await page.keyboard.press('Tab')
    await expect(field).toHaveValue('6.5')
  })
})

/**
 * The design-system invariants that are cheap to break and expensive to notice:
 * activity hue separation, the theme × palette matrix, the control scale, and
 * the tab icons.
 */

test('the eight activity hues are all distinct', async ({ page }) => {
  await seedStore(page, {})
  await page.goto('design-system')

  const hues = await page.evaluate(() =>
    [...document.querySelectorAll('[data-hue]')].map((e) => e.textContent),
  )
  expect(hues).toHaveLength(8)
  const numbers = hues.map((h) => Number(String(h).replace('°', '')))
  expect(numbers.every((n) => Number.isFinite(n))).toBe(true)
  expect(new Set(numbers).size).toBe(8)

  // Hue is often the only thing telling these apart, so near-neighbours are a
  // bug — `care` and `feed` once sat 22° apart and read as the same colour.
  let min = 360
  let pair: [number, number] = [0, 0]
  for (let i = 0; i < numbers.length; i++) {
    for (let j = i + 1; j < numbers.length; j++) {
      const gap = hueGap(numbers[i], numbers[j])
      if (gap < min) {
        min = gap
        pair = [numbers[i], numbers[j]]
      }
    }
  }
  // The real floor is 27.6° (wind vs active at the 400 step), which is the best
  // any eight Tailwind families achieve once both painted steps are counted.
  // 26 leaves room for browser rounding while still catching the 22° care/feed
  // collision this search exists to prevent.
  expect(min, `closest hues: ${pair[0]}° and ${pair[1]}°`).toBeGreaterThanOrEqual(26)
})

test('activity colours do not follow the palette', async ({ page }) => {
  // An activity's colour is a fixed meaning: sleep is indigo whichever child
  // the app is set up for.
  const read = async (palette: 'blue' | 'red') => {
    await seedStore(page, { palette })
    await page.goto('design-system')
    return page.evaluate(() =>
      [...document.querySelectorAll('[data-hue]')].map((e) => e.textContent),
    )
  }
  const blue = await read('blue')
  const red = await read('red')
  expect(blue).toEqual(red)
})

for (const dark of [true, false]) {
  for (const palette of ['blue', 'red'] as const) {
    test(`renders in ${dark ? 'dark' : 'light'} × ${palette}`, async ({ page }) => {
      await seedStore(page, { dark, palette })
      await page.goto('schedule')

      const root = page.locator('html')
      await expect(root).toHaveAttribute('data-theme', dark ? 'dark' : 'light')
      await expect(root).toHaveAttribute('data-palette', palette)

      // Foreground and background must not collapse into each other.
      const { fg, bg } = await page.evaluate(() => {
        const s = getComputedStyle(document.body)
        return { fg: s.color, bg: s.backgroundColor }
      })
      expect(fg).not.toBe(bg)
      await expect(page.locator('h1')).toBeVisible()
    })
  }
}

test('controls in a row share one height', async ({ page }) => {
  // The control scale exists because a row used to be 36/44/44 on a phone and
  // 36/32/32 from `sm`.
  await seedStore(page, {})
  await page.goto('schedule')
  await hideOverlays(page)

  const heights = await page.locator('ol > li').first().evaluate((row) => {
    // Ids carry a per-row uid, not the index — the list re-sorts itself, so an
    // index-keyed id would follow the wrong moment.
    const sel = ['slot-time-', 'slot-mins-', 'slot-what-']
    return sel
      .map((prefix) => row.querySelector(`[id^="${prefix}"]`))
      .filter(Boolean)
      // The stepper's id is on its inner <input>; the control is the shell
      // around it, which is what has to match the row.
      .map((el) => el!.closest('[data-slot]') ?? el!)
      .map((el) => Math.round((el as HTMLElement).getBoundingClientRect().height))
  })
  expect(heights.length).toBeGreaterThan(1)
  expect(new Set(heights).size, `heights: ${heights.join(', ')}`).toBe(1)
})

test('the tab icons all resolve', async ({ page }) => {
  await seedStore(page, {})
  await page.goto('')

  const links = await page.locator('link[rel~="icon"]').evaluateAll((els) =>
    els.map((e) => (e as HTMLLinkElement).href),
  )
  expect(links.length).toBeGreaterThan(0)
  for (const href of links) {
    const res = await page.request.get(href)
    expect(res.status(), href).toBe(200)
    // The base path is applied once, not twice — a hand-written base doubled it
    // in dev and the tab icon 404'd.
    expect(href).not.toMatch(/early-development-architecture\/early-development-architecture/)
  }
})

test('SegmentedGroup is a radiogroup, not a row of buttons', async ({ page }) => {
  // A segmented control is a single-choice control: one Tab stop, arrows move
  // the selection, and a screen reader hears "2 of 9". A row of aria-pressed
  // buttons says none of that.
  await seedStore(page, {})
  await page.goto('schedule')
  await hideOverlays(page)
  await page.getByRole('button', { name: /Create all nine/ }).click()

  const group = page.getByRole('radiogroup').first()
  await expect(group).toBeVisible()
  const options = group.getByRole('radio')
  await expect(options).toHaveCount(9)
  await expect(options.first()).toHaveAttribute('aria-checked', 'true')

  // Roving tabindex: the group costs one Tab stop, not nine.
  const tabbable = await options.evaluateAll(
    (els) => els.filter((e) => e.getAttribute('tabindex') === '0').length,
  )
  expect(tabbable).toBe(1)

  // The arrows move the selection.
  await options.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(options.nth(1)).toHaveAttribute('aria-checked', 'true')
})

test('a segmented group is the same height as the fields beside it', async ({ page }) => {
  // The track carries the control height, not the items inside it. Sizing the
  // items instead left the group its own padding taller than everything it
  // stood next to — 40px against a 32px stepper, on the one row where the two
  // are always side by side.
  await seedStore(page, {})
  await page.goto('feed')
  await hideOverlays(page)

  const heights = await page.evaluate(() => {
    const segmented = document.querySelector('[role="radiogroup"]')
    const stepper = document.querySelector('[data-slot="number-input"]')
    return [segmented, stepper]
      .filter(Boolean)
      .map((el) => Math.round((el as HTMLElement).getBoundingClientRect().height))
  })
  expect(heights).toHaveLength(2)
  expect(new Set(heights).size, `heights: ${heights.join(', ')}`).toBe(1)
})

test('the in-use badge does not change the height of the row it sits in', async ({ page }) => {
  // It appears on exactly one program of the nine, so a badge taller than the
  // line it shares would make the whole panel below it jump as you step along
  // the axis.
  await seedStore(page, {})
  await page.goto('schedule')
  await hideOverlays(page)
  await page.getByRole('button', { name: /Create all nine/ }).click()

  const options = page.getByRole('radiogroup').first().getByRole('radio')
  // The heading row the badge shares, not the whole panel: the summary and the
  // "next change" sentence below it wrap to different line counts per program
  // on a phone, which is content changing height, not layout jitter.
  const heading = page.locator('[data-slot="band-heading"]').first()
  const seen = new Set<number>()
  const count = await options.count()
  for (let i = 0; i < count; i++) {
    await options.nth(i).click()
    seen.add(Math.round((await heading.boundingBox())!.height))
  }
  expect(seen.size, `heading heights: ${[...seen].join(', ')}`).toBe(1)
})

test('the tracker console draws the sessions the day program plans', async ({ page }) => {
  // The target is age-derived and the day program is authored by hand, so the
  // two can disagree — the newborn sample day plans 15 min against a 5 min
  // target. They used to live on separate pages, where that was invisible.
  await seedStore(page, {})
  await page.goto('tracker')
  await hideOverlays(page)

  const card = page.locator('[data-slot="card"]', { hasText: /Start session|Stop session/ }).first()
  // Counted in sessions, because the bar is: one block per planned session.
  // And exactly one scale is named — the plan's, when the day has one. Both at
  // once ("Day plans 15 · Daily target: 5") made every glance ask which of the
  // two the console was actually measuring.
  await expect(card).toContainText(/of \d+ sessions planned/)
  await expect(card).toContainText(/Day plan: \d+ min/)
  await expect(card).not.toContainText(/Daily target/)
})

test('the dashboard and /tracker run the same tummy console', async ({ page }) => {
  // They had drifted into two different instruments — a session bar on the page
  // and a progress ring with its own clock and labels on the dashboard. Feeds
  // were already shared (FeedProgress + AddFeedForm); this is the other half.
  await seedStore(page, {})

  await page.goto('tracker')
  await hideOverlays(page)
  const onPage = page.locator('[data-slot="card"]', { hasText: /Start session|Stop session/ }).first()
  const caption = (await onPage.textContent())!.match(/of (\d+) sessions planned/)
  expect(caption, 'the tracker states the plan').not.toBeNull()

  await page.goto('')
  await hideOverlays(page)
  // The dashboard shows the console only while a tummy moment is selected.
  // Wait for the timeline to hydrate first — clicking into a half-rendered list
  // selects nothing and the assertion below then measures the wrong card.
  const moment = page.getByRole('button', { name: /Tummy time/i }).first()
  await expect(moment).toBeVisible()
  await moment.click()
  const onDash = page.locator('[data-slot="card"]', { hasText: /Start session|Stop session/ }).first()
  await expect(onDash).toContainText(`of ${caption![1]} sessions planned`)
  await expect(onDash).toContainText(/Day plan: \d+ min/)
})

test('tummy minutes pour across the planned blocks, continuing where they left off', async ({
  page,
}) => {
  // Sessions used to map one-to-one onto blocks, so stopping a five-minute block
  // at one minute left it a fifth full for ever and pressing Start again opened
  // the *next* block. Minutes fill in order instead.
  await seedStore(page, {})
  await page.addInitScript(() => {
    const now = Date.now()
    const mk = (agoMin: number, len: number) => ({
      id: 's' + agoMin,
      started_at: new Date(now - agoMin * 60000).toISOString(),
      ended_at: new Date(now - (agoMin - len) * 60000).toISOString(),
    })
    // 4 minutes banked, in two sittings — and today, not before midnight.
    localStorage.setItem('eda-tummy-local', JSON.stringify([mk(6, 3), mk(2, 1)]))
  })
  await page.goto('tracker')
  await hideOverlays(page)

  const blocks = page.locator('[data-slot="session-block"]')
  await expect(blocks.first()).toBeVisible()
  const solid = await blocks.evaluateAll((els) =>
    els.map((e) => Number((e as HTMLElement).dataset.solid)),
  )
  // Two sittings, one block: 4 of the first block's 5 minutes, not 3 in block
  // one and 1 in block two.
  expect(solid.length).toBeGreaterThan(1)
  expect(solid[0]).toBeGreaterThan(solid[1])
  expect(solid[1]).toBe(0)
})

test('a planned session that filled goes green, and the caption dates it', async ({ page }) => {
  // Every block in the accent said only "some progress"; which of the planned
  // sessions are actually behind you was left to the caption alone. And the
  // caption used to put a bare "01:46–01:48" after a count of sessions, which
  // read as a duration, or as the window they fall in — anything but the one
  // fact it carries.
  await seedStore(page, {})
  await page.addInitScript(() => {
    const now = Date.now()
    const mk = (agoMin: number, len: number) => ({
      id: 's' + agoMin,
      started_at: new Date(now - agoMin * 60000).toISOString(),
      ended_at: new Date(now - (agoMin - len) * 60000).toISOString(),
    })
    // 12 minutes against the no-baby day's three 10-minute sessions: the first
    // filled exactly, and 2 minutes spilled into the second.
    localStorage.setItem('eda-tummy-local', JSON.stringify([mk(40, 10), mk(3, 2)]))
  })
  await page.goto('tracker')
  await hideOverlays(page)

  const blocks = page.locator('[data-slot="session-block"]')
  await expect(blocks.first()).toBeVisible()
  // The first is done and says so; the one it spilled into is not.
  await expect(blocks.nth(0)).toHaveAttribute('data-filled', '')
  await expect(blocks.nth(1)).not.toHaveAttribute('data-filled', '')

  const console_ = page
    .locator('[data-slot="card"]')
    .filter({ has: blocks })
    .first()
  // Labelled, one instant, and on a 24-hour clock — no stray AM/PM inline.
  await expect(console_).toContainText(/last at [0-2]\d:\d\d/)
  await expect(console_).not.toContainText(/\d\d:\d\d[–-]\d\d:\d\d/)
})

test('the day layout setting moves the schedule from the side to the top', async ({ page }) => {
  // Two layouts of the same two things. The strip is not a second component —
  // same steps, same rail, same content — so the thing worth asserting is that
  // the axis actually changes and that the day is still all there.
  await seedStore(page, {})
  await page.goto('')
  await hideOverlays(page)

  const list = page.locator('ol').filter({ has: page.locator('li') }).first()
  await expect(list).toBeVisible()
  const steps = await list.locator('> li').count()
  expect(steps).toBeGreaterThan(5)
  // Side by side: the list stacks, so it is not a flex row.
  expect(await list.evaluate((el) => getComputedStyle(el).flexDirection === 'row' && getComputedStyle(el).display === 'flex')).toBe(false)

  await seedStore(page, { timelineLayout: 'top' })
  await page.goto('')
  await hideOverlays(page)

  const strip = page.locator('ol').filter({ has: page.locator('li') }).first()
  await expect(strip).toBeVisible()
  // Across the top: a flex row, the same number of moments, and a viewport that
  // scrolls sideways rather than down.
  expect(await strip.evaluate((el) => getComputedStyle(el).display)).toBe('flex')
  expect(await strip.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
  expect(await strip.locator('> li').count()).toBe(steps)
  expect(
    await strip.evaluate((el) => getComputedStyle(el.parentElement!).overflowX),
  ).toBe('auto')
})

test('the running clock reads elapsed against the planned session length', async ({ page }) => {
  // The plan already says how long this sitting should be; a bare elapsed time
  // gave the number nothing to measure itself against.
  await seedStore(page, {})
  await page.goto('tracker')
  await hideOverlays(page)

  // Scoped by the bar, not by the button: filtering the card on "Stop session"
  // makes the locator stop matching the moment the session ends.
  const console_ = page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="session-block"]') })
    .first()

  await page.getByRole('button', { name: /Start session/ }).click()
  await expect(console_).toContainText(/\d\d:\d\d\s*\/\s*\d\d:\d\d/)

  await page.getByRole('button', { name: /Stop session/ }).click()
  // Stopped, it goes back to the day's total against the target.
  await expect(console_).toContainText(/\d+\s*\/\s*\d+\s*min/)
})

test('the plan governs the console, and the age guidance judges the plan', async ({ page }) => {
  // The console used to serve two masters — the bar scaled by the day program,
  // "done" and the green fill scaled by the age target — so the newborn day
  // announced the target met with two of its three blocks still empty.
  await seedStore(page, {})
  await page.goto('tracker')
  await hideOverlays(page)

  const console_ = page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="session-block"]') })
    .first()
  // One scale is named, and it is the plan's.
  await expect(console_).toContainText(/Day plan: \d+ min/)
  await expect(console_).not.toContainText(/Daily target/)

  // The age target has not vanished — it judges the plan where the plan is
  // written, which is the only place the plan can still be changed.
  await page.goto('schedule')
  await hideOverlays(page)
  await page.getByRole('button', { name: /Create all nine/ }).click()
  // The second program: the newborn day is feeds and sleeps only, so it plans
  // no movement and there is nothing there for the guidance to judge.
  await page.getByRole('radio').nth(1).click()
  await expect(page.getByText(/the guidance at this age is \d+ min/)).toBeVisible()
})

test('the console’s two readings of the day cannot contradict each other', async ({ page }) => {
  // The big figure printed a *rounded* total while "to go" was computed from the
  // raw one, so a day 24 seconds short of its plan read "30 / 30 min" and
  // "1 MIN TO GO" on the same line. Both come off one displayed total now.
  await seedStore(page, {})
  await page.addInitScript(() => {
    const now = Date.now()
    // 29 minutes 40 seconds: rounds up to the goal, is not the goal.
    localStorage.setItem(
      'eda-tummy-local',
      JSON.stringify([
        {
          id: 'nearly',
          started_at: new Date(now - 60 * 60000).toISOString(),
          ended_at: new Date(now - 60 * 60000 + 29 * 60000 + 40 * 1000).toISOString(),
        },
      ]),
    )
  })
  await page.goto('tracker')
  await hideOverlays(page)

  const console_ = page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="session-block"]') })
    .first()
  const text = await console_.innerText()
  const readout = text.match(/(\d+)\s*\/\s*(\d+)\s*min/)
  expect(readout).not.toBeNull()
  const [, done, goal] = readout!.map(Number)
  const toGo = Number(text.match(/(\d+)\s*min to go/i)?.[1] ?? 0)
  // Whatever the numbers are, the two statements have to be the same statement.
  expect(done + toGo).toBe(goal)
})

test('every label on the day timeline clears 4.5:1', async ({ page }) => {
  // The Wiki chip on the focused moment took `color: a.accent` — the 500 the
  // rail and the card edge are drawn in. That is a line colour: behind the
  // chip's own 8% tint of the same hue it measured 1.82:1 for play and 4.05:1
  // for sleep, i.e. all eight activities failing on 13px text. The design system
  // already keeps a readable pair per hue (700 light / 400 dark) and the time on
  // the same card was using it.
  //
  // Composited, not naive: the chip's background is translucent, so reading the
  // first non-transparent ancestor colour reports a ratio of 1 against itself.
  for (const dark of [false, true]) {
    await seedStore(page, { dark, palette: 'blue' })
    await page.goto('daily')
    await hideOverlays(page)

    const worst = await page.evaluate(() => {
      const parse = (c: string) => {
        const m = c.match(/rgba?\(([^)]+)\)/)
        if (!m) return null
        const p = m[1].split(',').map(Number)
        return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
      }
      const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
        const f = (v: number) => {
          v /= 255
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
      }
      /** Flatten every translucent layer above the element onto opaque white/black. */
      const backdrop = (el: Element) => {
        const stack: { r: number; g: number; b: number; a: number }[] = []
        let n: Element | null = el
        while (n) {
          const c = parse(getComputedStyle(n).backgroundColor)
          if (c && c.a > 0) {
            stack.push(c)
            if (c.a === 1) break
          }
          n = n.parentElement
        }
        let out = stack.length && stack[stack.length - 1].a === 1 ? stack.pop()! : { r: 255, g: 255, b: 255, a: 1 }
        for (let i = stack.length - 1; i >= 0; i--) {
          const c = stack[i]
          out = {
            r: c.r * c.a + out.r * (1 - c.a),
            g: c.g * c.a + out.g * (1 - c.a),
            b: c.b * c.a + out.b * (1 - c.a),
            a: 1,
          }
        }
        return out
      }
      let min = 99
      let label = ''
      for (const el of Array.from(document.querySelectorAll('ol li *'))) {
        const text = Array.from(el.childNodes)
          .filter((n) => n.nodeType === 3 && n.textContent?.trim())
          .map((n) => n.textContent!.trim())
          .join('')
        if (!text) continue
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) continue
        const cs = getComputedStyle(el)
        const fg = parse(cs.color)
        if (!fg) continue
        const l1 = lum(fg)
        const l2 = lum(backdrop(el))
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
        if (ratio < min) {
          min = ratio
          label = text.slice(0, 30)
        }
      }
      return { min: Math.round(min * 100) / 100, label }
    })

    expect(worst.min, `${dark ? 'dark' : 'light'}: "${worst.label}"`).toBeGreaterThanOrEqual(4.5)
  }
})

test('both halves of the dashboard offer the way back to now', async ({ page, isMobile }) => {
  // The timeline's control appeared only once the live step had scrolled out of
  // view. But scrolling is not the only way to stop looking at now: tapping the
  // step directly above it puts the whole moment card on something that is not
  // happening while the live step stays perfectly visible — so the one control
  // that undoes what you just did was hidden precisely when you had just done
  // it. Both halves are showing one moment, so both offer the way out of it.
  for (const timelineLayout of ['side', 'top'] as const) {
    await seedStore(page, { timelineLayout })
    await page.goto('daily')
    await hideOverlays(page)

    const jump = page.getByRole('button', { name: /Jump to now/ })
    const steps = page.locator('ol li button[aria-pressed]')
    await expect(steps.first()).toBeVisible()
    // Following the clock, with the live step centred: nothing to go back to.
    await expect(jump).toHaveCount(0)

    // Its own neighbour — deliberately a step that is still on screen, which is
    // the case the old "is it in view" test got wrong.
    const nowIdx = await steps.evaluateAll((els) =>
      els.findIndex((b) => b.getAttribute('aria-current') === 'step'),
    )
    await steps.nth(nowIdx > 0 ? nowIdx - 1 : 1).click()
    // Both halves from `lg`. On a phone the day's card is headed by its title
    // alone, so the moment card's copy is the one way back.
    await expect(jump).toHaveCount(isMobile ? 1 : 2)

    await jump.first().click()
    await expect(jump).toHaveCount(0)
  }
})

test('sessions are scoped to one baby', async ({ page }) => {
  // Reads had no baby filter while writes carried one, so a second child's
  // tummy time filled the first's bar and was judged against the first's age.
  await seedStore(page, {})
  await page.addInitScript(() => {
    const now = Date.now()
    localStorage.setItem(
      'eda-tummy-local',
      JSON.stringify([
        {
          id: 'other',
          baby_id: 'some-other-baby',
          started_at: new Date(now - 30 * 60000).toISOString(),
          ended_at: new Date(now - 20 * 60000).toISOString(),
        },
      ]),
    )
  })
  await page.goto('tracker')
  await hideOverlays(page)

  // No baby on file here, so another baby's session must not be counted.
  const history = page.locator('[data-slot="card"]', { hasText: /Log a past session/ }).first()
  await expect(history).toContainText(/No tummy sessions logged yet/)
})

test('selecting a step animates colour, never geometry', async ({ page }) => {
  // **One animation at a time.** Selecting a step grows the cell (288px to 416px
  // in the strip), its padding and its mark, and at the same moment the timeline
  // starts a smooth scroll to centre it. While that geometry was transitioned the
  // scroll was chasing a target still moving under it — and the mark, which has
  // never been transitioned, snapped while the card glided. Geometry settles in
  // the frame the scroll starts now, so there is one animation and it lands where
  // it aimed.
  //
  // Asserted on computed style rather than on motion, because headless Chromium
  // does not animate `scrollIntoView` and so cannot see the jank this prevents.
  // Two filters matter: a zero duration is not an animation (`all` is the CSS
  // default and inert), and an out-of-flow element cannot reflow its siblings —
  // the rail's fill is absolutely positioned and animates its own height on
  // purpose.
  const GEOMETRY = /\b(width|height|padding|margin|font-size|inset|top|left|bottom|right|all)\b/
  for (const timelineLayout of ['side', 'top'] as const) {
    await seedStore(page, { timelineLayout })
    await page.goto('daily')
    await hideOverlays(page)
    await expect(page.locator('ol > li').first()).toBeVisible()

    const bad = await page.evaluate((pattern) => {
      const re = new RegExp(pattern)
      const out: { where: string; props: string; dur: string }[] = []
      for (const li of Array.from(document.querySelectorAll('ol > li'))) {
        for (const el of [li, ...Array.from(li.querySelectorAll('*'))]) {
          const cs = getComputedStyle(el as Element)
          // A transition with no duration is not an animation.
          if (cs.transitionDuration.split(',').every((d) => parseFloat(d) === 0)) continue
          // Contained — out of flow, or clipped inside a fixed-size box — so it
          // cannot move anything the scroll is aiming at. This is what exempts
          // the rail's own fill, which animates over 700ms on purpose: down the
          // column its track is absolutely positioned, and across the strip the
          // track is a fixed `w-6` with `overflow-hidden`, so in both layouts the
          // fill is clipped rather than pushing the row around.
          let n: HTMLElement | null = el as HTMLElement
          let contained = false
          while (n && n !== li) {
            const s = getComputedStyle(n)
            if (s.position === 'absolute' || s.position === 'fixed') {
              contained = true
              break
            }
            if (n !== el && s.overflow === 'hidden') {
              contained = true
              break
            }
            n = n.parentElement
          }
          if (contained) continue
          if (!re.test(cs.transitionProperty)) continue
          out.push({
            where: String((el as HTMLElement).className ?? '').slice(0, 50),
            props: cs.transitionProperty,
            dur: cs.transitionDuration,
          })
        }
      }
      return out
    }, GEOMETRY.source)

    expect(bad, `${timelineLayout}: ${JSON.stringify(bad)}`).toEqual([])
  }
})

/**
 * Every activity kind carries tips.
 *
 * The safe-sleep rules were the only guidance any moment card offered: the
 * other eight kinds ended at their logger, or at a one-line blurb. `momentTips`
 * is a `Record<DayActivity, …>` so a new kind cannot compile without one — but
 * the type only guarantees an *entry*, not that it reaches the screen, and the
 * whole tips block hung off `SleepWidget` before this. So the test drives one
 * moment per kind and reads the heading back.
 *
 * The headings are the Wiki's own, verbatim: the tips are that guidance
 * surfaced where it applies, and if this list ever has to be edited to match new
 * dashboard-only copy, the two have started to drift.
 */
const TIP_HEADINGS: Record<string, string> = {
  feed: 'Read the cues',
  meal: 'Solids, first birthday, and what to avoid',
  sleep: 'Safe sleep — every sleep, every time',
  wind: "The 5 S's — recreate the womb",
  tummy: 'Pro-Tips for Content Tummy Time',
  active: 'After six months: it becomes movement',
  play: 'Serve & Return',
  care: 'Bath safety — every single time',
}

test('every activity kind offers tips, not only sleep', async ({ page }) => {
  const kinds = Object.keys(TIP_HEADINGS)
  await seedStore(page, {
    customSchedules: [
      {
        id: 'tips',
        fromMonths: 0,
        slots: kinds.map((type, i) => ({
          // One slot per kind, an hour apart from 06:00 so they sort in this
          // order and each has a name no other row shares.
          time: `${String(6 + i).padStart(2, '0')}:00`,
          type,
          mins: 30,
          title: `Kind ${type}`,
          detail: '',
        })),
      },
    ],
  })
  await page.goto('daily')
  await hideOverlays(page)

  // The tips wear the moment's hue, like every other mark on the card — the
  // icon and the bullet dots both. They were `--primary`, which is the *palette*
  // (one of two colours for the whole app) on the one card whose every other
  // element tracks the *activity*, so the same two colours turned up under nine
  // different headings. Eight kinds must therefore give eight hues; if this ever
  // collapses to one or two, they have gone back to the accent.
  const hues: number[] = []
  for (const type of kinds) {
    await page.getByRole('button', { name: `Kind ${type}`, exact: false }).first().click()
    await expect(
      page.getByText(TIP_HEADINGS[type], { exact: false }).first(),
      `${type} has no tips`,
    ).toBeVisible()
    // On a phone the tips are folded under their heading; open them.
    const fold = page.locator('#moment-tips-toggle')
    if (await fold.count()) await fold.click()

    const paint = await page.evaluate((heading) => {
      // A `<p>` on a desktop, the fold's `<button>` on a phone.
      const head = [...document.querySelectorAll('p, button')].find((p) =>
        p.textContent?.includes(heading),
      )
      const icon = head?.querySelector('svg')
      const dot = head?.parentElement?.querySelector('li span[aria-hidden]')
      return {
        icon: icon ? getComputedStyle(icon).color : null,
        dot: dot ? getComputedStyle(dot).backgroundColor : null,
      }
    }, TIP_HEADINGS[type])

    const iconHue = hueOf(paint.icon ?? '')
    const dotHue = hueOf(paint.dot ?? '')
    expect(iconHue, `${type}: no icon hue (${paint.icon})`).not.toBeNull()
    expect(dotHue, `${type}: no dot hue (${paint.dot})`).not.toBeNull()
    // One hue per section: the shield/lamp and the dots are the same colour,
    // and `text-…-700 dark:…-400` vs `bg-…-500` are steps of one ramp, so they
    // differ in lightness and chroma but not in hue.
    expect(hueGap(iconHue!, dotHue!), `${type}: icon and dots disagree`).toBeLessThan(12)
    hues.push(dotHue!)
  }
  expect(new Set(hues.map((h) => Math.round(h))).size, JSON.stringify(hues)).toBe(kinds.length)
})

test('the moment card head stacks on a phone and sits inline on a desktop', async ({ page }) => {
  // The activity label and the time chip were a wrapping row. On a phone that
  // made the card's header a different height for every activity — "CARE"
  // leaves room for the chip beside it, "TUMMY & FLOOR TIME" does not — so
  // moving through the day nudged the title and everything under it by a line,
  // and the break landed wherever the label happened to end. Two rows for every
  // kind below `sm`; one row from `sm`, where the longest label still fits.
  await seedStore(page, {
    customSchedules: [
      {
        id: 'head',
        fromMonths: 0,
        slots: [{ time: '07:00', type: 'tummy', mins: 30, title: 'Kind tummy', detail: 'A moment' }],
      },
    ],
  })
  await page.goto('daily')
  await hideOverlays(page)

  // The two boxes, read off the row itself rather than by text, so the assertion
  // does not depend on which label or which of the three chip states is showing.
  const head = () =>
    page.evaluate(() => {
      const row = document.getElementById('moment-head')
      const [label, chip] = [...(row?.children ?? [])] as HTMLElement[]
      if (!label || !chip) return null
      const a = label.getBoundingClientRect()
      const b = chip.getBoundingClientRect()
      return { labelBottom: a.bottom, labelTop: a.top, chipTop: b.top, chipLeft: b.left, labelLeft: a.left }
    })

  // Polled, not read once: `setViewportSize` resolves before the page has
  // necessarily relaid out, and reading the rects on the next tick caught the
  // old width often enough under load to fail a correct build.
  const stacked = async () => {
    const h = await head()
    if (!h) return null
    // Stacked: the chip starts below the label, and both begin at the same edge.
    return h.chipTop >= h.labelBottom - 1 && Math.abs(h.chipLeft - h.labelLeft) < 2
  }
  const inline = async () => {
    const h = await head()
    if (!h) return null
    // Inline: they share a line, so the chip is to the right and vertically
    // overlapping — not below.
    return h.chipTop < h.labelBottom && h.chipLeft > h.labelLeft
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(stacked, { message: 'phone: label and chip not stacked' }).toBe(true)

  await page.setViewportSize({ width: 1024, height: 900 })
  await expect.poll(inline, { message: 'desktop: label and chip not inline' }).toBe(true)
})

test('the bottom tab bar is one row of equal tabs', async ({ page }) => {
  // It was `grid-cols-5` against six areas, so the sixth tab dropped onto a
  // second row the moment the sleep log added itself to `appAreas` — and the
  // sliding indicator, which measures itself in `100 / appAreas.length`, was
  // left pointing at a column the grid did not have. The count now comes from
  // the list, so the two cannot disagree again; this asserts the shape rather
  // than the number, which is what has to hold when a seventh area arrives.
  await seedStore(page, {})
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('sleep')

  const tabs = await page.evaluate(() => {
    const bar = document.querySelector('nav ul.grid')
    return [...(bar?.querySelectorAll('a') ?? [])].map((a) => {
      const r = a.getBoundingClientRect()
      return { top: Math.round(r.top), width: Math.round(r.width), label: a.textContent }
    })
  })

  expect(tabs.length).toBeGreaterThanOrEqual(5)
  expect(new Set(tabs.map((t) => t.top)).size, JSON.stringify(tabs)).toBe(1)
  // Equal targets: the widest and narrowest differ only by sub-pixel rounding.
  const widths = tabs.map((t) => t.width)
  expect(Math.max(...widths) - Math.min(...widths), JSON.stringify(widths)).toBeLessThanOrEqual(1)
  // The tap target stays above the 44px minimum even at six across.
  const height = await page.evaluate(
    () => Math.round(document.querySelector('nav ul.grid a')!.getBoundingClientRect().height),
  )
  expect(height).toBeGreaterThanOrEqual(44)
})

test('the hamburger closes when you pick a destination', async ({ page }) => {
  // `GlassNav` owns the dropdown's open state and closes it on the two things
  // it can see: an outside tap, and the `onNavigate` it hands to `renderLink`.
  // The destinations grid is passed as `mobileActions` — an opaque node, so
  // those rows get neither — and every one of them is inside the panel, so the
  // outside-tap guard never fires. Tapping "Sleep" navigated and left the menu
  // sitting open over the page it had just fetched.
  await seedStore(page, {})
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('')

  const burger = page.getByLabel('Open menu').locator('visible=true').first()
  await burger.click()

  const panel = page.getByRole('link', { name: 'Sleep Log', exact: false }).locator('visible=true')
  await expect(panel.first()).toBeVisible()
  await panel.first().click()

  await expect(page).toHaveURL(/\/sleep$/)
  // The panel is gone, not merely scrolled past: the destination rows go with it.
  await expect(page.getByRole('link', { name: 'Sleep Log', exact: false })).toHaveCount(0)
  await expect(page.getByLabel('Open menu').locator('visible=true').first()).toBeVisible()
})

test('Family keeps a home outside the bottom bar', async ({ page }) => {
  // It came off the bar because six tabs left each one ~65px on the narrowest
  // phone and the longest Greek label filled one edge to edge. Off the bar is
  // not off the app: `appAreas` still holds it whole, so the rail, the
  // hamburger and the header's title lookup all still know it.
  await seedStore(page, {})
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('')

  const tabLabels = await page.evaluate(() =>
    [...document.querySelectorAll('nav ul.grid a')].map((a) => a.textContent),
  )
  expect(tabLabels).not.toContain('Family')
  expect(tabLabels.length).toBe(5)

  await page.getByLabel('Open menu').locator('visible=true').first().click()
  await page.getByRole('link', { name: 'Family', exact: false }).locator('visible=true').first().click()
  await expect(page).toHaveURL(/\/family$/)
})

test('opening a picker does not move the row it sits in', async ({ page }) => {
  // base-ui renders its focus guards as `position: fixed` spans *beside* the
  // trigger, inside the field wrapper. Those wrappers were `space-y-1.5`, whose
  // Tailwind rule keys off `:last-child` — so the moment the guards appeared the
  // real control stopped being the last child, picked up a 6px margin, and the
  // field grew while everything after it slid down. `flex flex-col gap-1.5`
  // instead: gap is only drawn between *flex items*, and an out-of-flow span is
  // not one.
  await seedStore(page, {})
  await page.goto('sleep')
  await hideOverlays(page)
  // Settle first. On a busy machine the first measurement was taken while the
  // page above the field was still reflowing (28px, one line of text — most
  // likely the web font arriving), and the test then blamed the picker for a
  // move that had nothing to do with it.
  await page.evaluate(() => document.fonts.ready)

  // Layout-relative, never viewport-relative: opening a popover can scroll the
  // page on a phone, which moves every `getBoundingClientRect().y` on it and
  // says nothing about the bug.
  const box = () =>
    page.evaluate(() => {
      const field = document.getElementById('sleep-start')!
      const wrapper = field.closest('div') as HTMLElement
      const row = wrapper.parentElement as HTMLElement
      return { row: row.offsetHeight, wrapper: wrapper.offsetHeight, fieldTop: field.offsetTop }
    })

  let before = await box()
  await expect(async () => {
    await page.waitForTimeout(150)
    const again = await box()
    const settled = JSON.stringify(again) === JSON.stringify(before)
    before = again
    expect(settled).toBe(true)
  }).toPass()
  await page.locator('#sleep-start').click()
  await expect(page.locator('[data-slot="popover-content"]')).toBeVisible()
  expect(await box(), 'the field row changed size when the picker opened').toEqual(before)
})

test('a tool page wears its activity hue, and gives it back on the way out', async ({ page }) => {
  // `/feed` is the cyan a feed is on the Day timeline, `/sleep` the indigo,
  // `/tracker` the lime. The attribute sits on <html> so a portalled picker is
  // tinted too; every other page keeps the palette.
  //
  await seedStore(page, {})
  const primary = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())

  await page.goto('wiki')
  await hideOverlays(page)
  await expect(page.locator('html')).not.toHaveAttribute('data-tool', /.+/)
  const palette = await primary()

  const seen = new Set<string>([palette])
  for (const [route, tool] of [
    ['feed', 'feed'],
    ['sleep', 'sleep'],
    ['tracker', 'tummy'],
  ] as const) {
    await page.goto(route)
    await expect(page.locator('html')).toHaveAttribute('data-tool', tool)
    seen.add(await primary())
  }
  // Four different accents: the palette's, and one per tool.
  expect(seen.size).toBe(4)

  await page.goto('baby')
  await expect(page.locator('html')).not.toHaveAttribute('data-tool', /.+/)
  expect(await primary()).toBe(palette)
})

test('the Today page wears the hue of the moment it is showing', async ({ page }) => {
  // The moment card was already the activity's colour; the buttons inside it
  // and the rest of the page were the palette's. Now the page follows the
  // moment — and the next one, when the clock or a log moves the day on.
  await page.clock.install({ time: new Date(2026, 5, 10, 12, 35, 0) })
  await seedStore(page, {
    customSchedules: [
      {
        id: 'a',
        fromMonths: 0,
        slots: [
          { time: '07:00', type: 'sleep', mins: 300, title: 'Morning sleep', detail: '' },
          { time: '12:30', type: 'feed', mins: 30, title: 'Midday feed', detail: '' },
          { time: '13:00', type: 'care', mins: 20, title: 'Bath', detail: '' },
        ],
      },
    ],
  })
  await seedFeeds(page, [])
  await page.goto('')
  await hideOverlays(page)

  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-tool', 'feed')
  // Logging the feed finishes it; the bath is now, and the page says so.
  await page.getByRole('button', { name: 'Log feed' }).click()
  await page.getByRole('button', { name: 'Log without it' }).click()
  await expect(html).toHaveAttribute('data-tool', 'care')

  // And it is given back on the way out.
  await page.goto('wiki')
  await expect(html).not.toHaveAttribute('data-tool', /.+/)
})

test('the accent changes in one frame: no transition on a colour token', async ({ page }) => {
  // The five accent roles had a 700 ms transition on `:root`. They are
  // inherited, so every frame of it restyled the whole document and repainted
  // the blurred aurora: a page change lagged and flickered on a phone.
  await seedStore(page, {})
  await page.goto('wiki')
  await hideOverlays(page)
  const { from, to, running } = await page.evaluate(() => {
    const root = document.documentElement
    const read = () => getComputedStyle(root).getPropertyValue('--primary').trim()
    const from = read()
    root.setAttribute('data-tool', 'sleep')
    const running = root.getAnimations().filter((a) => a instanceof CSSTransition).length
    return { from, to: read(), running }
  })
  expect(running).toBe(0)
  expect(to).not.toBe(from)
})
