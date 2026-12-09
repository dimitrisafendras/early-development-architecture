import type { MomentKey, ScheduleSlot } from '../data'
import { clockAt, clockRank, minutesOfDay, sortByClock } from './schedule'

const DAY = 24 * 60
/** A sleep shorter than this is not a sleep anybody plans. */
const MIN_SLEEP_MIN = 10
/** A pause this short before the next moment is a seam, and is kept. */
const SEAM_MIN = 15
/** A gap this many times the usual one is the night, not a late feed. */
const NIGHT_FACTOR = 1.5

/** The interval a caregiver can ask for, in minutes. */
export const FEED_INTERVAL_MIN = 90
export const FEED_INTERVAL_MAX = 360

const isFeed = (slot: ScheduleSlot) => slot.type === 'feed'

interface Rhythm {
  /** The milk feeds in the order of the day-cycle. */
  feeds: ScheduleSlot[]
  /** The usual gap from the start of one feed to the start of the next. */
  interval: number
  /** The index in `feeds` of the feed the day is counted from. */
  anchor: number
  /** The length of the night with no feed in it, or 0 when feeds go round the clock. */
  night: number
}

/**
 * How the feeds of a day are spaced, or `null` when the day has no interval
 * to tune: fewer than two milk feeds, or a day with solid meals. From about
 * six months the feeds stand between meals and naps that have their own
 * clock, and "every 3 h" is not how that day is built — its times are changed
 * on `/schedule`.
 *
 * **The interval is the median gap**, not the mean: a day of six gaps of
 * 3 h 30 and one of 3 h is a 3 h 30 day, and a night of eleven hours does not
 * make a four-feed day a six-hour one.
 *
 * **The anchor is the feed that keeps its time** when the interval changes:
 *
 * - after the night, when the day has one (the longest gap, at least one and a
 *   half times the usual one): the morning feed stays, and so does the night;
 * - else the bedtime feed, when the day still has the app's own (`moment`
 *   `feedBedtime`): the built-in newborn day counts from its 19:00 feed, and
 *   the bath before it is the one fixed point of that day;
 * - else after the one gap that is not the usual one, when there is exactly
 *   one: that is where a day counted on an interval leaves its remainder, so
 *   the same feed stays the start however often the interval is tuned;
 * - else the first feed of the day.
 */
function rhythmOf(slots: ScheduleSlot[]): Rhythm | null {
  if (slots.some((slot) => slot.type === 'meal')) return null
  const feeds = sortByClock(slots.filter(isFeed))
  if (feeds.length < 2) return null
  const ranks = feeds.map((slot) => clockRank(slot.time))
  const gaps = ranks.map((rank, i) => (i + 1 < ranks.length ? ranks[i + 1] - rank : ranks[0] + DAY - rank))
  const interval = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)]
  if (interval <= 0) return null

  const longest = gaps.indexOf(Math.max(...gaps))
  if (gaps[longest] >= interval * NIGHT_FACTOR) {
    return {
      feeds,
      interval,
      anchor: (longest + 1) % feeds.length,
      night: gaps[longest],
    }
  }
  const bedtime = feeds.findIndex((slot) => slot.moment === 'feedBedtime')
  if (bedtime >= 0) return { feeds, interval, anchor: bedtime, night: 0 }
  const odd = gaps.flatMap((gap, i) => (gap === interval ? [] : [i]))
  return {
    feeds,
    interval,
    anchor: odd.length === 1 ? (odd[0] + 1) % feeds.length : 0,
    night: 0,
  }
}

/** The feed interval of a day in minutes, or `null` — see {@link rhythmOf}. */
export function feedIntervalOf(slots: ScheduleSlot[]): number | null {
  return rhythmOf(slots)?.interval ?? null
}

