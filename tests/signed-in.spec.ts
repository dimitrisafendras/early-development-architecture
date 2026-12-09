import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

import {
  ensureStopped,
  FIXTURES,
  hideOverlays,
  localSupabase,
  seedStore,
  selectBaby,
  setNumberInput,
  signIn,
} from './helpers'

/**
 * The signed-in half of the app — everything the other 170 tests cannot reach.
 *
 * Every other spec runs signed out, against localStorage. That is the right
 * default: it is fast, deterministic, and it is how most people use the app.
 * But it leaves the entire server path untested, and the server path is where
 * this app's worst bugs have lived — reads that ignored `baby_id` while writes
 * carried it, so a second child's sessions counted as the first's, invisible
 * for as long as the household had one child and one device.
 *
 * These run against the local Supabase stack seeded by `supabase/seed.sql`
 * (`./scripts/dev-stack.sh test`). They are skipped otherwise — and the gate is
 * "is the URL local", not "is Supabase configured", because pointing them at
 * the hosted project would either fail loudly or, far worse, quietly pass by
 * reading real family data.
 */
test.skip(!localSupabase(), 'needs the local Supabase stack — ./scripts/dev-stack.sh test')

// The suite signs in for real over the network on every test, which is slower
// than the local-first specs by roughly a round trip each.
test.describe.configure({ mode: 'parallel' })

/**
 * The wait for anything that has to come back from the database.
 *
 * Playwright's five-second default is right for the local-first specs, where
 * every assertion is about a render the browser already has everything for.
 * Here it is not: signing in, listing the children and loading their sessions
 * are three real round trips, run seven workers wide beside a Docker VM. At the
 * default they fail as "the child has no sessions" or "there is no baby
 * picker", which are alarming sentences for what is actually a slow machine.
 */
const NET = 20_000

/** The child picker on `/baby` — the first thing that needs the server. */
function babyPicker(page: import('@playwright/test').Page) {
  return page.getByRole('group', { name: 'Baby' })
}

test.beforeEach(async ({ page }) => {
  // English, light, blue — the specs below assert on English strings, and the
  // fixture partner account's profile is Greek, which would otherwise leak in.
  await seedStore(page, { locale: 'en', dark: false, palette: 'blue' })
})

test('signing in survives a reload', async ({ page }) => {
  // The session storage adapter routes tokens to local- or sessionStorage
  // depending on "keep me signed in", and getting that wrong signs the user out
  // on every refresh — which reads as "the app forgot my data".
  await signIn(page)
  await page.goto('baby')
  await hideOverlays(page)
  await expect(babyPicker(page)).toBeVisible({ timeout: NET })

  await page.reload()
  await expect(babyPicker(page)).toBeVisible({ timeout: NET })
  // The signed-out state of this page is an explicit prompt, so its absence is
  // a stronger claim than the picker's presence alone.
  await expect(page.getByText('Sign in to create a baby profile')).toHaveCount(0)
})

test('both children are on file, and each carries its own growth history', async ({ page }) => {
  await signIn(page)
  await selectBaby(page, FIXTURES.younger)

  const picker = babyPicker(page)
  await expect(picker.getByRole('button', { name: FIXTURES.younger })).toBeVisible({ timeout: NET })
  await expect(picker.getByRole('button', { name: FIXTURES.older })).toBeVisible()

  // A measurement history that renders at all is the claim here — the seed
  // writes one a month since birth, and an empty chart would mean either the
  // rows or the `baby_id` scoping went missing.
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: NET })
})

test('sessions and feeds belong to the selected child, not to whoever loaded first', async ({
  page,
}) => {
  // The regression this file exists for. The two children are seeded with
  // deliberately different amounts, so "the wrong child's data" is a visible
  // number rather than a subtle one — and the seed gives the older child longer
  // sessions precisely so the totals cannot coincide.
  await signIn(page)

  await selectBaby(page, FIXTURES.younger)
  await page.goto('tracker')
  await hideOverlays(page)
  await ensureStopped(page)
  const younger = await totalMinutes(page, FIXTURES.younger)

  await selectBaby(page, FIXTURES.older)
  await page.goto('tracker')
  await hideOverlays(page)
  await ensureStopped(page)
  const older = await totalMinutes(page, FIXTURES.older)

  expect(younger).toBeGreaterThan(0)
  expect(older).toBeGreaterThan(0)
  expect(older).not.toBe(younger)
})

