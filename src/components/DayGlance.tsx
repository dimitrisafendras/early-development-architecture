import { Link } from 'react-router-dom'
import { Milk, Moon, Sun, Timer, type LucideIcon } from 'lucide-react'
import type { ScheduleSlot } from '../data'
import { useT } from '../i18n'
import { clockAt, formatDuration, nextFeedOf } from '../lib/schedule'
import { useBabies } from '../lib/useBabies'
import { useFeedLog } from '../lib/useFeedLog'
import { useSchedule } from '../lib/useSchedule'
import { useSleepLog } from '../lib/useSleepLog'

/**
 * The three numbers a caregiver opens the app for, on a phone: when the baby
 * last fed, when the next feed is, and how long they have been asleep or awake.
 *
 * The phone's home screen used to open on a moment card that ran to two
 * screens — the moment, its description, the logger, a second form, a list of
 * safety rules — and none of these three was on the first of them: "since last
 * feed" was inside the feed logger, which is only there during a feed, and the
 * next feed was on another page. They are the questions asked with a baby in
 * one arm, so they are answered before anything that needs a second hand.
 *
 * Each cell is the way to its log. The times come from the same places the
 * logs' own pages read — `nextFeedOf` for the next feed — so this strip cannot
 * disagree with `/feed` or the timeline.
 *
 * Phones only — the Day page does not render it from `lg`, where the dashboard
 * has the timeline beside the card and the same facts are already on screen.
 */
export function DayGlance({ schedule, now }: { schedule: ScheduleSlot[]; now: Date }) {
  const t = useT()
  const tl = t.routineLive
  const { currentBaby } = useBabies()
  const babyId = currentBaby?.id ?? null
  const householdId = currentBaby?.household_id ?? null
  const feed = useFeedLog(babyId, householdId)
  const sleep = useSleepLog(babyId, householdId)
  const plan = useSchedule()

  const clock = (iso: string) => {
    const at = new Date(iso)
    return clockAt(at.getHours() * 60 + at.getMinutes())
  }
  const since = (iso: string) => Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000))
  const span = (mins: number) => formatDuration(mins, tl.hour, tl.minute)

  const next = nextFeedOf(schedule, plan, now)
  const wait = next ? Math.max(0, Math.ceil((next.at.getTime() - now.getTime()) / 60_000)) : null
  const woke = sleep.lastSleep?.ended_at ?? null

  const cells: { key: string; to: string; Icon: LucideIcon; label: string; value: string; at: string | null }[] = [
    {
      key: 'last-feed',
      to: '/feed',
      Icon: Milk,
      label: t.day.glanceLastFeed,
      value: feed.lastFeed ? span(since(feed.lastFeed.fed_at)) : '—',
      at: feed.lastFeed ? clock(feed.lastFeed.fed_at) : null,
    },
    {
      key: 'next-feed',
      to: '/feed',
      Icon: Timer,
      label: t.feed.nextFeed,
      value: wait == null ? '—' : wait === 0 ? t.feed.nextFeedNow : span(wait),
      at: next?.time ?? null,
    },
    sleep.running
      ? {
          key: 'sleep',
          to: '/sleep',
          Icon: Moon,
          label: t.day.glanceAsleep,
          value: span(since(sleep.running.started_at)),
          at: clock(sleep.running.started_at),
        }
      : {
          key: 'sleep',
          to: '/sleep',
          Icon: Sun,
          label: t.day.glanceAwake,
          value: woke ? span(since(woke)) : '—',
          at: woke ? clock(woke) : null,
        },
  ]

  return (
    <ul
      id="day-glance"
      className="grid grid-cols-3 divide-x divide-border/60 rounded-xl bg-foreground/[0.04] ring-1 ring-foreground/10"
    >
      {cells.map(({ key, to, Icon, label, value, at }) => (
        <li key={key} className="min-w-0">
          <Link
            to={to}
            data-glance={key}
            className="flex h-full flex-col gap-1 rounded-xl px-3 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/70 active:bg-foreground/5"
          >
            <span className="flex items-center gap-1.5 text-[11px] leading-none font-medium text-muted-foreground">
              <Icon className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{label}</span>
            </span>
            <span className="font-heading text-lg leading-none font-semibold whitespace-nowrap text-foreground tabular-nums">
              {value}
            </span>
            {/* Kept even when empty, so the three cells stay one height. */}
            <span className="text-[11px] leading-none text-muted-foreground tabular-nums">{at ?? ' '}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
