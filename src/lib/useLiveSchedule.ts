import { useMemo } from 'react'
import type { ScheduleSlot } from '../data'
import { useT } from '../i18n'
import {
  clockAt,
  cycleStart,
  formatDuration,
  occursOn,
  shiftScheduleToLog,
  type DayShift,
  type LoggedMoment,
} from './schedule'
import { feedFloorOf } from './rhythm'
import { useBabies } from './useBabies'
import { useFeedLog } from './useFeedLog'
import { useSchedule } from './useSchedule'
import { useSleepLog } from './useSleepLog'
import { useTummyTracker } from './useTummyTracker'

/** One log, flat: kind, start, end (empty while it runs), and what to say about it. */
type Entry = [kind: LoggedMoment['kind'], start: string, end: string, note: string]

/**
 * The day as it is actually running: the program from `useSchedule`, moved to
 * agree with the last feed, sleep or tummy session the caregiver logged.
 *
 * The program is a plan, and a baby does not keep to it. Log the midday feed
 * at 11:00 instead of 12:30 and everything after it — the nap, the next feed,
 * the evening — is ninety minutes early too; a dashboard that went on saying
 * "next feed 16:00" was describing a day that was no longer happening.
 *
 * Every screen that names a time of the day reads it from here — the Day
 * timeline, the reminders, and the "next feed" tile on `/feed` (through
 * `nextFeedOf`). A second way to work the time out is a second answer.
 *
 * Read-only by construction: `/schedule` edits the plan through `useSchedule`
 * and never sees this, so a shifted time can not be saved back into a program.
 */
export function useLiveSchedule(now: Date): { schedule: ScheduleSlot[]; shift: DayShift | null } {
  const t = useT()
  const tf = t.feed
  const program = useSchedule()
  const { currentBaby } = useBabies()
  const babyId = currentBaby?.id ?? null
  const householdId = currentBaby?.household_id ?? null
  const feed = useFeedLog(babyId, householdId)
  const sleep = useSleepLog(babyId, householdId)
  const tummy = useTummyTracker(babyId, householdId)

  // The shift lasts for one day-cycle, so the result changes when the cycle
  // does — and at no other tick of the clock, apart from a log dated in the
  // future coming due.
  const cycle = cycleStart(now).getTime()

  // Everything logged this cycle, as strings, so the memo below compares by
  // value. A feed is over when it is logged; a running sleep or session has no
  // end. The note is what the timeline says under the moment: how much, or how
  // long. It is made here, where the words are, not in `schedule.ts`.
  const inCycle = (iso: string) => new Date(iso).getTime() >= cycle
  const stamp = (iso: string) => {
    const at = new Date(iso)
    return clockAt(at.getHours() * 60 + at.getMinutes())
  }
  const span = (start: string, end: string) =>
    formatDuration(
      Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000)),
      tf.hourShort,
      tf.minShort,
    )
  const entries: Entry[] = [
    ...feed.feeds
      .filter((f) => inCycle(f.fed_at))
      .map((f): Entry => [
        'feed',
        f.fed_at,
        f.fed_at,
        [
          // The stamp itself: the range above it is the planned half hour
          // ending at the log, and only its end is something anyone entered.
          stamp(f.fed_at),
          tf[f.method],
          f.amount_ml != null ? `${f.amount_ml} ${tf.mlShort}` : null,
          f.minutes != null ? `${f.minutes} ${tf.minShort}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      ]),
    // `sleeps` holds the finished ones; the one still running is kept apart.
    ...sleep.sleeps
      .filter((s) => s.ended_at && inCycle(s.started_at))
      .map((s): Entry => ['sleep', s.started_at, s.ended_at!, span(s.started_at, s.ended_at!)]),
    ...(sleep.running && inCycle(sleep.running.started_at)
      ? [['sleep', sleep.running.started_at, '', ''] as Entry]
      : []),
    ...tummy.sessions
      .filter((s) => inCycle(s.started_at))
      .map((s): Entry => ['tummy', s.started_at, s.ended_at, span(s.started_at, s.ended_at)]),
    ...(tummy.activeStart && tummy.activeStart.getTime() >= cycle
      ? [['tummy', tummy.activeStart.toISOString(), '', ''] as Entry]
      : []),
  ]
  const key = JSON.stringify(entries)

  // Today's share of the program: a bath every other day is on the timeline
  // on its days and absent on the others, rather than shown and ignored.
  const plan = useMemo(() => {
    const day = new Date(cycle)
    return program.some((s) => !occursOn(s, day)) ? program.filter((s) => occursOn(s, day)) : program
  }, [program, cycle])

  // Against the end of this minute: `now` only ticks now and then, so a log
  // stamped a second ago is *ahead* of it, and waiting for the next tick left
  // the day unmoved for up to a minute after the tap.
  //
  // And against the clock itself, not only `now`: `now` is the caller's, read
  // every thirty seconds, and the minute can turn between two readings. A feed
  // the other parent logged in that gap was after the horizon — the history
  // showed it and the next feed did not move until the following reading. A
  // new log renders this hook, so the clock is read here when it matters.
  const minute = Math.floor(Math.max(now.getTime(), Date.now()) / 60_000)
  const horizon = (minute + 1) * 60_000
  // How many of the logs have happened yet. A log dated in the future changes
  // nothing until it comes due, and this number is what says it has.
  const due = entries.filter(([, start, end]) => new Date(end || start).getTime() <= horizon).length

  return useMemo(() => {
    const logs: LoggedMoment[] = (JSON.parse(key) as Entry[]).map(([kind, start, end, note]) => ({
      kind,
      at: new Date(start),
      end: end ? new Date(end) : undefined,
      note: note || undefined,
    }))
    return shiftScheduleToLog(plan, logs, new Date(horizon), feedFloorOf(plan))
    // `horizon` is read but deliberately not a dependency: within a cycle the
    // answer only moves when a log does. `due` and `cycle` carry the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, key, due, cycle])
}