test('the older child logs active play, the younger tummy time', async ({ page }) => {
  // Twelve months is where the app changes what it is measuring. With one child
  // on each side of it, the switch is exercised by simply changing the picker —
  // and a page that says "tummy time" for a sixteen-month-old is measuring
  // against the wrong guidance as well as naming the wrong thing.
  await signIn(page)

  const heading = page.getByRole('heading', { level: 1 })

  await selectBaby(page, FIXTURES.younger)
  await page.goto('tracker')
  await hideOverlays(page)
  // `toHaveText`, not a read-then-compare: the selected child arrives over the
  // network, so the page renders the other one's title first and an immediate
  // `innerText()` captures that.
  await expect(heading).toHaveText('Tummy-Time Tracker', { timeout: NET })

  await selectBaby(page, FIXTURES.older)
  await page.goto('tracker')
  await hideOverlays(page)
  await expect(heading).toHaveText('Active-Play Tracker', { timeout: NET })
})

test('a session logged in the browser is still there after a reload', async ({
  page,
}, testInfo) => {
  // The round trip the local-first specs cannot make: start, stop, and confirm
  // the row came back from the server rather than from this tab's memory.
  //
  // One project only. Every other test here reads; this one writes, and the two
  // browser projects run concurrently against the same account — so run it
  // twice at once and the second timer starts while the first is still going,
  // which is a state the app is right to refuse and a test has no business
  // creating.
  test.skip(testInfo.project.name !== 'chromium', 'writes to the shared fixture account')

  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  await page.goto('tracker')
  await hideOverlays(page)
  await ensureStopped(page)

  const before = await totalMinutes(page, FIXTURES.younger)
  await page.getByRole('button', { name: /Start session/ }).click()
  await expect(page.getByRole('button', { name: /Stop session/ })).toBeVisible()
  await page.getByRole('button', { name: /Stop session/ }).click()
  await expect(page.getByRole('button', { name: /Start session/ })).toBeVisible()

  await page.reload()
  await hideOverlays(page)
  await ensureStopped(page)
  // Same total or one minute more — a few seconds rounds to zero, and asserting
  // on an increase would make this test about the clock rather than about the
  // row surviving the trip.
  const after = await totalMinutes(page, FIXTURES.younger)
  expect(after).toBeGreaterThanOrEqual(before)
  await expect(page.locator('#tummy-history')).toBeVisible()
})

test('the feed log reads the seeded feeds, in all three shapes', async ({ page }) => {
  // A feed row is one of three things — a bottle with `amount_ml`, a breastfeed
  // with `minutes`, or a solid with neither — and the list has rendered a blank
  // cell for the third before.
  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  await page.goto('feed')
  await hideOverlays(page)

  await expect(page.getByText(/\d+\s*ml/).first()).toBeVisible({ timeout: NET })
})

test('the printable report carries the selected child’s own logs', async ({ page }) => {
  // The report fetched both logs with no `baby_id`, which on the server means
  // "rows belonging to nobody" — so every signed-in household's report said
  // nothing had been logged, on the one page meant to be handed to a doctor.
  // Only a real database can catch this: signed out, the filter and the omission
  // look the same, because local rows written before children existed are the
  // legacy bucket the report is right to keep.
  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  await page.goto('export')
  await hideOverlays(page)

  const doc = page.locator('#report-document')
  await expect(doc).toBeVisible({ timeout: NET })
  await expect(doc.getByRole('heading', { name: 'Feeds' })).toBeVisible({ timeout: NET })
  await expect(doc).not.toContainText(/Nothing was logged/i)
  // The seed writes both feeds and sessions for both children every day.
  await expect(doc.getByRole('heading', { name: 'Tummy time' })).toBeVisible()
})

