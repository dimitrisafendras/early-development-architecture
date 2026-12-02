import { useMemo } from 'react'
import type { ScheduleSlot } from '../data'
import {
  cycleStart,
  occursOn,
  shiftScheduleToLog,
  type DayShift,
  type LoggedMoment,
} from './schedule'
import { useBabies } from './useBabies'
import { useFeedLog } from './useFeedLog'
import { useSchedule } from './useSchedule'
import { useSleepLog } from './useSleepLog'
import { useTummyTracker } from './useTummyTracker'

/**
 * The day as it is actually running: the program from `useSchedule`, moved to
 * agree with the last feed, sleep or tummy session the caregiver logged.
 *
 * The program is a plan, and a baby does not keep to it. Log the midday feed
 * at 11:00 instead of 12:30 and everything after it — the nap, the next feed,
 * the evening — is ninety minutes early too; a dashboard that went on saying
 * "next feed 16:00" was describing a day that was no longer happening.
 *
 * Read-only by construction: `/schedule` edits the plan through `useSchedule`
 * and never sees this, so a shifted time can not be saved back into a program.
 */
export function useLiveSchedule(now: Date): { schedule: ScheduleSlot[]; shift: DayShift | null } {
  const program = useSchedule()
  const { currentBaby } = useBabies()
  const babyId = currentBaby?.id ?? null
  const householdId = currentBaby?.household_id ?? null
  const feed = useFeedLog(babyId, householdId)
  const sleep = useSleepLog(babyId, householdId)
  const tummy = useTummyTracker(babyId, householdId)

  // Each log as `start|end`, a string, so the memo below compares by value.
  // A feed is over when it is logged; a running sleep or session has no end.
  const fedAt = feed.lastFeed?.fed_at ?? null
  const feedKey = fedAt ? `${fedAt}|${fedAt}` : null
  // Everything else logged this cycle, for the past half of the timeline.
  const since = cycleStart(now).getTime()
  const after = (iso: string) => new Date(iso).getTime() >= since
  const olderKey = [
    ...feed.feeds.filter((f) => after(f.fed_at) && f.fed_at !== fedAt).map((f) => `feed|${f.fed_at}|${f.fed_at}`),
    ...sleep.sleeps
      .filter((s) => s.ended_at && after(s.started_at))
      .map((s) => `sleep|${s.started_at}|${s.ended_at}`),
    ...tummy.sessions.filter((s) => after(s.started_at)).map((s) => `tummy|${s.started_at}|${s.ended_at}`),
  ].join(',')
  const sleepKey = sleep.running
    ? `${sleep.running.started_at}|`
    : sleep.lastSleep
      ? `${sleep.lastSleep.started_at}|${sleep.lastSleep.ended_at ?? ''}`
      : null
  const newestTummy = tummy.sessions.reduce<(typeof tummy.sessions)[number] | null>(
    (best, s) => (best == null || s.started_at > best.started_at ? s : best),
    null,
  )
  const tummyKey = tummy.activeStart
    ? `${tummy.activeStart.toISOString()}|`
    : newestTummy
      ? `${newestTummy.started_at}|${newestTummy.ended_at}`
      : null

  // The shift lasts for one day-cycle, so the result changes when the cycle
  // does — and at no other tick of the clock, apart from a log dated in the
  // future coming due.
  const cycle = cycleStart(now).getTime()
  // Today's share of the program: a bath every other day is on the timeline
  // on its days and absent on the others, rather than shown and ignored.
  const plan = useMemo(() => {
    const day = new Date(cycle)
    return program.some((s) => !occursOn(s, day)) ? program.filter((s) => occursOn(s, day)) : program
  }, [program, cycle])
  const minute = Math.floor(now.getTime() / 60_000)
  const due = (key: string | null) => {
    if (!key) return false
    const [start, end] = key.split('|')
    // Against the end of this minute: `now` only ticks now and then, so a log
    // stamped a second ago is *ahead* of it, and waiting for the next tick
    // left the day unmoved for up to a minute after the tap.
    return new Date(end || start).getTime() <= (minute + 1) * 60_000
  }
  const feedDue = due(feedKey)
  const sleepDue = due(sleepKey)
  const tummyDue = due(tummyKey)

  return useMemo(() => {
    const logs: LoggedMoment[] = []
    const add = (kind: LoggedMoment['kind'], key: string | null, isDue: boolean) => {
      if (!key || !isDue) return
      const [start, end] = key.split('|')
      logs.push({ kind, at: new Date(start), end: end ? new Date(end) : undefined })
    }
    add('feed', feedKey, feedDue)
    add('sleep', sleepKey, sleepDue)
    add('tummy', tummyKey, tummyDue)
    for (const entry of olderKey ? olderKey.split(',') : []) {
      const [kind, start, end] = entry.split('|')
      const at = new Date(start)
      // The newest of each kind is already in, above.
      if (logs.some((l) => l.kind === kind && l.at.getTime() === at.getTime())) continue
      logs.push({ kind: kind as LoggedMoment['kind'], at, end: new Date(end) })
    }
    // The end of the current minute, so a log stamped a few seconds ago counts.
    return shiftScheduleToLog(plan, logs, new Date((minute + 1) * 60_000))
    // `minute` is read but deliberately not a dependency: within a cycle the
    // answer only moves when a log does. `cycle` carries the day boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, feedKey, sleepKey, tummyKey, olderKey, feedDue, sleepDue, tummyDue, cycle])
}
