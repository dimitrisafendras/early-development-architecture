import { useEffect, useState } from 'react'
import { useAppStore } from '../store'

/**
 * Current conditions for the header readout.
 *
 * Source is **Open-Meteo**: free, CORS-enabled, and — the deciding property —
 * keyless. This app is a static SPA on GitHub Pages, so any API key would ship
 * in the bundle for anyone to read; a provider that needs one cannot be used
 * here honestly.
 *
 * The reading is for the device's own position when the browser gives one, and
 * for the time zone's city when it does not — see `fetchZoneSpot`.
 *
 * Everything degrades to `null`, which renders nothing. A missing weather
 * reading is not worth an error state in a page header: if the network is down
 * or the service is unreachable, the rest of the band carries on as if the
 * widget were never there.
 */

/** WMO weather interpretation codes, grouped into the conditions worth naming. */
export type Condition =
  | 'clear'
  | 'partly'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'showers'
  | 'snow'
  | 'thunder'

export interface Weather {
  /** Degrees Celsius, rounded. SI only — see the units rule in CLAUDE.md. */
  tempC: number
  condition: Condition
  /**
   * The city the reading is for — set only when it is the time zone's city
   * rather than the device's own position. An approximate reading has to say
   * what it approximates, or a parent two hundred kilometres from that city
   * reads somebody else's rain as their own.
   */
  place?: string
}

function toCondition(code: number): Condition {
  if (code === 0) return 'clear'
  if (code === 1 || code === 2) return 'partly'
  if (code === 3) return 'overcast'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 57) return 'drizzle'
  if (code >= 61 && code <= 67) return 'rain'
  if (code >= 71 && code <= 77) return 'snow'
  if (code >= 80 && code <= 82) return 'showers'
  if (code >= 85 && code <= 86) return 'snow'
  if (code >= 95) return 'thunder'
  return 'overcast'
}

const TTL_MS = 15 * 60 * 1000

/** Where a reading is for. `place` is set only for the time zone's city. */
interface Spot {
  lat: number
  lon: number
  place?: string
}

// Two decimal places is ~1km — precise enough for a temperature, and it means
// the app never sends a sharper fix than the reading actually needs.
const spotKey = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`

/**
 * Module-level cache, deliberately not per-component state.
 *
 * `HeaderStatus` is rendered by `PageFrame`, so it unmounts and remounts on
 * every route change. Without a cache out here, moving between pages would hit
 * the network each time — for a number that changes a few times an hour.
 *
 * Keyed, and so is `inFlight`: the time zone's city and the device's own
 * position can both be asked for in the same second (the fallback is already
 * loading when the browser answers the prompt), and a single shared promise
 * handed the second caller the first caller's city.
 */
const cache = new Map<string, { at: number; value: Weather }>()
const inFlight = new Map<string, Promise<Weather | null>>()

async function fetchWeather(lat: number, lon: number): Promise<Weather | null> {
  const key = spotKey(lat, lon)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  const pending = inFlight.get(key)
  if (pending) return pending

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}` +
    `&current=temperature_2m,weather_code`

  const request = (async () => {
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const json = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number }
      }
      const temp = json.current?.temperature_2m
      const code = json.current?.weather_code
      if (typeof temp !== 'number' || typeof code !== 'number') return null
      const value: Weather = { tempC: Math.round(temp), condition: toCondition(code) }
      cache.set(key, { at: Date.now(), value })
      return value
    } catch {
      return null
    } finally {
      inFlight.delete(key)
    }
  })()

  inFlight.set(key, request)
  return request
}

/**
 * The city a time zone is named after — `Europe/Athens` → `Athens`.
 *
 * `null` for the zones that name no city (`UTC`, `Etc/GMT+2`): there is nowhere
 * to look the weather up for, and a guess would be worse than no reading.
 */
function zoneCity(zone: string): string | null {
  if (!zone.includes('/') || zone.startsWith('Etc/')) return null
  return zone.slice(zone.lastIndexOf('/') + 1).replace(/_/g, ' ')
}

/** Resolved spots, so a remount paints the city's reading without a round trip. */
const zoneSpots = new Map<string, Spot>()
const zoneInFlight = new Map<string, Promise<Spot | null>>()

const zoneKey = (lang: string) => `${Intl.DateTimeFormat().resolvedOptions().timeZone}|${lang}`

/**
 * The time zone's city, as coordinates — the reading for a device that will not
 * give its position.
 *
 * **Why this exists.** Location is the one permission people refuse on reflex,
 * and a refusal used to mean no weather at all, with the only way back buried
 * in the browser's site settings. The device's time zone needs no permission
 * and already names a city; the weather there is the right answer for most
 * households and an honest approximation for the rest — which is why the
 * header prints the city's name beside it.
 *
 * Open-Meteo's geocoder, for the same reason as the forecast: keyless. A city
 * name is ambiguous (Athens, Georgia), so only a result *in the same time zone*
 * is accepted; no match is `null`, never the wrong continent.
 */