/**
 * What the live day holds the next feed to (`shiftScheduleToLog`), or `null`
 * for a day with no interval: there a logged feed is the end of a meal and
 * the nap after it has its own clock.
 *
 * On a day counted on one interval — every gap is the interval but one, the
 * night or the remainder — it is the interval: the next feed is never sooner
 * than that after the last one, so the short gap that such a day leaves
 * (17:30 to 19:00 at 2 h 30) is in the plan and not in the day as it runs. A
 * day with gaps of its own (a feed at 07:00, 12:30 and 16:00) has no such
 * number: 0, and each feed is one planned gap after the one before.
 */
export function feedFloorOf(slots: ScheduleSlot[]): number | null {
  const rhythm = rhythmOf(slots)
  if (!rhythm) return null
  const ranks = rhythm.feeds.map((slot) => clockRank(slot.time))
  const odd = ranks.filter((rank, i) => (i + 1 < ranks.length ? ranks[i + 1] : ranks[0] + DAY) - rank !== rhythm.interval)
  return odd.length <= 1 ? rhythm.interval : 0
}

/** The clock time of the feed that keeps its time when the interval changes. */
export function feedAnchorOf(slots: ScheduleSlot[]): string | null {
  const rhythm = rhythmOf(slots)
  return rhythm ? rhythm.feeds[rhythm.anchor].time : null
}

/**
 * The day with a milk feed every `interval` minutes.
 *
 * The anchor feed keeps its time and the others are counted from it. The
 * number of feeds is the one that fills the day best, so the last gap (the
 * one back to the anchor) takes what is left: at 2 h 30 round the clock that
 * is ten feeds and a last gap of 1 h 30; at 3 h 30, seven feeds and a last
 * gap of 3 h, which is the built-in newborn day. A day with a night keeps the
 * night as that last gap, and only the feeds of the day are counted.
 *
 * What the other moments do, by where they stood between two feeds:
 *
 * - **The last sleep before a feed is "sleep until the next feed"**: it
 *   starts at the same distance from the feed before it and ends where the
 *   next moment starts, so it is the part of the day that becomes longer or
 *   shorter. It keeps its planned length while there is room for it; with no
 *   room for ten minutes it is not planned.
 * - **A moment before that sleep rides after its feed** (the nappy change,
 *   the play and the tummy time that follow a feed), at the same distance and
 *   the same length: the time awake does not change.
 * - **A moment after that sleep rides before the next feed** (the bath and
 *   the wind-down before the bedtime feed), the same way.
 * - Between two feeds with no sleep, a moment rides with the feed it is
 *   nearer to.
 *
 * A new feed takes its words and its length from the old feed nearest to it
 * on the clock, so the 02:30 feed is still "Night feed", and a sleep is
 * planned after every feed. A moment that rides goes to one feed only: there
 * is one bath. A moment that rides has no room when its place is past the
 * next feed, or on top of a moment from an old feed nearer to the same new
 * one (with fewer feeds, two old feeds give their moments to one). It is left
 * out and returned in `dropped`, so the screen can say so before anything is
 * saved.
 *
 * Returns the same array when the day has no interval (`feedIntervalOf`).
 */