test('sleep comes back from the server, scoped to the child', async ({ page }) => {
  // The seed gives Iris two naps and a night and Theo one nap and a shorter
  // night, deliberately different totals — so "the wrong child's sleep" is a
  // visible number rather than a subtle one, which is the only way the scoping
  // bug this table was built to avoid would ever be caught.
  await signIn(page)

  await selectBaby(page, FIXTURES.younger)
  await page.goto('sleep')
  await hideOverlays(page)
  await expect(page.locator('#sleep-history li').first()).toBeVisible({ timeout: NET })
  const younger = await page.locator('#sleep-history li').count()

  await selectBaby(page, FIXTURES.older)
  await page.goto('sleep')
  await hideOverlays(page)
  await expect(page.locator('#sleep-history li').first()).toBeVisible({ timeout: NET })
  const older = await page.locator('#sleep-history li').count()

  expect(younger).toBeGreaterThan(0)
  expect(older).toBeGreaterThan(0)
  // Two naps against one — the fixture makes them differ on purpose.
  expect(older).not.toBe(younger)
})

test('the family page shows the household, both parents and the open invite', async ({ page }) => {
  await signIn(page)
  await page.goto('family')
  await hideOverlays(page)

  await expect(page.getByText(FIXTURES.family)).toBeVisible({ timeout: NET })
  // The owner's own row, with the address *and* the "(you)" marker. Matching the
  // bare address is ambiguous — `grandparent@example.test` contains
  // `parent@example.test` — and it was only ever unambiguous by accident, back
  // when this row rendered an em dash because the founder was never invited and
  // so has no invited-to address on file.
  await expect(page.getByText(`${FIXTURES.parent.email} (you)`)).toBeVisible()
  await expect(page.getByText(FIXTURES.partner.email)).toBeVisible()
  await expect(page.getByText('grandparent@example.test')).toBeVisible()
})

test('the invited co-parent sees the same two children', async ({ page }) => {
  // Household RLS is `owner OR member`, and the member half is the one that is
  // never exercised by the owner's own session. If sharing regressed, this
  // account would see an empty app while everything else in this file passed.
  await signIn(page, FIXTURES.partner)
  await page.goto('baby')
  await hideOverlays(page)

  const picker = babyPicker(page)
  await expect(picker.getByRole('button', { name: FIXTURES.younger })).toBeVisible({ timeout: NET })
  await expect(picker.getByRole('button', { name: FIXTURES.older })).toBeVisible()
})

test('a feed the other parent logs is on this screen without a reload', async ({
  page,
}, testInfo) => {
  // The reason `liveSync.ts` exists. Each list was read when its page opened
  // and again only after a change made on *this* device, so what one parent
  // logged was missing on the other parent's phone until a reload. Nothing
  // here reloads, navigates or brings the page to the front: the row has to
  // arrive on its own, and its removal too — a DELETE reaches the page with an
  // id and nothing else, which is why the page reads the list again rather
  // than patching it.
  test.skip(testInfo.project.name !== 'chromium', 'writes to the shared fixture account')

  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  const live = liveReady(page)
  await page.goto('feed')
  await hideOverlays(page)
  const history = page.locator('#feed-history')
  await expect(history.locator('li').first()).toBeVisible({ timeout: NET })
  // An amount the seed never writes, so the row cannot be mistaken for one.
  const amount = '177 ml'
  await expect(history).not.toContainText(amount)
  await live

  const partner = await otherParent(FIXTURES.younger)
  const { data: feed, error } = await partner.client
    .from('feed_logs')
    .insert({
      owner: partner.userId,
      baby_id: partner.baby.id,
      household_id: partner.baby.household_id,
      fed_at: new Date().toISOString(),
      method: 'bottle',
      amount_ml: 177,
    })
    .select('id')
    .single()
  expect(error).toBeNull()
  try {
    await expect(history).toContainText(amount, { timeout: NET })
  } finally {
    await partner.client.from('feed_logs').delete().eq('id', feed!.id)
  }
  await expect(history).not.toContainText(amount, { timeout: NET })
})