function fetchZoneSpot(lang: string): Promise<Spot | null> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const city = zone ? zoneCity(zone) : null
  if (!city) return Promise.resolve(null)

  const key = zoneKey(lang)
  const known = zoneSpots.get(key)
  if (known) return Promise.resolve(known)
  const pending = zoneInFlight.get(key)
  if (pending) return pending

  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}` +
    `&count=10&language=${lang}&format=json`

  const request = (async (): Promise<Spot | null> => {
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const json = (await res.json()) as {
        results?: { name?: string; latitude?: number; longitude?: number; timezone?: string }[]
      }
      const match = json.results?.find((r) => r.timezone === zone)
      if (!match || typeof match.latitude !== 'number' || typeof match.longitude !== 'number') {
        return null
      }
      const spot: Spot = { lat: match.latitude, lon: match.longitude, place: match.name ?? city }
      zoneSpots.set(key, spot)
      return spot
    } catch {
      // Not remembered: the next mount tries again.
      return null
    } finally {
      zoneInFlight.delete(key)
    }
  })()

  zoneInFlight.set(key, request)
  return request
}

/**
 * Guards the ask for the rest of this page load.
 *
 * `HeaderStatus` remounts on every route change, so without this the app would
 * call `getCurrentPosition` again on each navigation. It is deliberately *not*
 * persisted: a page load is the right granularity for retrying something that
 * may simply have timed out.
 */
let askedThisLoad = false

/**
 * Whether this browser can produce a position at all.
 *
 * False on an insecure origin — Chrome removes the API outright there, so the
 * app served over plain http from a LAN address reads the time zone's city and
 * nothing sharper.
 */
export function weatherSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator
}

/**
 * Clears the per-load ask guard.
 *
 * Settings calls this when weather is switched back on, so the browser is asked
 * on the tap rather than on the next page load — `askedThisLoad` would
 * otherwise swallow the request, and a toggle that appears to do nothing until
 * you reload is worse than no toggle at all.
 */
export function resetWeatherAsk(): void {
  askedThisLoad = false
}

/**
 * Coordinates, asked for at most once per page load and at most once ever after
 * a real refusal.
 *
 * The distinction between the two matters and is the bug this shape exists to
 * avoid. Only `PERMISSION_DENIED` is a decision by the user; `TIMEOUT` and
 * `POSITION_UNAVAILABLE` leave the browser permission at `prompt`, meaning they
 * never actually chose. Persisting those as "asked" locked people out of the
 * feature for good — the browser would still have been willing to ask.
 */
function useCoords(): { lat: number; lon: number } | null {
  const on = useAppStore((s) => s.weatherOn)
  const coords = useAppStore((s) => s.weatherCoords)
  const denied = useAppStore((s) => s.weatherDenied)
  const setCoords = useAppStore((s) => s.setWeatherCoords)
  const deny = useAppStore((s) => s.denyWeather)

  useEffect(() => {
    // `on` first: nothing should ask for a location for a reading the user has
    // switched off.
    if (!on || coords || denied || askedThisLoad) return
    if (!weatherSupported()) return
    askedThisLoad = true
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => {
        // A refusal is final and worth remembering. A timeout or an
        // unavailable fix is not — leave the persisted state alone so the next
        // page load can try again.
        if (err.code === err.PERMISSION_DENIED) deny()
      },
      { timeout: 10_000, maximumAge: 30 * 60 * 1000 },
    )
  }, [on, coords, denied, setCoords, deny])

  return coords
}

/**
 * The time zone's city, while the device's own position is unknown.
 *
 * Loaded as soon as weather is on with no coordinates — not only after a
 * refusal — so the header has a reading while the browser's prompt is still
 * waiting for an answer. Coordinates replace it the moment they arrive.
 */
function useZoneSpot(wanted: boolean): Spot | null {
  const locale = useAppStore((s) => s.locale)
  const key = zoneKey(locale)
  const [loaded, setLoaded] = useState<{ key: string; spot: Spot } | null>(null)

  useEffect(() => {
    if (!wanted) return
    let alive = true
    fetchZoneSpot(locale).then((spot) => {
      if (alive && spot) setLoaded({ key, spot })
    })
    return () => {
      alive = false
    }
  }, [wanted, locale, key])

  if (!wanted) return null
  // The module cache first, so a remount on a route change paints at once.
  return zoneSpots.get(key) ?? (loaded?.key === key ? loaded.spot : null)
}

/** Current conditions, or `null` while unknown, unavailable, or switched off. */
export function useWeather(): Weather | null {
  const on = useAppStore((s) => s.weatherOn)
  const coords = useCoords()
  const zoneSpot = useZoneSpot(on && !coords)
  const spot: Spot | null = coords ?? zoneSpot
  const key = spot ? spotKey(spot.lat, spot.lon) : null
  const lat = spot?.lat
  const lon = spot?.lon
  const [loaded, setLoaded] = useState<{ key: string; value: Weather } | null>(null)

  useEffect(() => {
    if (key == null || lat == null || lon == null) return
    let alive = true
    const load = () => {
      fetchWeather(lat, lon).then((value) => {
        if (alive && value) setLoaded({ key, value })
      })
    }
    load()
    // Refresh on the same cadence as the cache, so a tab left open overnight
    // isn't still showing yesterday evening's temperature.
    const id = window.setInterval(load, TTL_MS)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [key, lat, lon])

  // Gated here rather than by clearing state, so switching the reading off
  // empties the header immediately while the value already fetched survives in
  // the cache — switching back on is then instant instead of a second round
  // trip. Matched on `key`, so one spot's reading is never shown as another's.
  if (!on || !spot || key == null) return null
  const value = (loaded?.key === key ? loaded.value : null) ?? cache.get(key)?.value ?? null
  if (!value) return null
  return spot.place ? { ...value, place: spot.place } : value
}