export function planFeedInterval(
  slots: ScheduleSlot[],
  interval: number,
): { slots: ScheduleSlot[]; dropped: ScheduleSlot[] } {
  const rhythm = rhythmOf(slots)
  if (!rhythm) return { slots, dropped: [] }
  const every = Math.min(FEED_INTERVAL_MAX, Math.max(FEED_INTERVAL_MIN, Math.round(interval)))

  // Everything is measured from the anchor feed, so nothing here wraps: a
  // phase is minutes after that feed, 0 to 24 h.
  const anchor = rhythm.feeds[rhythm.anchor]
  const origin = minutesOfDay(anchor.time)
  const originRank = clockRank(anchor.time)
  const timeAt = (phase: number) => clockAt(origin + phase)
  const apart = (a: number, b: number) => {
    const d = Math.abs(a - b) % DAY
    return Math.min(d, DAY - d)
  }
  const ring = sortByClock(slots)
    .map((slot, i) => ({
      slot,
      at: (clockRank(slot.time) - originRank + DAY) % DAY,
      i,
    }))
    // The anchor first among the moments that share its minute.
    .sort((a, b) => a.at - b.at || Number(b.slot === anchor) - Number(a.slot === anchor) || a.i - b.i)
  const oldFeeds = ring.filter((entry) => isFeed(entry.slot))

  let count = Math.max(2, rhythm.night ? Math.round((DAY - rhythm.night) / every) + 1 : Math.round(DAY / every))
  // The last feed is never nearer to the anchor than half an interval.
  while (count > 2 && (count - 1) * every > DAY - every / 2) count--
  const newFeeds = Array.from({ length: count }, (_, k) => k * every)
  const endOf = (k: number) => (k + 1 < count ? newFeeds[k + 1] : DAY)

  /** The index in `among` of the phase nearest to `phase`. On a tie, the one
   *  that comes before it: the 17:30 feed between the old 16:00 and 19:00
   *  feeds is the afternoon feed come late, not a second bedtime feed. */
  const nearest = (phase: number, among: number[]) => {
    const behind = (at: number) => (phase - at + DAY) % DAY <= DAY / 2
    let best = 0
    among.forEach((at, i) => {
      const d = apart(at, phase) - apart(among[best], phase)
      if (d < 0 || (d === 0 && behind(at) && !behind(among[best]))) best = i
    })
    return best
  }
  const oldPhases = oldFeeds.map((feed) => feed.at)
  /** The old feed a new feed takes its words, its length and its sleep from. */
  const sourceOf = newFeeds.map((at) => nearest(at, oldPhases))
  /** The new feed that the moments of an old feed ride with. */
  const heirOf = oldPhases.map((at) => nearest(at, newFeeds))

  /** The length of the gap that starts at new feed `k`. */
  const gapAfter = (k: number) => endOf(k) - newFeeds[k]

  // Sort the old moments into the three kinds. `owner` is the old feed a
  // riding moment goes with: the one before it, or the one after it.
  const riders: { slot: ScheduleSlot; at: number; owner: number }[] = []
  const elastic: {
    slot: ScheduleSlot
    cycle: number
    after: number
    seam: number
    beforeRider: boolean
  }[] = []
  const dropped: ScheduleSlot[] = []
  oldFeeds.forEach((feed, cycle) => {
    const end = cycle + 1 < oldFeeds.length ? oldFeeds[cycle + 1].at : DAY
    const length = end - feed.at
    const members = ring.filter((entry) => !isFeed(entry.slot) && entry.at >= feed.at && entry.at < end)
    const lastSleep = members.map((member) => member.slot.type).lastIndexOf('sleep')
    members.forEach((member, m) => {
      const after = member.at - feed.at
      if (m === lastSleep) {
        const nextStart = m + 1 < members.length ? members[m + 1].at - feed.at : length
        const seam = Math.max(0, nextStart - after - Math.max(0, member.slot.mins))
        elastic.push({
          slot: member.slot,
          cycle,
          after,
          seam,
          beforeRider: m + 1 < members.length,
        })
      } else if (lastSleep >= 0 ? m < lastSleep : after <= length - after) {
        // After its feed. Past the next feed there is no room for it.
        const heir = heirOf[cycle]
        if (after >= gapAfter(heir)) dropped.push(member.slot)
        else
          riders.push({
            slot: member.slot,
            at: newFeeds[heir] + after,
            owner: cycle,
          })
      } else {
        // Before the next feed, which for the last cycle is the anchor.
        const owner = (cycle + 1) % oldFeeds.length
        const heir = heirOf[owner]
        const before = length - after
        if (before > gapAfter((heir - 1 + count) % count)) dropped.push(member.slot)
        else
          riders.push({
            slot: member.slot,
            at: (newFeeds[heir] - before + DAY) % DAY,
            owner,
          })
      }
    })
  })

  // The nearest old feed places its moments first; a moment of a farther one
  // that would lie on top of them has no room.
  const claim = (owner: number) => apart(oldPhases[owner], newFeeds[heirOf[owner]])
  const owners = [...new Set(riders.map((rider) => rider.owner))].sort((a, b) => claim(a) - claim(b) || a - b)
  const riding: { slot: ScheduleSlot; at: number }[] = []
  for (const owner of owners) {
    const kept = riders.filter(
      (rider) =>
        rider.owner === owner &&
        !riding.some((other) => rider.at < other.at + other.slot.mins && other.at < rider.at + rider.slot.mins),
    )
    for (const rider of riders) if (rider.owner === owner && !kept.includes(rider)) dropped.push(rider.slot)
    riding.push(...kept)
  }

  const day: ScheduleSlot[] = newFeeds.map((at, k) => ({
    ...oldFeeds[sourceOf[k]].slot,
    time: timeAt(at),
  }))
  for (const moment of riding) day.push({ ...moment.slot, time: timeAt(moment.at) })

  // The sleeps last, fitted to what is now around them.
  newFeeds.forEach((at, k) => {
    for (const sleep of elastic) {
      if (sleep.cycle !== sourceOf[k]) continue
      let start = at + sleep.after
      // A moment that rides and now covers the start: the sleep follows it.
      for (const moment of riding) {
        if (moment.at <= start && start < moment.at + moment.slot.mins) start = moment.at + moment.slot.mins
      }
      // Room ends at the next moment that rides in this gap, or at the next feed.
      let room = endOf(k)
      for (const moment of riding) {
        if (moment.at > start && moment.at < room) room = moment.at
      }
      // Until the next moment, less the pause the day had there. A pause
      // that stood before a moment which is not in this gap (the bath is
      // before one feed only) is not kept before a feed. The planned length
      // is kept while it fits, and a short seam is kept with it.
      const seam = sleep.beforeRider && room === endOf(k) ? 0 : sleep.seam
      const planned = Math.min(start + sleep.slot.mins, room - Math.min(seam, SEAM_MIN))
      const end = Math.max(room - seam, planned)
      if (end - start >= MIN_SLEEP_MIN) day.push({ ...sleep.slot, time: timeAt(start), mins: end - start })
    }
  })

  return { slots: sortByClock(day), dropped }
}