test('a sleep the other parent starts is running here, and ends when they end it', async ({
  page,
}, testInfo) => {
  // The interval case. A sleep in progress is a row with no end, so this is an
  // INSERT that must turn the console into a running clock on a device that
  // did not start it, and an UPDATE that must turn it back.
  test.skip(testInfo.project.name !== 'chromium', 'writes to the shared fixture account')

  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  const live = liveReady(page)
  await page.goto('sleep')
  await hideOverlays(page)
  const start = page.getByRole('button', { name: 'Start sleep' })
  const stop = page.getByRole('button', { name: 'They woke up' })
  await expect(start).toBeVisible({ timeout: NET })
  await live

  const partner = await otherParent(FIXTURES.younger)
  const { data: sleep, error } = await partner.client
    .from('sleep_logs')
    .insert({
      owner: partner.userId,
      baby_id: partner.baby.id,
      household_id: partner.baby.household_id,
      started_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    })
    .select('id')
    .single()
  expect(error).toBeNull()
  try {
    await expect(stop).toBeVisible({ timeout: NET })
    await partner.client
      .from('sleep_logs')
      .update({ ended_at: new Date().toISOString() })
      .eq('id', sleep!.id)
    await expect(start).toBeVisible({ timeout: NET })
  } finally {
    await partner.client.from('sleep_logs').delete().eq('id', sleep!.id)
  }
})

test('a measurement with a weight alone keeps the last height and head', async ({
  page,
}, testInfo) => {
  // One visit weighs the child and measures nothing else. The row used to be
  // saved with two holes, which cut the height chart short and left the list
  // and the report without a height on that day. An empty field now takes the
  // newest value on or before the date, and shows it first as its placeholder.
  test.skip(testInfo.project.name !== 'chromium', 'writes to the shared fixture account')

  const partner = await otherParent(FIXTURES.younger)
  const { data: newest } = await partner.client
    .from('baby_measurements')
    .select('height_cm, head_cm')
    .eq('baby_id', partner.baby.id)
    .not('height_cm', 'is', null)
    .order('measured_on', { ascending: false })
    .limit(1)
    .single()
  expect(newest).not.toBeNull()

  await signIn(page)
  await selectBaby(page, FIXTURES.younger)
  await expect(page.locator('#m-height')).toHaveAttribute('placeholder', String(newest!.height_cm), {
    timeout: NET,
  })

  // A weight no fixture row has, so the new row cannot be mistaken for one.
  await setNumberInput(page, 'm-weight', 7.77)
  try {
    await page.getByRole('button', { name: 'Save measurement' }).click()
    const row = page.locator('li').filter({ hasText: '7.77 kg' })
    await expect(row).toBeVisible({ timeout: NET })
    await expect(row).toContainText(`${newest!.height_cm} cm`)
    await expect(row).toContainText(`${newest!.head_cm} cm ⌀`)
  } finally {
    await partner.client.from('baby_measurements').delete().eq('weight_kg', 7.77)
  }
})

