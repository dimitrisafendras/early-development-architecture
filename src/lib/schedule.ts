import { scheduleBlocks, type ScheduleSlot } from '../data'

const DAY = 24 * 60

/** Local day key YYYY-MM-DD (not UTC) — used for checklist + tummy grouping. */
export function todayKey(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Minutes since local midnight for the first "HH:MM" in a label — so it reads a
 *  bare time ("09:00") and the start of a range ("06:00 – 08:30") alike. */
export function minutesOfDay(time: string): number {
  const match = time.match(/(\d{1,2}):(\d{2})/)
  if (!match) return 0
  return Number(match[1]) * 60 + Number(match[2])
}

/** "HH:MM" for a minutes-since-midnight value, wrapping past midnight. */
export function clockAt(mins: number): string {
  const m = ((mins % DAY) + DAY) % DAY
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** The clock time a slot of `mins` starting at `time` finishes. */
export function slotEndTime(time: string, mins: number): string {
  return clockAt(minutesOfDay(time) + mins)
}

/** A duration as "25m" / "1h 30m", using the locale's hour/minute suffixes. */
export function formatDuration(mins: number, h: string, m: string): string {
  const hr = Math.floor(mins / 60)
  const mn = mins % 60
  if (hr === 0) return `${mn}${m}`
  return mn === 0 ? `${hr}${h}` : `${hr}${h} ${mn}${m}`
}

/**
 * Whether a moment is part of the day that started on `day`.
 *
 * Every moment is, except one marked every-other-day (`alternateFrom`): that
 * one happens on its date and on every second day either side of it. Counted
 * in calendar days, not milliseconds, so a daylight-saving night does not flip
 * the bath to the other day.
 */
export function occursOn(slot: { alternateFrom?: string }, day: Date): boolean {
  if (!slot.alternateFrom) return true
  const [y, m, d] = slot.alternateFrom.split('-').map(Number)
  if (!y || !m || !d) return true
  const from = Date.UTC(y, m - 1, d)
  const on = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())
  return Math.abs(Math.round((on - from) / 86_400_000)) % 2 === 0
}

/** Something the caregiver logged: a feed, a sleep or a tummy session. */
export interface LoggedMoment {
  kind: 'feed' | 'sleep' | 'tummy'
  /** When it started. A feed is stamped once, so this is that stamp. */
  at: Date
  /**
   * When it finished; absent while it is still running.
   *
   * A feed is finished the moment it is logged — you log it because you just
   * did it — so a feed passes its own stamp here.
   */
  end?: Date
  /** What to say about it on the timeline: the amount, or the length. */
  note?: string
}

/** How the live day differs from the program. */
export interface DayShift {
  /** Minutes the rest of the day moved: negative is earlier, positive later. */
  minutes: number
  kind: LoggedMoment['kind']
  /** The clock time of the log the day is following. */
  loggedAt: string
}

/** Under this the day is on plan; nobody feeds to the minute. */
const MIN_SHIFT_MIN = 5
/** A pause this short between two moments is slack, not a plan. */
const SLACK_MIN = 15

/** The most recent start of a day-cycle (see {@link DAY_ANCHOR_MIN}) at or before `now`. */
export function cycleStart(now: Date): Date {
  const start = new Date(now)
  start.setHours(0, DAY_ANCHOR_MIN, 0, 0)
  if (start.getTime() > now.getTime()) start.setDate(start.getDate() - 1)
  return start
}

/**
 * The program, moved to agree with the last thing that was logged.
 *
 * The newest log in the current day-cycle is matched to the planned moment of
 * its kind nearest in time — a feed at 11:00 is the 12:30 feed come early, not
 * the 09:00 one come late — and the day is rebuilt around it. Durations of the
 * moments still to come do not change; the day slides.
 *
 * Decisions worth knowing:
 *
 * - **A finished log finishes its moment.** A feed just logged is a feed that
 *   is over, so the moment *after* it starts at the log and is "now" at once.
 *   Starting the feed's own half hour at the log instead left the dashboard
 *   announcing "Afternoon feed, 30 min left" to someone who had just fed. A
 *   moment still running (a sleep or tummy session with no end) starts at the
 *   log and stays "now".
 * - **The matched moment shows what happened.** A finished sleep or session
 *   takes its real start and length; a feed, which has no length of its own,
 *   keeps the planned one and ends at the log.
 * - **Only the newest log counts, and it is measured against the plan, not
 *   against the previous shift.** Each log re-anchors the day from scratch, so
 *   two logs can never compound into an offset nobody entered.
 * - **The newest log is the single source of truth, however far it sits from
 *   the plan.** There is no upper limit on the shift.
 * - **What the log overtook is gone, and what it interrupted is cut.** A moment
 *   planned to start between the matched moment's new start and its old one is
 *   dropped; one still running when the logged moment began ends there.
 * - **The past is what was logged.** Earlier logs of the cycle become moments
 *   of their own (`logged`), and replace the planned moments of their kind
 *   before the newest log. A kind nobody logged keeps its plan, cut where a
 *   logged moment starts inside it.
 * - **On plan is still logged.** A log within five minutes of its planned
 *   moment moves nothing, but the moment is marked `logged` and carries the
 *   log's note — `nextFeedOf` counts from it.
 * - **The shift ends with the cycle.** A log from before the 06:00 cut does not
 *   move today.
 * - **On a day with a feed interval, the next feed is counted from the stamp
 *   of the last one** (`feedFloor` is not `null`; see `feedFloorOf`). It is
 *   one planned gap after that stamp — the gap from the feed the log was
 *   matched to, to the feed after it — and on a day counted on one interval
 *   never less than the interval. "A feed every 2 h 30" and a feed logged at
 *   16:24 is a next feed at 18:54: the slide alone put it at the stamp plus
 *   the gap *less the feed's own half hour*, and after the one short gap such
 *   a day has (17:30 to 19:00), one hour after the feed. The sleep that runs
 *   to that feed becomes longer by the difference, a moment after that sleep
 *   rides with the feed, and everything from the feed on moves with it. A
 *   sleep that was logged and is over keeps its real length; the time is then
 *   a pause. Only ever later: a sleep log that puts the feed after that time
 *   is the truth about the day.
 *
 * The array keeps the order it came in: nothing downstream re-sorts it.
 */
export function shiftScheduleToLog(
  schedule: ScheduleSlot[],
  logs: LoggedMoment[],
  now: Date = new Date(),
  feedFloor: number | null = null,
): { schedule: ScheduleSlot[]; shift: DayShift | null } {
  const unchanged = { schedule, shift: null }
  const from = cycleStart(now).getTime()
  const when = (l: LoggedMoment) => (l.end ?? l.at).getTime()
  const inCycle = logs
    .filter((l) => l.at.getTime() >= from && when(l) <= now.getTime())
    .sort((a, b) => when(b) - when(a))
  const latest = inCycle[0]
  if (!latest) return unchanged

  // Minutes into this cycle, so nothing here wraps: the 02:00 feed is late
  // tonight, not twenty hours "before" this morning's.
  const rankOf = (d: Date) => Math.floor((d.getTime() - from) / 60_000)
  const startRank = rankOf(latest.at)
  const kinds: Record<LoggedMoment['kind'], string[]> = {
    feed: ['feed', 'meal'],
    sleep: ['sleep'],
    tummy: ['tummy', 'active'],
  }

  /** The planned moment of a log's kind nearest to `rank`. */
  const nearest = (kind: LoggedMoment['kind'], rank: number) => {
    let best: ScheduleSlot | null = null
    for (const slot of schedule) {
      if (!kinds[kind].includes(slot.type)) continue
      const distance = Math.abs(rank - clockRank(slot.time))
      if (!best || distance < Math.abs(rank - clockRank(best.time))) best = slot
    }
    return best
  }
  const anchor = nearest(latest.kind, startRank)
  if (!anchor) return unchanged
  const anchorRank = clockRank(anchor.time)

  // Where the matched moment now sits, and how far everything after it moves.
  let newStart = startRank
  let newMins = anchor.mins
  let delta = startRank - anchorRank
  if (latest.end) {
    const endRank = rankOf(latest.end)
    if (endRank > startRank) newMins = endRank - startRank
    else newStart = endRank - anchor.mins
    const plannedEnd = anchorRank + anchor.mins
    const laterRanks = schedule.map((s) => clockRank(s.time)).filter((r) => r > anchorRank)
    const gap = laterRanks.length ? Math.min(...laterRanks) - plannedEnd : 0
    delta = endRank - plannedEnd - (gap <= SLACK_MIN ? gap : 0)
  }
  // On plan: the day does not move, but what was logged before is still shown.
  const onPlan = Math.abs(delta) < MIN_SHIFT_MIN && Math.abs(newStart - anchorRank) < MIN_SHIFT_MIN
  if (onPlan) {
    delta = 0
    newStart = anchorRank
    newMins = anchor.mins
  }

  // The earlier logs of the cycle, as moments. Each borrows the words of the
  // planned moment nearest to it; a feed has no length of its own, so it takes
  // that moment's and ends at its stamp, like the newest one does.
  const history: ScheduleSlot[] = []
  const loggedKinds = new Set<LoggedMoment['kind']>()
  for (const log of inCycle.slice(1)) {
    if (!log.end) continue
    const like = nearest(log.kind, rankOf(log.at))
    if (!like) continue
    const end = rankOf(log.end)
    const start = end > rankOf(log.at) ? rankOf(log.at) : end - like.mins
    if (start >= newStart) continue
    loggedKinds.add(log.kind)
    history.push({
      ...like,
      time: clockAt(DAY_ANCHOR_MIN + start),
      mins: Math.max(1, Math.min(end, newStart) - start),
      planned: like.time,
      logged: true,
      loggedNote: log.note,
    })
  }
  // Where each of those starts, so a planned moment of another kind can end
  // there: a nap nobody logged, planned 09:30 to 12:30, did not run through
  // the feed that was logged at 10:30.
  const historyStarts = history.map((h) => clockRank(h.time))
  const replaced = (type: string) =>
    [...loggedKinds].some((kind) => kinds[kind].includes(type))

  const past: ScheduleSlot[] = [...history]
  const moved: ScheduleSlot[] = []
  /** Where each moment of `moved` starts, in minutes into the cycle. */
  const starts: number[] = []
  for (const slot of schedule) {
    const rank = clockRank(slot.time)
    if (slot === anchor || rank >= anchorRank) starts.push(slot === anchor ? newStart : rank + delta)
    if (slot === anchor) {
      moved.push({
        ...slot,
        time: clockAt(DAY_ANCHOR_MIN + newStart),
        mins: newMins,
        planned: slot.time,
        logged: true,
        loggedNote: latest.note,
      })
    } else if (rank >= anchorRank) {
      moved.push({ ...slot, time: clockAt(minutesOfDay(slot.time) + delta), planned: slot.time })
    } else if (rank < newStart) {
      // Before the log: history. A kind that was logged is told by its logs —
      // the 12:30 feed that happened at 11:00 is the 11:00 entry, not a
      // second feed at 12:30. A kind nobody logged keeps its planned moments,
      // cut where the logged one began so the two do not overlap.
      if (replaced(slot.type)) continue
      const until = Math.min(newStart, ...historyStarts.filter((start) => start > rank))
      past.push(rank + slot.mins > until ? { ...slot, mins: until - rank } : slot)
    }
    // else: planned to start after the matched moment's new start but before
    // its old one — overtaken, so it is not part of today any more.
  }

  // The next feed, counted from the stamp of the last one — see the doc above.
  let push = 0
  const fed = feedFloor == null ? undefined : inCycle.find((log) => log.kind === 'feed')
  const fedLike = fed === latest ? anchor : fed && nearest('feed', rankOf(fed.at))
  if (fed && fedLike?.type === 'feed') {
    const likeRank = clockRank(fedLike.time)
    const laterFeeds = schedule.flatMap((s) => (s.type === 'feed' && clockRank(s.time) > likeRank ? [clockRank(s.time)] : []))
    // The same feed `nextFeedOf` names: the first one after the last logged.
    const from = fed === latest ? moved.findIndex((s) => s.logged) + 1 : 0
    const next = moved.findIndex((s, i) => i >= from && s.type === 'feed')
    if (laterFeeds.length && next >= 0) {
      const gap = Math.max(Math.min(...laterFeeds) - likeRank, feedFloor ?? 0)
      const short = rankOf(fed.end ?? fed.at) + gap - starts[next]
      if (short > 0) {
        const feedAt = starts[next]
        let pivot = -1
        moved.forEach((s, i) => {
          if (s.type !== 'sleep' || starts[i] >= feedAt || (s.logged && latest.end)) return
          if (pivot < 0 || starts[i] > starts[pivot]) pivot = i
        })
        const edge = pivot >= 0 ? starts[pivot] : feedAt - 1
        moved.forEach((s, i) => {
          if (i === pivot) moved[i] = { ...s, mins: s.mins + short }
          else if (starts[i] > edge) {
            starts[i] += short
            moved[i] = { ...s, time: clockAt(DAY_ANCHOR_MIN + starts[i]) }
          }
        })
        push = short
      }
    }
  }

  // History in the order it happened; the rest in the order it came in.
  past.sort((a, b) => clockRank(a.time) - clockRank(b.time))

  return {
    schedule: [...past, ...moved],
    shift:
      onPlan && push < MIN_SHIFT_MIN
        ? null
        : {
            minutes: delta + push,
            kind: latest.kind,
            loggedAt: clockAt(DAY_ANCHOR_MIN + rankOf(latest.end ?? latest.at)),
          },
  }
}

/**
 * The next feed of the live day — the one time both `/feed` and the Day
 * timeline name.
 *
 * `live` is what `useLiveSchedule` returns; `plan` is the program, read only
 * for tomorrow's first feed once today has none left.
 *
 * The rule, in the timeline's own terms: the first feed or meal on it that
 * nobody has logged, after the last one somebody has.
 *
 * - **Fed today:** the feed after the last logged one is next, and stays next
 *   until it is logged. A feed that is overdue is "now", not skipped — skipping
 *   it would point the tile at a feed three hours further on.
 * - **Nothing logged today:** there is no log to count from, so a planned feed
 *   is over when its time is, and the next one still to end is next.
 *
 * The `/feed` tile used to work its own time out — last feed plus the median
 * gap between planned feeds — which agreed with the timeline only while a feed
 * was the newest log. Log a sleep after it and the two screens were twenty
 * minutes apart, each of them sure.
 */
export function nextFeedOf(
  live: ScheduleSlot[],
  plan: ScheduleSlot[],
  now: Date = new Date(),
): { time: string; at: Date } | null {
  const isFeed = (s: ScheduleSlot) => s.type === 'feed' || s.type === 'meal'
  const start = cycleStart(now).getTime()
  const atOf = (s: ScheduleSlot) => start + clockRank(s.time) * 60_000

  let lastLogged = -1
  live.forEach((s, i) => {
    if (isFeed(s) && s.logged) lastLogged = i
  })
  for (let i = lastLogged + 1; i < live.length; i++) {
    const slot = live[i]
    if (!isFeed(slot)) continue
    let at = atOf(slot)
    if (lastLogged < 0) {
      if (at + slot.mins * 60_000 <= now.getTime()) continue
    } else if (at < atOf(live[lastLogged])) {
      // Shifted past the 06:00 cut: it is tomorrow morning, not this one.
      at += DAY * 60_000
    }
    return { time: slot.time, at: new Date(at) }
  }

  // Today's feeds are all behind us: tomorrow's first, as the program has it.
  let first: ScheduleSlot | null = null
  for (const slot of plan) {
    if (isFeed(slot) && (!first || clockRank(slot.time) < clockRank(first.time))) first = slot
  }
  return first ? { time: first.time, at: new Date(start + (clockRank(first.time) + DAY) * 60_000) } : null
}

/**
 * Where the day is cut, in minutes since midnight.
 *
 * A day schedule is a 24-hour cycle that starts at the morning wake, not at
 * midnight — so sorting the moments by raw clock time would file the 02:00 night
 * feed at the *top* of the list, above the 07:00 wake, when it plainly belongs at
 * the bottom of the night that began the evening before.
 *
 * 06:00 is the cut because every sample day in the app wakes at 07:00 and the
 * latest night moment is a 05:30 return to sleep. A family whose child genuinely
 * wakes before 06:00 will see that moment file to the end of the list; the
 * alternative — deriving the cut from the largest gap between moments — picks
 * the evening for a newborn day whose longest gap is the first stretch of night.
 */
const DAY_ANCHOR_MIN = 6 * 60

/** A time's position within the day-cycle that starts at {@link DAY_ANCHOR_MIN}. */
export function clockRank(time: string): number {
  return (minutesOfDay(time) - DAY_ANCHOR_MIN + DAY) % DAY
}

/**
 * The moments in the order they happen, starting from the morning.
 *
 * Clock time is the single source of order on /schedule. The editor used to keep
 * a hand-maintained list position *as well as* a time, which is why it needed
 * drag handles and up/down buttons, why a preset always landed at the bottom
 * whatever time it carried, and why the two could disagree. Sorting here makes
 * "move this moment" the same action as "change its time".
 *
 * Stable: two moments at the same minute keep the order they were given in.
 *
 * Returns the **same array** when it is already in order. The caller re-sorts on
 * a timer after every time edit, and a fresh array each time would look like a
 * change to everything downstream — re-running the autosave and re-rendering the
 * whole list for a sort that moved nothing.
 */
export function sortByClock<T extends { time: string }>(slots: T[]): T[] {
  const sorted = slots
    .map((slot, i) => ({ slot, i }))
    .sort((a, b) => clockRank(a.slot.time) - clockRank(b.slot.time) || a.i - b.i)
  return sorted.every((entry, i) => entry.i === i) ? slots : sorted.map((entry) => entry.slot)
}

/**
 * How far a moment runs past the start of the one after it, in whole minutes.
 *
 * Measured along the day cycle rather than the raw clock, so a night sleep that
 * crosses midnight is compared against the small-hours feed that follows it and
 * not against the next morning. Zero when they do not overlap.
 */
export function overlapMinutes(
  slot: { time: string; mins: number },
  next: { time: string },
): number {
  const start = clockRank(slot.time)
  const nextStart = clockRank(next.time)
  // The next moment is later in the cycle by construction (the list is sorted);
  // if it reads as earlier, it has wrapped past the anchor, so push it a day on.
  const end = start + Math.max(0, slot.mins)
  const boundary = nextStart >= start ? nextStart : nextStart + DAY
  return Math.max(0, end - boundary)
}

/**
 * The first minute of the day that no moment already claims.
 *
 * This is what the add-a-moment form opens on. The old default was the end of
 * the *last row in the array*, which sounds like "the end of the day" and is
 * not: the list is sorted along the day cycle, so its last entry is the 02:00
 * night feed — pressing Add on an ordinary day proposed half past two in the
 * morning. And a preset carried the built-in day's own time, so tapping "Feed"
 * landed it at 07:00 whether or not 07:00 was already a feed, which is how a
 * one-tap add produced an overlap warning.
 *
 * Walking the cycle from the morning anchor and stopping at the first real gap
 * gives a time that is both plausible and free, so the common case is now: open,
 * tap the kind, done. `minGap` is what counts as a gap worth offering — a
 * two-minute seam between a feed and a nap is not somewhere to put anything.
 *
 * Falls out at the end of the last moment when the day has no gap at all, which
 * is the only remaining answer and still a better one than the middle of a nap.
 */
export function firstFreeTime(slots: { time: string; mins: number }[], minGap = 15): string {
  // An empty day starts at the wake the sample days all use, not at the anchor:
  // 06:00 is where the *cycle* is cut, not where anyone gets up.
  if (!slots.length) return clockAt(DAY_ANCHOR_MIN + 60)
  const spans = slots
    .map((slot) => ({ start: clockRank(slot.time), mins: Math.max(0, slot.mins) }))
    .sort((a, b) => a.start - b.start)
  // Start at the first moment, not at the anchor: the stretch before the day
  // begins is free by definition, and offering 06:00 on a day that wakes at
  // 07:00 answers "where is there room" with "before you get up".
  let cursor = spans[0].start
  let best = { start: cursor, gap: -1 }
  for (const span of spans) {
    const gap = span.start - cursor
    if (gap >= minGap) return clockAt(cursor + DAY_ANCHOR_MIN)
    if (gap > best.gap) best = { start: cursor, gap }
    cursor = Math.max(cursor, span.start + span.mins)
  }
  // No gap worth the name. A newborn day tiles all 24 hours, so this is a real
  // case, not a degenerate one — and the end of the last moment is the wrong
  // answer for it, because the cycle wraps and that is the morning wake. The
  // widest seam there is beats landing exactly on top of an existing moment.
  return clockAt((best.gap > 0 ? best.start : cursor) + DAY_ANCHOR_MIN)
}

export interface BlockWindow {
  index: number
  startMin: number
  /** Exclusive end; the last block wraps past midnight to the first block's start. */
  endMin: number
}

/**
 * The schedule blocks as contiguous windows over a 24h clock. Each block runs
 * until the next one starts; the final ("21:00 Onward") block wraps around to
 * the first block's start the next morning.
 */
export function blockWindows(): BlockWindow[] {
  const starts = scheduleBlocks.map((b) => minutesOfDay(b.time))
  return starts.map((startMin, index) => {
    const next = starts[(index + 1) % starts.length]
    const endMin = index === starts.length - 1 ? next + 24 * 60 : next
    return { index, startMin, endMin }
  })
}

/** Index of the block active at `now`, honoring the past-midnight wrap. */
export function activeBlockIndex(now: Date = new Date()): number {
  const mins = now.getHours() * 60 + now.getMinutes()
  const windows = blockWindows()
  for (const w of windows) {
    if (mins >= w.startMin && mins < w.endMin) return w.index
    // Wrap window (e.g. 21:00 → 06:00): also match the small hours.
    if (w.endMin > 24 * 60 && mins < w.endMin - 24 * 60) return w.index
  }
  return 0
}

/** Whole minutes from `now` until the given block next starts. */
export function minutesUntilBlockStart(index: number, now: Date = new Date()): number {
  const mins = now.getHours() * 60 + now.getMinutes()
  const start = blockWindows()[index].startMin
  const diff = (start - mins + 24 * 60) % (24 * 60)
  return diff
}

/**
 * The daily floor-time target in minutes, and which kind of movement it is.
 *
 * Under a year it is tummy time, ramping 5 → 60 min a day by four months (the
 * chart's ramp). From the first birthday tummy time stops being the point: the
 * WHO 24-hour guidance for 1–4 year-olds is **180 min a day of activity of any
 * intensity**, so the target jumps and the label has to change with it —
 * otherwise a two-year-old's tracker asks for 60 minutes of lying on their front.
 */
export function activityTargetForAge(months: number | null): {
  mins: number
  kind: 'tummy' | 'movement'
} {
  if (months != null && months >= 12) return { mins: 180, kind: 'movement' }
  return { mins: tummyTargetForAgeMonths(months), kind: 'tummy' }
}

/** Cumulative daily tummy-time target (minutes) by age; mirrors the chart ramp.
 *  Only meaningful under a year — see {@link activityTargetForAge}. */
export function tummyTargetForAgeMonths(months: number | null): number {
  if (months == null) return 60
  if (months < 1) return 5
  if (months < 2) return 15
  if (months < 3) return 30
  if (months < 4) return 45
  return 60
}

export interface SlotTiming {
  /** Index of the slot that follows, wrapping at the end of the list. */
  nextIdx: number
  /** The slot's own length in minutes, and the clock time it ends at. */
  mins: number
  endTime: string
  /** Whole minutes still to run of the activity itself (0 once it is over). */
  remaining: number
  /** Whole minutes from now until the *next* slot starts. */
  untilNext: number
  /** How far through the activity we are, 0–100 (clamped, min 2 so the arc shows). */
  pct: number
  /** `true` while now is inside the slot's own duration; `false` in the gap
   *  between it finishing and the next slot starting. */
  running: boolean
}

/** Where `now` sits inside the slot at `idx` — driven by the slot's own `mins`,
 *  not by the gap to the next slot, so a 25-minute feed reads as 25 minutes even
 *  when nothing else is scheduled for another 40. */
export function slotTiming(schedule: ScheduleSlot[], idx: number, now: Date = new Date()): SlotTiming {
  const slot = schedule[idx]
  const mins = Math.max(1, slot.mins || 1)
  const cur = now.getHours() * 60 + now.getMinutes()
  const elapsed = (cur - minutesOfDay(slot.time) + DAY) % DAY
  const nextIdx = (idx + 1) % schedule.length
  const untilNext = (minutesOfDay(schedule[nextIdx].time) - cur + DAY) % DAY
  const running = elapsed < mins
  return {
    nextIdx,
    mins,
    endTime: slotEndTime(slot.time, mins),
    remaining: running ? mins - elapsed : 0,
    untilNext,
    pct: Math.min(100, Math.max(2, (elapsed / mins) * 100)),
    running,
  }
}

/**
 * Index of the "current" entry in a time-ordered list of HH:MM times: the last
 * one at or before `now`. Before the first time of the day it wraps to the
 * latest entry (i.e. the previous day's last slot is still current overnight).
 */
export function activeTimeIndex(times: string[], now: Date = new Date()): number {
  const cur = now.getHours() * 60 + now.getMinutes()
  let best = -1
  let bestStart = -1
  let latest = 0
  let latestStart = -1
  times.forEach((t, i) => {
    const s = minutesOfDay(t)
    if (s <= cur && s > bestStart) {
      bestStart = s
      best = i
    }
    if (s > latestStart) {
      latestStart = s
      latest = i
    }
  })
  return best !== -1 ? best : latest
}

/** Index of the age band whose exclusive upper bound first exceeds `months`. */
export function bandIndex(months: number, uppers: number[]): number {
  for (let i = 0; i < uppers.length; i++) {
    if (months < uppers[i]) return i
  }
  return uppers.length - 1
}

export function ageInMonths(birthDate: string, at: Date = new Date()): number {
  const b = new Date(birthDate)
  let months = (at.getFullYear() - b.getFullYear()) * 12 + (at.getMonth() - b.getMonth())
  if (at.getDate() < b.getDate()) months -= 1
  return Math.max(0, months)
}

/**
 * The span one age band covers, phrased as a range rather than a start.
 *
 * "From 0 mo" / "From 3 mo" chips made the reader do the arithmetic to work out
 * what each day was actually for — and the last one had no visible end at all.
 * A range says it outright, and switches to years past twelve months because
 * that is how the age is spoken: "1–2 y", never "12–24 mo".
 *
 * `toMonths` is exclusive; `null` means the band is open-ended.
 */
export function formatAgeRange(
  fromMonths: number,
  toMonths: number | null,
  monthsShort: string,
  yearsShort: string,
): string {
  const inYears = (m: number) => m >= 12 && m % 12 === 0
  const value = (m: number) => (inYears(m) ? m / 12 : m)
  const unit = (m: number) => (inYears(m) ? yearsShort : monthsShort)

  if (toMonths == null) return `${value(fromMonths)} ${unit(fromMonths)}+`
  // One unit for the whole range when both ends agree, so it reads "0–3 mo"
  // rather than "0 mo–3 mo".
  if (unit(fromMonths) === unit(toMonths)) {
    return `${value(fromMonths)}–${value(toMonths)} ${unit(toMonths)}`
  }
  return `${value(fromMonths)} ${unit(fromMonths)}–${value(toMonths)} ${unit(toMonths)}`
}

/**
 * An age in months, phrased the way it is said aloud: "0 mo" under a year and
 * "2 y 3 mo" past it. Nobody calls a toddler "27 mo".
 *
 * Units come in as arguments rather than being read from `i18n` here, because
 * this module is imported by non-React code that has no locale.
 */
export function formatAgeLabel(months: number, monthsShort: string, yearsShort: string): string {
  if (months < 12) return `${months} ${monthsShort}`
  const years = Math.floor(months / 12)
  const rest = months % 12
  return rest === 0 ? `${years} ${yearsShort}` : `${years} ${yearsShort} ${rest} ${monthsShort}`
}
