import { useMemo } from 'react'
import type { ScheduleSlot } from '../data'
import { cycleStart, shiftScheduleToLog, type DayShift, type LoggedMoment } from './schedule'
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
  const plan = useSchedule()
  const { currentBaby } = useBabies()
  const babyId = currentBaby?.id ?? null
  const householdId = currentBaby?.household_id ?? null
  const feed = useFeedLog(babyId, householdId)
  const sleep = useSleepLog(babyId, householdId)

  const lastFeedAt = feed.lastFeed?.fed_at ?? null
  // A sleep counts from the moment it started, running or finished.
  const lastSleepAt = sleep.running?.started_at ?? sleep.lastSleep?.started_at ?? null
  // The shift lasts for one day-cycle, so the result changes when the cycle
  // does — and at no other tick of the clock, apart from a log dated in the
  // future coming due.
  const tummy = useTummyTracker(babyId, householdId)
  const newestTummy = tummy.sessions.reduce<string | null>(
    (best, s) => (best == null || s.started_at > best ? s.started_at : best),
    null,
  )
  const lastTummyAt = tummy.activeStart?.toISOString() ?? newestTummy
  const tummyDue = lastTummyAt != null && new Date(lastTummyAt).getTime() <= now.getTime()
  const cycle = cycleStart(now).getTime()
  const minute = Math.floor(now.getTime() / 60_000)
  const feedDue = lastFeedAt != null && new Date(lastFeedAt).getTime() <= now.getTime()
  const sleepDue = lastSleepAt != null && new Date(lastSleepAt).getTime() <= now.getTime()

  return useMemo(() => {
    const logs: LoggedMoment[] = []
    if (lastFeedAt && feedDue) logs.push({ kind: 'feed', at: new Date(lastFeedAt) })
    if (lastSleepAt && sleepDue) logs.push({ kind: 'sleep', at: new Date(lastSleepAt) })
    if (lastTummyAt && tummyDue) logs.push({ kind: 'tummy', at: new Date(lastTummyAt) })
    // The end of the current minute, so a log stamped a few seconds ago counts.
    return shiftScheduleToLog(plan, logs, new Date((minute + 1) * 60_000))
    // `minute` is read but deliberately not a dependency: within a cycle the
    // answer only moves when a log does. `cycle` carries the day boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, lastFeedAt, lastSleepAt, lastTummyAt, feedDue, sleepDue, tummyDue, cycle])
}