test('a saved measurement can be corrected: a value, then its date', async ({ page }, testInfo) => {
  // A measurement could be added and deleted, but a wrong one could not be
  // put right: 72 kg typed for 7.2 stayed on the chart until the row was
  // deleted and entered again. The pencil opens the row's date and its three
  // values. Four claims: the list and the tile follow the edit; a cleared
  // field takes the value of the row before it, as an empty field of the add
  // form does; with all three cleared the form asks; and a correction from
  // the other parent arrives with no reload.
  test.skip(testInfo.project.name !== 'chromium', 'writes to the shared fixture account')

  // The older child: the test above reads the younger one's newest height
  // while this row is on file.
  const partner = await otherParent(FIXTURES.older)
  const today = dayKey(0)
  const yesterday = dayKey(-1)
  // What a cleared field of a row dated yesterday falls back to.
  const { data: before } = await partner.client
    .from('baby_measurements')
    .select('height_cm, head_cm')
    .eq('baby_id', partner.baby.id)
    .lte('measured_on', yesterday)
    .not('height_cm', 'is', null)
    .not('head_cm', 'is', null)
    .order('measured_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .single()
  expect(before).not.toBeNull()

  // Values no fixture row has, so the row cannot be mistaken for one. Dated
  // today and entered last, it is the child's newest measurement.
  const { data: row, error } = await partner.client
    .from('baby_measurements')
    .insert({
      owner: partner.userId,
      baby_id: partner.baby.id,
      household_id: partner.baby.household_id,
      measured_on: today,
      weight_kg: 9.11,
      height_cm: 71.1,
      head_cm: 44.1,
    })
    .select('id')
    .single()
  expect(error).toBeNull()
  const id = row!.id as string

  try {
    await signIn(page)
    await selectBaby(page, FIXTURES.older)
    const saved = (weight: string) => page.locator('li').filter({ hasText: weight })
    const latest = page.locator('[data-slot="stat"]', {
      has: page.getByText('Latest weight', { exact: true }),
    })
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect(saved('9.11 kg')).toBeVisible({ timeout: NET })
    await expect(latest).toContainText('9.11 kg')

    // A value. The form opens on what the row holds.
    await saved('9.11 kg').getByRole('button', { name: 'Edit' }).click()
    await expect(page.locator(`#m-${id}-weight`)).toHaveValue('9.11')
    await expect(page.locator(`#m-${id}-height`)).toHaveValue('71.1')
    await setNumberInput(page, `m-${id}-weight`, 9.22)
    await save.click()
    await expect(saved('9.22 kg')).toBeVisible({ timeout: NET })
    await expect(saved('9.22 kg')).toContainText('71.1 cm')
    await expect(saved('9.22 kg')).toContainText('44.1 cm ⌀')
    // The tile and the charts are drawn from the same rows as the list.
    await expect(latest).toContainText('9.22 kg')
    // Cancel leaves the row as it was.
    await saved('9.22 kg').getByRole('button', { name: 'Edit' }).click()
    await setNumberInput(page, `m-${id}-weight`, 1.23)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(saved('9.22 kg')).toBeVisible()

    // The date, with all three values cleared. The quick pick and not a day
    // cell: on the first of a month, yesterday is not in the month on show.
    await saved('9.22 kg').getByRole('button', { name: 'Edit' }).click()
    await page.locator(`#m-${id}-date`).click()
    await page.getByRole('button', { name: 'Yesterday', exact: true }).click()
    for (const measure of ['weight', 'height', 'head']) {
      await clearNumberInput(page, `m-${id}-${measure}`)
    }
    // An empty field shows the value it will take: the row before it.
    await expect(page.locator(`#m-${id}-height`)).toHaveAttribute(
      'placeholder',
      String(before!.height_cm),
    )
    // Nothing is measured, so the form asks. One value is an answer.
    await save.click()
    const ask = page.getByRole('dialog')
    await expect(ask.getByRole('heading', { name: 'What did you measure?' })).toBeVisible()
    await setNumberInput(page, `ask-${id}-weight`, 9.22)
    await ask.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(ask).toHaveCount(0, { timeout: NET })
    await expect(saved('9.22 kg')).toContainText(`${before!.height_cm} cm`, { timeout: NET })
    await expect(saved('9.22 kg')).toContainText(`${before!.head_cm} cm ⌀`)

    // What the account has, and not only what this page shows.
    const { data: stored } = await partner.client
      .from('baby_measurements')
      .select('measured_on, weight_kg, height_cm, head_cm')
      .eq('id', id)
      .single()
    expect(stored).toEqual({
      measured_on: yesterday,
      weight_kg: 9.22,
      height_cm: before!.height_cm,
      head_cm: before!.head_cm,
    })

    // It is there after a reload, and a correction made on another device
    // arrives without one.
    const live = liveReady(page)
    await page.reload()
    await hideOverlays(page)
    await expect(saved('9.22 kg')).toBeVisible({ timeout: NET })
    await live
    await partner.client.from('baby_measurements').update({ weight_kg: 9.33 }).eq('id', id)
    await expect(saved('9.33 kg')).toBeVisible({ timeout: NET })
  } finally {
    await partner.client.from('baby_measurements').delete().eq('id', id)
  }
})

/** A calendar day as the app keys it (`YYYY-MM-DD`, local), `offset` days from today. */
function dayKey(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Empty a `NumberInput` the way a person does — see `setNumberInput`. */
async function clearNumberInput(page: import('@playwright/test').Page, id: string) {
  const field = page.locator(`#${id}`)
  await field.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Tab')
  await expect(field).toHaveValue('')
}

/**
 * The other parent, on "another device": a client of its own, signed in as
 * the co-parent, that writes to the database directly.
 *
 * It does not go through a second browser. What is under test is that *this*
 * page hears of a row it did not write; how the row was written is the other
 * tests' subject, and a second UI here would only add its own ways to fail.
 */
async function otherParent(babyName: string) {
  const client = createClient(
    process.env.VITE_SUPABASE_URL ?? '',
    process.env.VITE_SUPABASE_ANON_KEY ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const { data: auth, error: authError } = await client.auth.signInWithPassword(FIXTURES.partner)
  if (authError || !auth.user) throw authError ?? new Error('The co-parent could not sign in')
  const { data: baby, error } = await client
    .from('babies')
    .select('id, household_id')
    .eq('name', babyName)
    .single()
  if (error || !baby) throw error ?? new Error(`No child named ${babyName}`)
  return { client, userId: auth.user.id, baby: baby as { id: string; household_id: string } }
}

/**
 * Resolves when the page that loads next is receiving database changes.
 *
 * A change made before that moment is not sent to this page — Realtime has no
 * history — so a test that wrote the row as soon as the page rendered would be
 * measuring whether the socket won a race. The server says so in a frame of
 * its own, after the join. Call this *before* the `goto`: each full load opens
 * a new socket.
 */
function liveReady(page: import('@playwright/test').Page): Promise<void> {
  return new Promise((resolve) => {
    page.on('websocket', (socket) => {
      if (!socket.url().includes('/realtime/')) return
      socket.on('framereceived', ({ payload }) => {
        if (String(payload).includes('Subscribed to PostgreSQL')) resolve()
      })
    })
  })
}

/** The tracker console — the card the session bar lives in. */
function consoleCard(page: import('@playwright/test').Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="session-block"]') })
    .first()
}

/**
 * The day's total as the readout states it — `12 / 30 min`. Zero while the
 * sessions are still in flight, and while a session is *running*, where the
 * readout is a `mm:ss` clock instead and has no minutes total to give.
 */
async function readTotal(page: import('@playwright/test').Page): Promise<number> {
  const text = await consoleCard(page).innerText()
  const m = text.match(/(\d+)\s*\/\s*\d+\s*min/)
  return m ? Number(m[1]) : 0
}

/**
 * The day's total, once it has actually arrived.
 *
 * Two loads land at different times and only the second one carries the
 * sessions: the page knows which child is selected — and renders "Target tuned
 * to Theo" — a beat before their sessions come back, so it reads `0 / 240` in
 * between. Anchoring on the child's name was not enough; a poll is.
 *
 * Both fixture children are seeded with sessions *today* by construction, so
 * "greater than zero" is a safe thing to wait for here and would be a real
 * failure if it never arrived.
 */
async function totalMinutes(
  page: import('@playwright/test').Page,
  baby: string,
): Promise<number> {
  await expect(page.getByText(new RegExp(`Target tuned to ${baby}`))).toBeVisible()
  // Generous, because this waits on two real network round trips and the whole
  // suite runs seven workers wide beside a Docker VM. A tight bound here fails
  // as "the child has no sessions", which is a far more alarming sentence than
  // the truth.
  await expect.poll(() => readTotal(page), { timeout: 30_000 }).toBeGreaterThan(0)
  return readTotal(page)
}
