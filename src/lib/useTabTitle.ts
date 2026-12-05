import { useEffect, useRef } from 'react'
import { useT } from '../i18n'
import type { ScheduleSlot } from '../data'
import { activeTimeIndex, formatDuration, slotTiming } from './schedule'
import { useNow } from './useNow'

/**
 * The browser tab shows what is next on the day and how long until it:
 * "1h 33m · Afternoon feed". A caregiver with the app in a background tab
 * reads the countdown without opening it.
 *
 * It is the Day dashboard's "Up next" row, computed the same way
 * (`activeTimeIndex` → `slotTiming`), on the same live day — so the tab and
 * the page can never name different moments. The countdown comes first so it
 * survives a narrow tab that cuts the end off.
 *
 * Takes the live schedule from its caller (`NotificationsProvider`, which
 * already holds one for the whole app) rather than calling `useLiveSchedule`
 * itself, so it adds no second set of log subscriptions. It keeps its own
 * clock because the provider ticks once a minute and a countdown read off it
 * would lag the page by up to that much.
 */
export function useTabTitle(schedule: ScheduleSlot[]): void {
  const t = useT()
  const now = useNow(15_000)
  const original = useRef<string | null>(null)

  useEffect(() => {
    if (original.current === null) original.current = document.title
    if (!schedule.length) {
      document.title = original.current
      return
    }
    const current = activeTimeIndex(
      schedule.map((s) => s.time),
      now,
    )
    const { nextIdx, untilNext } = slotTiming(schedule, current, now)
    const tl = t.routineLive
    document.title = `${formatDuration(untilNext, tl.hour, tl.minute)} · ${schedule[nextIdx].title}`
  }, [schedule, now, t])

  useEffect(
    () => () => {
      if (original.current !== null) document.title = original.current
    },
    [],
  )
}
