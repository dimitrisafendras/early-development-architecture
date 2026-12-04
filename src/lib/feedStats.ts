import { todayKey } from './schedule'
import type { FeedEntry } from './useFeedLog'

export type FeedRange = 'week' | 'month'

/** How many calendar days a range covers, today included. */
export const FEED_RANGE_DAYS: Record<FeedRange, number> = { week: 7, month: 30 }

export interface FeedDay {
  /** Local `YYYY-MM-DD`. */
  key: string
  ml: number
  count: number
}

export interface FeedAverages {
  /** One entry per calendar day of the range, oldest first, today last. */
  days: FeedDay[]
  /** Days the averages are taken over. 0 = nothing logged in the range. */
  basisDays: number
  /** True when today is the only day with a feed, so it is all there is to show. */
  todayOnly: boolean
  mlPerDay: number | null
  feedsPerDay: number | null
  /** Over feeds that carry an amount; a breastfeed is timed, not measured. */
  mlPerFeed: number | null
}

/**
 * Per-day totals for the last `range` days, and the averages over them.
 *
 * **An average is taken over the days that have a feed, and not over today.**
 * Dividing by the length of the range would tell a family that began logging on
 * Monday that their baby drinks a seventh of what it does; and today is not
 * over, so counting it pulls every figure down until the last feed of the
 * evening. Today is used only when it is the one day there is.
 */
export function feedAverages(feeds: FeedEntry[], range: FeedRange, now: Date = new Date()): FeedAverages {
  const days: FeedDay[] = []
  for (let i = FEED_RANGE_DAYS[range] - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    days.push({ key: todayKey(d), ml: 0, count: 0 })
  }
  const byKey = new Map(days.map((d) => [d.key, d]))
  const measured = new Map<string, number>()
  for (const f of feeds) {
    const key = todayKey(new Date(f.fed_at))
    const day = byKey.get(key)
    if (!day) continue
    day.count += 1
    if (f.amount_ml != null) {
      day.ml += f.amount_ml
      measured.set(key, (measured.get(key) ?? 0) + 1)
    }
  }

  const today = todayKey(now)
  const logged = days.filter((d) => d.count > 0)
  const finished = logged.filter((d) => d.key !== today)
  const basis = finished.length > 0 ? finished : logged
  if (basis.length === 0) {
    return { days, basisDays: 0, todayOnly: false, mlPerDay: null, feedsPerDay: null, mlPerFeed: null }
  }

  const ml = basis.reduce((s, d) => s + d.ml, 0)
  const count = basis.reduce((s, d) => s + d.count, 0)
  const measuredCount = basis.reduce((s, d) => s + (measured.get(d.key) ?? 0), 0)
  return {
    days,
    basisDays: basis.length,
    todayOnly: finished.length === 0,
    mlPerDay: ml / basis.length,
    feedsPerDay: count / basis.length,
    mlPerFeed: measuredCount > 0 ? ml / measuredCount : null,
  }
}