const medianOf = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]
/** The least that is left of a sleep that gives time to another moment. */
const sleepFloor = (mins: number) => Math.max(MIN_SLEEP_MIN, Math.ceil(mins / 2))

/**
 * A sleep of the day: one that starts from 07:00 and before 19:00. The other
 * sleeps are the night, and no number here plans it. 07:00 and not the 06:00
 * of the day-cycle, because the sleep after a 05:30 feed is the end of the
 * night to the family that has it.
 */
export const isNap = (slot: ScheduleSlot) => {
  const at = clockRank(slot.time)
  return slot.type === 'sleep' && at >= 60 && at < 13 * 60
}

/** The moments between one milk feed and the next, in the order of the day-cycle. */
interface FeedCycle {
  feed: ScheduleSlot
  /** The other moments, with their distance from the start of the feed. */
  members: { slot: ScheduleSlot; after: number }[]
  /** Index in `members` of the nap (a sleep that starts 07:00 to 19:00) that runs to the next feed, or -1. */
  sleep: number
}

function feedCyclesOf(slots: ScheduleSlot[]): FeedCycle[] {
  const sorted = sortByClock(slots)
  const feeds = sorted.filter(isFeed)
  return feeds.map((feed, i) => {
    const start = clockRank(feed.time)
    const next = feeds[(i + 1) % feeds.length]
    const length = feeds.length > 1 ? (clockRank(next.time) - start + DAY) % DAY || DAY : DAY
    const members = sorted
      .filter((slot) => !isFeed(slot))
      .map((slot) => ({
        slot,
        after: (clockRank(slot.time) - start + DAY) % DAY,
      }))
      .filter((member) => member.after < length)
      .sort((a, b) => a.after - b.after)
    const last = members.map((member) => member.slot.type).lastIndexOf('sleep')
    return { feed, members, sleep: last >= 0 && isNap(members[last].slot) ? last : -1 }
  })
}

