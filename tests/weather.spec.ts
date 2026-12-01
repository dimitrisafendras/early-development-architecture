import { test, expect } from '@playwright/test'
import { openSettings, readStore, seedStore } from './helpers'

/**
 * The header weather reading and its settings switch.
 *
 * Open-Meteo is stubbed at the network layer. A test that hit the real service
 * would be a test of somebody else's uptime, and would report a different
 * temperature every run.
 */

const FAKE_WEATHER = {
  current: { temperature_2m: 21.4, weather_code: 0 },
}

// The geocoder's answer for the suite's time zone (`Europe/Athens`, set in
// playwright.config.ts). The first result is the trap: same name, wrong zone.
const FAKE_PLACES = {
  results: [
    { name: 'Athens', latitude: 33.96, longitude: -83.38, timezone: 'America/New_York' },
    { name: 'Athens', latitude: 37.98, longitude: 23.73, timezone: 'Europe/Athens' },
  ],
}

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 37.98, longitude: 23.73 })
  await page.route('**/api.open-meteo.com/**', (route) =>
    route.fulfill({ json: FAKE_WEATHER }),
  )
  await page.route('**/geocoding-api.open-meteo.com/**', (route) =>
    route.fulfill({ json: FAKE_PLACES }),
  )
})

test('shows the reading in the header once location is allowed', async ({ page }) => {
  await seedStore(page, { weatherOn: true, weatherDenied: false })
  await page.goto('tracker')

  const header = page.locator('header').first()
  await expect(header).toContainText('21°C')
  await expect(header).toContainText('Clear')
  // SI only — no Fahrenheit anywhere, ever.
  await expect(header).not.toContainText('°F')
})

test('the switch removes the reading and clears the stored coordinates', async ({ page }) => {
  await seedStore(page, { weatherOn: true })
  await page.goto('tracker')
  await expect(page.locator('header').first()).toContainText('21°C')

  await openSettings(page)
  // The Liquid Glass toggle group renders its options as radios, not buttons.
  await page.getByRole('radio', { name: 'Off', exact: true }).last().click()

  await expect(page.locator('header').first()).not.toContainText('°C')
  const store = await readStore(page)
  expect(store.weatherOn).toBe(false)
  expect(store.weatherCoords).toBeNull()
  // The rest of the band survives — only the reading goes.
  await expect(page.locator('header').first()).toContainText('Today')
})

test('switching back on restores the reading without a reload', async ({ page }) => {
  // This is the bug the whole feature exists for: a per-load ask guard meant the
  // toggle appeared to do nothing until the page was reloaded.
  await seedStore(page, { weatherOn: false })
  await page.goto('tracker')
  await expect(page.locator('header').first()).not.toContainText('°C')

  await openSettings(page)
  await page.getByRole('radio', { name: 'On', exact: true }).last().click()

  await expect(page.locator('header').first()).toContainText('21°C')
})

test('a browser refusal is explained, and switching on clears it', async ({ page }) => {
  await seedStore(page, { weatherOn: true, weatherDenied: true, weatherCoords: null })
  await page.goto('tracker')

  await openSettings(page)
  await expect(page.getByText(/blocked location/i)).toBeVisible()

  // The Liquid Glass toggle group renders its options as radios, not buttons.
  await page.getByRole('radio', { name: 'Off', exact: true }).last().click()
  await page.getByRole('radio', { name: 'On', exact: true }).last().click()

  const store = await readStore(page)
  expect(store.weatherDenied).toBe(false)
  expect(store.weatherOn).toBe(true)
})

test('a failing weather service leaves the rest of the header intact', async ({ page }) => {
  await page.route('**/api.open-meteo.com/**', (route) => route.abort())
  await seedStore(page, { weatherOn: true })
  await page.goto('tracker')

  const header = page.locator('header').first()
  await expect(header).toContainText('Today')
  await expect(header).not.toContainText('°C')
})

test('a refused location still gets a reading, for the city of the time zone', async ({
  page,
  context,
}) => {
  // The case that used to leave the header empty for good: the browser said no,
  // and the only way back was its site settings.
  await context.clearPermissions()
  await seedStore(page, { weatherOn: true, weatherDenied: true, weatherCoords: null })
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('api.open-meteo.com/v1/forecast')) asked.push(r.url())
  })
  await page.goto('tracker')

  const header = page.locator('header').first()
  await expect(header).toContainText('21°C')
  // Named, because it is an approximation — and the Athens in the right zone.
  await expect(header).toContainText('Athens')
  expect(asked.some((u) => u.includes('latitude=37.98'))).toBe(true)
  expect(asked.some((u) => u.includes('latitude=33.96'))).toBe(false)
})

test('a reading from the position of the device names no city', async ({ page }) => {
  await seedStore(page, { weatherOn: true, weatherDenied: false })
  await page.goto('tracker')

  const header = page.locator('header').first()
  await expect(header).toContainText('21°C')
  await expect(header).not.toContainText('Athens')
})

test('the clock is the largest reading in the band', async ({ page }) => {
  await seedStore(page, { weatherOn: false })
  await page.goto('tracker')

  const header = page.locator('header').first()
  const clock = header.locator('time')
  await expect(clock).toHaveText(/^\d{2}:\d{2}$/)
  const size = (l: typeof clock) => l.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(await size(clock)).toBeGreaterThan(await size(header.getByText('Today', { exact: true })) + 6)
})