/** The awake time a caregiver can ask for, in minutes. */
export const AWAKE_TIME_MIN = 15
export const AWAKE_TIME_MAX = 240

/**
 * The awake time of a day: the usual time from the start of a milk feed to the
 * start of the nap that runs to the next feed, in minutes. The night is not
 * counted: a child is not kept awake after a feed at 02:00.
 *
 * Counted from the *start* of the feed, because that is the moment a caregiver
 * has a clock time for (the log stamps it) and the feed is part of the time
 * awake. `null` for a day with a `meal`, as `feedIntervalOf` is and for the
 * same reason, and for a day where no feed has a nap after it.
 */
export function awakeTimeOf(slots: ScheduleSlot[]): number | null {
  if (slots.some((slot) => slot.type === 'meal')) return null
  const starts = feedCyclesOf(slots).flatMap((cycle) => (cycle.sleep < 0 ? [] : [cycle.members[cycle.sleep].after]))
  return starts.length ? medianOf(starts) : null
}

/**
 * The day with each nap starting `awake` minutes after the start of its feed.
 *
 * Only the nap that runs to the next feed moves (the last sleep between two
 * feeds), and only its start: it keeps its end, so the feeds and all other
 * moments stay where they are. It does not start before the feed is over or
 * before a moment planned between the feed and the sleep is over, and a sleep
 * that would have less than ten minutes left is not changed.
 */
export function planAwakeTime(slots: ScheduleSlot[], awake: number): ScheduleSlot[] {
  const moved = new Map<ScheduleSlot, ScheduleSlot>()
  for (const cycle of feedCyclesOf(slots)) {
    if (cycle.sleep < 0) continue
    const sleep = cycle.members[cycle.sleep]
    const busy = Math.max(
      cycle.feed.mins,
      ...cycle.members.slice(0, cycle.sleep).map((member) => member.after + member.slot.mins),
    )
    const start = Math.max(Math.round(awake), busy)
    const end = sleep.after + sleep.slot.mins
    if (end - start < MIN_SLEEP_MIN || start === sleep.after) continue
    moved.set(sleep.slot, {
      ...sleep.slot,
      time: clockAt(minutesOfDay(cycle.feed.time) + start),
      mins: end - start,
    })
  }
  return moved.size ? sortByClock(slots.map((slot) => moved.get(slot) ?? slot)) : slots
}

/** A kind of session that the tracker times. */
export type SessionKind = 'tummy' | 'active'
export const SESSIONS_MAX = 8

/** The moment keys of the app's own sessions, so a new one has translated words. */
const SESSION_MOMENTS: Record<SessionKind, MomentKey[]> = {
  tummy: ['tummyFirst', 'tummySecond', 'tummyThird'],
  active: ['activeMorning', 'activeMidMorning', 'activeAfternoon'],
}

/** The sessions of a kind that a day plans: how many, and the usual length. */
export function sessionsOf(slots: ScheduleSlot[], kind: SessionKind): { count: number; mins: number | null } {
  const planned = slots.filter((slot) => slot.type === kind).map((slot) => slot.mins)
  return {
    count: planned.length,
    mins: planned.length ? medianOf(planned) : null,
  }
}

/**
 * The day with `count` sessions of `kind`.
 *
 * `mins` is the length of each session; `null` keeps the length each session
 * has. `fallback` is the length and the title of a session that is added.
 *
 * - **A session keeps its start.** When its length changes, the moments that
 *   follow it with no pause move with its end, as far as the next sleep, which
 *   starts later or earlier and keeps its end. A feed or a meal does not move:
 *   a session does not grow into one, and a shorter session leaves a pause.
 * - **Too many: the last of the day go**, and the day closes over each as it
 *   does over a session that became shorter.
 * - **Too few: a session is added at the end of the time awake**, before a
 *   nap (a sleep that starts 07:00 to 19:00), in clock order, and that nap
 *   starts later. The night gets none. A nap gets none when a session is
 *   already planned since the feed, meal or sleep before it.
 * - **A sleep gives half of its length at most**, and keeps ten minutes.
 *
 * So the day can have fewer or shorter sessions than were asked for. The
 * caller shows the day before it saves it.
 */
export function planSessions(
  slots: ScheduleSlot[],
  kind: SessionKind,
  count: number,
  mins: number | null,
  fallback: { mins: number; title: string },
): ScheduleSlot[] {
  const wanted = Math.min(SESSIONS_MAX, Math.max(0, Math.round(count)))
  let day = sortByClock(slots.map((slot) => ({ ...slot })))
  const endOf = (slot: ScheduleSlot) => clockRank(slot.time) + slot.mins
  const move = (slot: ScheduleSlot, by: number) => {
    slot.time = clockAt(minutesOfDay(slot.time) + by)
  }

  /** Give `session` the length `want`, as far as the day lets it. */
  const resize = (session: ScheduleSlot, want: number) => {
    const by = want - session.mins
    if (by === 0) return
    const chain: ScheduleSlot[] = []
    let end = endOf(session)
    let given = by > 0 ? 0 : by
    let closes = false
    for (const next of day.slice(day.indexOf(session) + 1)) {
      const pause = clockRank(next.time) - end
      if (pause > SEAM_MIN) {
        if (by > 0) given = Math.min(by, pause)
        break
      }
      if (next.type === 'sleep') {
        given = by > 0 ? Math.min(by, Math.max(0, next.mins - sleepFloor(next.mins))) : by
        move(next, given)
        next.mins -= given
        closes = true
        break
      }
      if (next.type === 'feed' || next.type === 'meal') {
        if (by > 0) given = Math.min(by, Math.max(0, pause))
        break
      }
      chain.push(next)
      end = endOf(next)
    }
    if (by > 0 || closes) chain.forEach((slot) => move(slot, given))
    session.mins += given
  }

  const sessions = day.filter((slot) => slot.type === kind)
  if (mins != null) {
    const length = Math.max(1, Math.round(mins))
    sessions.slice(0, wanted).forEach((session) => resize(session, length))
  }
  for (const session of sessions.slice(wanted)) {
    resize(session, 0)
    day = day.filter((slot) => slot !== session)
  }

  const length = Math.max(1, Math.round(mins ?? fallback.mins))
  const sleeps = day.filter(isNap)
  let missing = wanted - Math.min(wanted, sessions.length)
  for (const sleep of sleeps) {
    if (missing === 0) break
    if (sleep.mins - length < sleepFloor(sleep.mins)) continue
    // Back to the feed, meal or sleep before this sleep: one session a time awake.
    let has = false
    for (let i = day.indexOf(sleep) - 1; i >= 0; i--) {
      const type = day[i].type
      if (type === 'feed' || type === 'meal' || type === 'sleep') break
      if (type === kind) has = true
    }
    if (has) continue
    const used = new Set(day.map((slot) => slot.moment))
    const moment = SESSION_MOMENTS[kind].find((key) => !used.has(key))
    day.push({
      time: sleep.time,
      type: kind,
      mins: length,
      title: moment ? '' : fallback.title,
      detail: '',
      ...(moment ? { moment } : {}),
    })
    move(sleep, length)
    sleep.mins -= length
    day = sortByClock(day)
    missing--
  }
  return sortByClock(day)
}
